import {
  decodeLuaStringToBytes,
  LUA_KEYWORDS,
  LuaLexError,
  tokenizeLua,
  validateLuaStructure,
  type LuaToken,
} from './lexer';
import { createPrng, IdentifierGenerator, type Prng } from './prng';
import type { ObfuscationResult, ObfuscatorOptions, TargetRuntime } from './types';

const NEVER_RENAME = new Set<string>([
  'self',
  '_G',
  '_ENV',
  '_VERSION',
  'arg',
  ...LUA_KEYWORDS,
]);

const textEncoder = new TextEncoder();

function byteLength(str: string): number {
  return textEncoder.encode(str).length;
}

function lineCount(str: string): number {
  if (!str) return 0;
  return str.split(/\r\n|\r|\n/).length;
}

/**
 * Generates a pure-Lua 5.1/5.2/5.3/5.4/Luau compatible XOR helper function
 * using modular arithmetic so it never depends on `bit32` or Lua 5.3's `~`.
 */
function buildPureLuaXorFn(fnName: string, a: string, b: string, r: string, p: string, x: string, y: string): string {
  return (
    `local function ${fnName}(${a},${b})` +
    `local ${r},${p}=0,1 ` +
    `while ${a}>0 or ${b}>0 do ` +
    `local ${x},${y}=${a}%2,${b}%2 ` +
    `if ${x}~=${y} then ${r}=${r}+${p} end ` +
    `${a}=(${a}-${x})/2 ${b}=(${b}-${y})/2 ${p}=${p}*2 ` +
    `end return ${r} end`
  );
}

/**
 * Determines if a single space is required between two consecutive Lua tokens
 * so they never fuse into a different token.
 */
function needsSpaceBetween(prev: LuaToken | null, curr: LuaToken): boolean {
  if (!prev) return false;

  const isWordLike = (t: LuaToken) =>
    t.type === 'identifier' || t.type === 'keyword' || t.type === 'number';

  if (isWordLike(prev) && isWordLike(curr)) return true;

  const pv = prev.value;
  const cv = curr.value;

  // Prevent `--` starting a comment
  if (pv === '-' && cv.startsWith('-')) return true;
  // Prevent `..` or number-dot ambiguity
  if (pv === '.' && (cv.startsWith('.') || curr.type === 'number')) return true;
  if (prev.type === 'number' && cv.startsWith('.')) return true;
  if (pv === '..' && cv.startsWith('.')) return true;
  // Prevent `[[` or `[=` becoming long bracket
  if (pv === '[' && (cv.startsWith('[') || cv.startsWith('='))) return true;
  // Prevent multi-char operator fusion
  if ((pv === '=' || pv === '~' || pv === '<' || pv === '>' || pv === '+' || pv === '-' || pv === '*' || pv === '/' || pv === '%' || pv === '^') && cv.startsWith('=')) {
    return true;
  }
  if (pv === '<' && cv.startsWith('<')) return true;
  if (pv === '>' && cv.startsWith('>')) return true;
  if (pv === '/' && cv.startsWith('/')) return true;
  if (pv === ':' && cv.startsWith(':')) return true;
  if (pv === '-' && cv.startsWith('>')) return true;

  // Single-line comment must end with newline (handled in emit)
  return false;
}

function emitTokens(tokens: LuaToken[], minify: boolean): string {
  if (!minify) {
    let out = '';
    for (let i = 0; i < tokens.length; i++) {
      out += tokens[i].value;
    }
    return out;
  }

  let out = '';
  let lastSig: LuaToken | null = null;
  let pendingNewlineForComment = false;

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'whitespace') continue;
    if (t.type === 'newline') {
      if (pendingNewlineForComment) {
        out += '\n';
        pendingNewlineForComment = false;
        lastSig = null;
      }
      continue;
    }
    if (t.type === 'comment') {
      if (lastSig && needsSpaceBetween(lastSig, t)) out += ' ';
      out += t.value;
      if (!t.isLongComment) {
        pendingNewlineForComment = true;
      }
      lastSig = t;
      continue;
    }
    if (pendingNewlineForComment) {
      out += '\n';
      pendingNewlineForComment = false;
      lastSig = null;
    }
    if (needsSpaceBetween(lastSig, t)) {
      out += ' ';
    }
    out += t.value;
    lastSig = t;
  }

  return out.trim();
}

/**
 * Scope-aware renaming of local variables, local functions, function parameters,
 * and for-loop variables. Preserves globals, table fields, method calls, and `self`.
 */
function renameLocalIdentifiers(
  tokens: LuaToken[],
  idGen: IdentifierGenerator
): { tokens: LuaToken[]; count: number } {
  // Collect significant token indices
  const sigIndices: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== 'whitespace' && t.type !== 'newline' && t.type !== 'comment') {
      sigIndices.push(i);
    }
  }

  const out = tokens.map((t) => ({ ...t }));
  const scopes: Array<Map<string, string>> = [new Map()];
  const renamedOriginals = new Set<string>();

  const pushScope = () => scopes.push(new Map());
  const popScope = () => {
    if (scopes.length > 1) scopes.pop();
  };
  const lookup = (name: string): string | undefined => {
    for (let s = scopes.length - 1; s >= 0; s--) {
      const hit = scopes[s].get(name);
      if (hit) return hit;
    }
    return undefined;
  };
  const declare = (name: string, targetScopeOffset = 0): string => {
    if (NEVER_RENAME.has(name)) return name;
    const scopeIdx = Math.max(0, scopes.length - 1 - targetScopeOffset);
    const mapped = idGen.next();
    scopes[scopeIdx].set(name, mapped);
    renamedOriginals.add(`${scopeIdx}:${name}:${mapped}`);
    return mapped;
  };

  // Track pending declarations for `local a, b = <rhs>` so RHS still resolves outer scope
  interface PendingLocal {
    names: Array<{ raw: string; mapped: string }>;
    depth: number;
  }

  // Track braces/parens depth to detect table literal keys `{ key = val }`
  const delimStack: string[] = [];
  const blockStack: Array<{ kind: string; pushedScope: boolean }> = [];

  const sigAt = (si: number): LuaToken | null =>
    si >= 0 && si < sigIndices.length ? out[sigIndices[si]] : null;

  let pendingLocal: PendingLocal | null = null;
  let pendingForVars: Array<{ raw: string; mapped: string }> | null = null;

  const flushPendingLocal = () => {
    if (!pendingLocal) return;
    const top = scopes[scopes.length - 1];
    for (const item of pendingLocal.names) {
      top.set(item.raw, item.mapped);
    }
    pendingLocal = null;
  };

  let si = 0;
  while (si < sigIndices.length) {
    const tokIdx = sigIndices[si];
    const tok = out[tokIdx];
    const prev = sigAt(si - 1);
    const next = sigAt(si + 1);

    // Handle delimiters
    if (tok.type === 'operator') {
      if (tok.value === '(' || tok.value === '{' || tok.value === '[') {
        delimStack.push(tok.value);
      } else if (tok.value === ')' || tok.value === '}' || tok.value === ']') {
        delimStack.pop();
      } else if (tok.value === ';' && pendingLocal && delimStack.length === pendingLocal.depth) {
        flushPendingLocal();
      }
      si++;
      continue;
    }

    // Flush pending local RHS when a new statement keyword begins at the same delimiter depth
    if (
      pendingLocal &&
      delimStack.length === pendingLocal.depth &&
      tok.type === 'keyword' &&
      ['local', 'if', 'for', 'while', 'repeat', 'return', 'break', 'do', 'end', 'else', 'elseif', 'until', 'goto'].includes(tok.value)
    ) {
      flushPendingLocal();
    }

    // `local function name(p1, p2)` or `local a, b = ...`
    if (tok.type === 'keyword' && tok.value === 'local') {
      flushPendingLocal();
      const n1 = sigAt(si + 1);
      if (n1 && n1.type === 'keyword' && n1.value === 'function') {
        const fnNameTok = sigAt(si + 2);
        if (fnNameTok && fnNameTok.type === 'identifier') {
          const mapped = declare(fnNameTok.value);
          fnNameTok.value = mapped;
          si += 3;
          // Push function scope & bind parameters
          pushScope();
          blockStack.push({ kind: 'function', pushedScope: true });
          const openParen = sigAt(si);
          if (openParen && openParen.value === '(') {
            si++;
            while (si < sigIndices.length) {
              const pt = sigAt(si)!;
              if (pt.value === ')') {
                si++;
                break;
              }
              if (pt.type === 'identifier') {
                const after = sigAt(si + 1);
                // Bind parameter
                const pm = declare(pt.value);
                pt.value = pm;
                si++;
                // Skip optional Luau type annotation `: Type`
                if (after && after.value === ':') {
                  si++;
                  let typeDepth = 0;
                  while (si < sigIndices.length) {
                    const tt = sigAt(si)!;
                    if (tt.value === '(' || tt.value === '{' || tt.value === '<') typeDepth++;
                    else if (tt.value === '>' && typeDepth > 0) typeDepth--;
                    else if ((tt.value === ')' || tt.value === '}') && typeDepth > 0) typeDepth--;
                    else if (typeDepth === 0 && (tt.value === ',' || tt.value === ')')) break;
                    si++;
                  }
                }
                continue;
              }
              si++;
            }
          }
          continue;
        }
      }

      // `local a, b <const>, c: number = ...`
      const decls: Array<{ raw: string; mapped: string }> = [];
      let cursor = si + 1;
      while (cursor < sigIndices.length) {
        const dt = sigAt(cursor)!;
        if (dt.type !== 'identifier') break;
        const rawName = dt.value;
        const mapped = NEVER_RENAME.has(rawName) ? rawName : idGen.next();
        if (mapped !== rawName) {
          renamedOriginals.add(`${scopes.length - 1}:${rawName}:${mapped}`);
        }
        dt.value = mapped;
        decls.push({ raw: rawName, mapped });
        cursor++;

        // Skip Lua 5.4 attribute `<const>` or `<close>`
        if (sigAt(cursor)?.value === '<' && sigAt(cursor + 1)?.type === 'identifier' && sigAt(cursor + 2)?.value === '>') {
          cursor += 3;
        }
        // Skip optional Luau type annotation `: Type`
        if (sigAt(cursor)?.value === ':') {
          cursor++;
          let td = 0;
          while (cursor < sigIndices.length) {
            const tt = sigAt(cursor)!;
            if (tt.value === '(' || tt.value === '{' || tt.value === '<') td++;
            else if ((tt.value === ')' || tt.value === '}' || tt.value === '>') && td > 0) td--;
            else if (td === 0 && (tt.value === ',' || tt.value === '=' || tt.type === 'keyword')) break;
            cursor++;
          }
        }

        if (sigAt(cursor)?.value === ',') {
          cursor++;
          continue;
        }
        break;
      }

      if (sigAt(cursor)?.value === '=') {
        // Defer adding to scope until RHS ends
        pendingLocal = { names: decls, depth: delimStack.length };
        si = cursor + 1;
      } else {
        // No RHS (`local a, b`), activate immediately
        const top = scopes[scopes.length - 1];
        for (const item of decls) top.set(item.raw, item.mapped);
        si = cursor;
      }
      continue;
    }

    // Regular `function foo(a, b)` / `function a.b:c(x)` / anonymous `function(x)`
    if (tok.type === 'keyword' && tok.value === 'function') {
      si++;
      // Optional function name chain: rename only root identifier if it's a known local
      if (sigAt(si)?.type === 'identifier') {
        const root = sigAt(si)!;
        const mappedRoot = lookup(root.value);
        if (mappedRoot) root.value = mappedRoot;
        si++;
        while (sigAt(si) && (sigAt(si)!.value === '.' || sigAt(si)!.value === ':')) {
          si += 2; // skip `.` / `:` and property name
        }
      }
      pushScope();
      blockStack.push({ kind: 'function', pushedScope: true });
      if (sigAt(si)?.value === '(') {
        si++;
        while (si < sigIndices.length) {
          const pt = sigAt(si)!;
          if (pt.value === ')') {
            si++;
            break;
          }
          if (pt.type === 'identifier') {
            const pm = declare(pt.value);
            pt.value = pm;
            si++;
            if (sigAt(si)?.value === ':') {
              si++;
              let td = 0;
              while (si < sigIndices.length) {
                const tt = sigAt(si)!;
                if (tt.value === '(' || tt.value === '{' || tt.value === '<') td++;
                else if ((tt.value === ')' || tt.value === '}' || tt.value === '>') && td > 0) td--;
                else if (td === 0 && (tt.value === ',' || tt.value === ')')) break;
                si++;
              }
            }
            continue;
          }
          si++;
        }
      }
      continue;
    }

    // `for i = 1, 10 do` or `for k, v in pairs(t) do`
    if (tok.type === 'keyword' && tok.value === 'for') {
      const fvars: Array<{ raw: string; mapped: string }> = [];
      let cursor = si + 1;
      while (cursor < sigIndices.length) {
        const ft = sigAt(cursor)!;
        if (ft.type !== 'identifier') break;
        const rawName = ft.value;
        const mapped = NEVER_RENAME.has(rawName) ? rawName : idGen.next();
        if (mapped !== rawName) {
          renamedOriginals.add(`${scopes.length}:${rawName}:${mapped}`);
        }
        ft.value = mapped;
        fvars.push({ raw: rawName, mapped });
        cursor++;
        if (sigAt(cursor)?.value === ':') {
          cursor++;
          while (cursor < sigIndices.length && ![',', '=', 'in'].includes(sigAt(cursor)!.value)) {
            cursor++;
          }
        }
        if (sigAt(cursor)?.value === ',') {
          cursor++;
          continue;
        }
        break;
      }
      pendingForVars = fvars;
      blockStack.push({ kind: 'for', pushedScope: false });
      si = cursor;
      continue;
    }

    if (tok.type === 'keyword' && tok.value === 'while') {
      blockStack.push({ kind: 'while', pushedScope: false });
      si++;
      continue;
    }

    if (tok.type === 'keyword' && tok.value === 'if') {
      const isLuauIfExpr =
        prev !== null &&
        ((prev.type === 'operator' && ['=', '(', ',', '{', '[', '+', '-', '*', '/', '..', '==', '~=', '<', '>', '<=', '>='].includes(prev.value)) ||
          (prev.type === 'keyword' && ['return', 'and', 'or', 'not', 'then', 'else'].includes(prev.value)));
      if (!isLuauIfExpr) {
        pushScope();
        blockStack.push({ kind: 'if', pushedScope: true });
      }
      si++;
      continue;
    }

    if (tok.type === 'keyword' && (tok.value === 'elseif' || tok.value === 'else')) {
      // Reset branch scope
      popScope();
      pushScope();
      si++;
      continue;
    }

    if (tok.type === 'keyword' && tok.value === 'do') {
      const top = blockStack[blockStack.length - 1];
      pushScope();
      if (top && (top.kind === 'for' || top.kind === 'while') && !top.pushedScope) {
        top.pushedScope = true;
        if (pendingForVars) {
          const curScope = scopes[scopes.length - 1];
          for (const item of pendingForVars) curScope.set(item.raw, item.mapped);
          pendingForVars = null;
        }
      } else {
        blockStack.push({ kind: 'do', pushedScope: true });
      }
      si++;
      continue;
    }

    if (tok.type === 'keyword' && tok.value === 'repeat') {
      pushScope();
      blockStack.push({ kind: 'repeat', pushedScope: true });
      si++;
      continue;
    }

    if (tok.type === 'keyword' && tok.value === 'until') {
      // Note: Lua `until <expr>` CAN reference locals declared inside repeat!
      // Pop scope after scanning until expression or keep simple: defer pop isn't even needed
      // because we pop when exiting repeat block; keeping pop here handles standard code safely.
      const top = blockStack.pop();
      if (top && top.pushedScope) {
        // Rename identifiers in the until condition before popping!
        let uCursor = si + 1;
        while (uCursor < sigIndices.length) {
          const ut = sigAt(uCursor)!;
          if (
            ut.type === 'keyword' &&
            ['local', 'if', 'for', 'while', 'repeat', 'return', 'break', 'do', 'end', 'else', 'elseif', 'until'].includes(ut.value)
          ) {
            break;
          }
          if (ut.value === ';') break;
          const uprev = sigAt(uCursor - 1);
          if (ut.type === 'identifier' && !(uprev && (uprev.value === '.' || uprev.value === ':'))) {
            const m = lookup(ut.value);
            if (m) ut.value = m;
          }
          uCursor++;
        }
        popScope();
        si = uCursor;
        continue;
      }
      si++;
      continue;
    }

    if (tok.type === 'keyword' && tok.value === 'end') {
      const top = blockStack.pop();
      if (top && top.pushedScope) {
        popScope();
      }
      si++;
      continue;
    }

    // Regular identifier reference
    if (tok.type === 'identifier') {
      // Flush pending local if a new identifier starts a new statement on the same depth
      // e.g. `local x = 1\nprint(x)` — detect when prev is not an operator/keyword expecting an expr
      if (
        pendingLocal &&
        delimStack.length === pendingLocal.depth &&
        prev !== null &&
        (prev.type === 'identifier' ||
          prev.type === 'number' ||
          prev.type === 'string' ||
          prev.type === 'interpolated_string' ||
          prev.value === ')' ||
          prev.value === '}' ||
          prev.value === ']' ||
          prev.value === 'true' ||
          prev.value === 'false' ||
          prev.value === 'nil' ||
          prev.value === 'end')
      ) {
        flushPendingLocal();
      }

      // Skip property access: `obj.prop` or `obj:method`
      const isProperty = prev !== null && (prev.value === '.' || prev.value === ':');
      // Skip goto labels: `goto foo` or `::foo::`
      const isGotoLabel =
        (prev !== null && prev.type === 'keyword' && prev.value === 'goto') ||
        (prev !== null && prev.value === '::' && next !== null && next.value === '::');
      // Skip table field key: `{ key = val }`
      const insideTable = delimStack[delimStack.length - 1] === '{';
      const isTableKey =
        insideTable &&
        next !== null &&
        next.value === '=' &&
        prev !== null &&
        (prev.value === '{' || prev.value === ',' || prev.value === ';');

      if (!isProperty && !isGotoLabel && !isTableKey) {
        const mapped = lookup(tok.value);
        if (mapped) {
          tok.value = mapped;
        }
      }
    }

    si++;
  }

  flushPendingLocal();
  return { tokens: out, count: renamedOriginals.size };
}

/**
 * Encrypts Lua string literals into a shuffled rolling-XOR constant pool
 * with a pure-Lua memoized decoder header.
 */
function encryptStringLiterals(
  tokens: LuaToken[],
  rng: Prng,
  idGen: IdentifierGenerator
): { tokens: LuaToken[]; header: string; count: number } {
  const poolBytes: number[][] = [];
  const poolIndexByKey = new Map<string, number>();

  const xorFn = idGen.next();
  const poolName = idGen.next();
  const cacheName = idGen.next();
  const decName = idGen.next();
  const charAlias = idGen.next();
  const concatAlias = idGen.next();

  const baseKey = rng.int(17, 239);
  const stepKey = rng.int(3, 41);

  const out: LuaToken[] = [];
  let prevSig: LuaToken | null = null;
  let encryptedCount = 0;

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'string') {
      const decoded = decodeLuaStringToBytes(t.value, t.isLongString);
      if (decoded !== null && decoded.length > 0) {
        const mapKey = decoded.join(',');
        let slot = poolIndexByKey.get(mapKey);
        if (slot === undefined) {
          slot = poolBytes.length;
          poolBytes.push(decoded);
          poolIndexByKey.set(mapKey, slot);
        }
        // Check if string was used as Lua call-sugar: `print "hi"` or `require 'mod'`
        const isCallSugar =
          prevSig !== null &&
          (prevSig.type === 'identifier' || prevSig.value === ')' || prevSig.value === ']');

        const placeholder = `__POOL_IDX_${slot}__`;
        const expr = isCallSugar ? `(${decName}(${placeholder}))` : `${decName}(${placeholder})`;
        out.push({
          type: isCallSugar ? 'operator' : 'identifier',
          value: expr,
          line: t.line,
          column: t.column,
        });
        encryptedCount++;
        prevSig = out[out.length - 1];
        continue;
      }
    }

    out.push(t);
    if (t.type !== 'whitespace' && t.type !== 'newline' && t.type !== 'comment') {
      prevSig = t;
    }
  }

  if (encryptedCount === 0) {
    return { tokens, header: '', count: 0 };
  }

  // Shuffle pool order so indices don't follow source order
  const order = rng.shuffle(poolBytes.map((_, idx) => idx));
  const oldToNewLuaIndex = new Map<number, number>();
  const encodedEntries: string[] = [];

  order.forEach((origIdx, newPos) => {
    const luaIdx = newPos + 1; // 1-based Lua table index
    oldToNewLuaIndex.set(origIdx, luaIdx);
    const bytes = poolBytes[origIdx];
    const enc = bytes.map((b, bi) => {
      const k = (baseKey + (bi + 1) * stepKey + luaIdx * 7) % 256;
      return b ^ k;
    });
    encodedEntries.push(`{${enc.join(',')}}`);
  });

  // Replace placeholder indices with shuffled 1-based Lua indices
  for (const t of out) {
    if (t.value.includes('__POOL_IDX_')) {
      t.value = t.value.replace(/__POOL_IDX_(\d+)__/g, (_, rawIdx) => {
        return String(oldToNewLuaIndex.get(Number(rawIdx)) ?? 1);
      });
    }
  }

  const pIdx = idGen.next();
  const pArr = idGen.next();
  const pBuf = idGen.next();
  const pI = idGen.next();
  const pRes = idGen.next();

  const xorCode = buildPureLuaXorFn(
    xorFn,
    idGen.next(),
    idGen.next(),
    idGen.next(),
    idGen.next(),
    idGen.next(),
    idGen.next()
  );

  const header =
    `local ${charAlias},${concatAlias}=string.char,table.concat ` +
    `${xorCode} ` +
    `local ${poolName}={${encodedEntries.join(',')}} ` +
    `local ${cacheName}={} ` +
    `local function ${decName}(${pIdx})` +
    `if ${cacheName}[${pIdx}] then return ${cacheName}[${pIdx}] end ` +
    `local ${pArr},${pBuf}=${poolName}[${pIdx}],{} ` +
    `for ${pI}=1,#${pArr} do ` +
    `${pBuf}[${pI}]=${charAlias}(${xorFn}(${pArr}[${pI}],(${baseKey}+${pI}*${stepKey}+${pIdx}*7)%256)) ` +
    `end ` +
    `local ${pRes}=${concatAlias}(${pBuf}) ` +
    `${cacheName}[${pIdx}]=${pRes} ` +
    `return ${pRes} end`;

  return { tokens: out, header, count: encryptedCount };
}

/**
 * Replaces safe integer literals with equivalent parenthesized arithmetic expressions.
 */
function obfuscateNumberLiterals(
  tokens: LuaToken[],
  rng: Prng
): { tokens: LuaToken[]; count: number } {
  let count = 0;
  const out = tokens.map((t) => {
    if (t.type !== 'number') return t;
    const cleaned = t.value.replace(/_/g, '');
    // Only transform clean non-negative base-10 integers up to 10,000,000
    if (!/^\d+$/.test(cleaned)) return t;
    const n = Number(cleaned);
    if (!Number.isSafeInteger(n) || n > 10_000_000) return t;

    const mode = rng.int(0, 2);
    let expr = '';
    if (mode === 0) {
      const offset = rng.int(41, 4999);
      expr = `(${n + offset}-${offset})`;
    } else if (mode === 1) {
      const a = rng.int(13, 899);
      const b = rng.int(17, 799);
      expr = `((${n + a + b}-${a})-${b})`;
    } else {
      const mul = rng.int(3, 19);
      const pad = rng.int(11, 251);
      const diff = n - mul * pad;
      expr = diff >= 0 ? `((${mul}*${pad})+${diff})` : `((${mul}*${pad})-${Math.abs(diff)})`;
    }
    count++;
    return { ...t, type: 'operator' as const, value: expr };
  });

  return { tokens: out, count };
}

/**
 * Injects semantically dead `do ... end` blocks with opaque predicates
 * at guaranteed safe block-entry points (never after `return`/`break`).
 */
function buildJunkBlock(rng: Prng, idGen: IdentifierGenerator): string {
  const v1 = idGen.next();
  const v2 = idGen.next();
  const a = rng.int(11, 197);
  const b = rng.int(3, 19);
  const pattern = rng.int(0, 2);

  if (pattern === 0) {
    // (a * b) == (a * b + 1) is always false
    return `do local ${v1}=${a} if (${v1}*${b})==(${v1}*${b}+1) then local ${v2}=${rng.int(100, 999)} ${v1}=${v2} end end`;
  }
  if (pattern === 1) {
    return `do local ${v1},${v2}=${a},${a + 1} if ${v1}>${v2} then ${v1}=${v2}-${a} end end`;
  }
  return `do local ${v1}=(${a}%2) if ${v1}<0 then local ${v2}=${b} ${v1}=${v2} end end`;
}

function injectJunkBlocks(
  tokens: LuaToken[],
  rng: Prng,
  idGen: IdentifierGenerator
): { tokens: LuaToken[]; count: number } {
  const out: LuaToken[] = [];
  let count = 0;

  // Insert one junk block at the start of the script
  out.push({ type: 'identifier', value: buildJunkBlock(rng, idGen), line: 1, column: 1 });
  out.push({ type: 'whitespace', value: ' ', line: 1, column: 1 });
  count++;

  // Insert inside safe block openings (`then`, `do`, `else`, `repeat`) with ~55% probability, capped at 12
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    out.push(t);

    if (
      count < 12 &&
      t.type === 'keyword' &&
      (t.value === 'do' || t.value === 'else' || t.value === 'repeat') &&
      rng.next() < 0.6
    ) {
      out.push({ type: 'whitespace', value: ' ', line: t.line, column: t.column });
      out.push({ type: 'identifier', value: buildJunkBlock(rng, idGen), line: t.line, column: t.column });
      out.push({ type: 'whitespace', value: ' ', line: t.line, column: t.column });
      count++;
    }
  }

  return { tokens: out, count };
}

/**
 * Generates a sandbox-safe anti-tamper guard using `pcall` so it degrades cleanly
 * in restricted environments like Roblox Luau.
 */
function buildAntiTamperSnippet(idGen: IdentifierGenerator): string {
  const okVar = idGen.next();
  const hkVar = idGen.next();
  return (
    `do if type(debug)=="table" and type(debug.gethook)=="function" then ` +
    `local ${okVar},${hkVar}=pcall(debug.gethook) ` +
    `if ${okVar} and ${hkVar}~=nil then return end end end`
  );
}

/**
 * Picks `count` distinct small integers to use as randomized VM opcode IDs,
 * so the numeric meaning of each opcode changes on every build/seed.
 */
function pickDistinctOpcodes(rng: Prng, count: number): number[] {
  const used = new Set<number>();
  const out: number[] = [];
  while (out.length < count) {
    const n = rng.int(10, 250);
    if (used.has(n)) continue;
    used.add(n);
    out.push(n);
  }
  return out;
}

/**
 * Wraps transformed Lua code inside an encrypted, chunk-shuffled payload loader,
 * reconstructed by a tiny program-counter driven opcode VM instead of a plain
 * loop: the real reassembly step and 1-2 inert decoy opcodes are interleaved
 * into a flat instruction tape, and every opcode ID is re-randomized per build.
 * This only protects the reconstruction/loader stage — it is not a full
 * bytecode compiler for arbitrary Lua semantics.
 */
function wrapInVmDispatchLoader(
  code: string,
  target: TargetRuntime,
  rng: Prng,
  idGen: IdentifierGenerator
): string {
  const rawBytes = Array.from(textEncoder.encode(code));
  const key0 = rng.int(29, 223);
  const keyStep = rng.int(5, 37);
  const shift = rng.int(13, 199);

  const encrypted = rawBytes.map((b, idx) => {
    const k = (key0 + (idx + 1) * keyStep) % 256;
    return ((b + shift) % 256) ^ k;
  });

  const chunkCount = Math.min(5, Math.max(2, Math.ceil(encrypted.length / 120)));
  const chunkSize = Math.ceil(encrypted.length / chunkCount);
  const chunks: number[][] = [];
  for (let i = 0; i < encrypted.length; i += chunkSize) {
    chunks.push(encrypted.slice(i, i + chunkSize));
  }

  const indices = rng.shuffle(chunks.map((_, i) => i));
  const shuffledLiterals = indices.map((origIdx) => `{${chunks[origIdx].join(',')}}`);
  const orderMap: number[] = [];
  for (let logical = 0; logical < chunks.length; logical++) {
    orderMap.push(indices.indexOf(logical) + 1);
  }

  // Randomized opcode IDs: real "append chunk" op + 2 inert decoy ops.
  const [OP_APPEND, OP_NOOP_A, OP_NOOP_B] = pickDistinctOpcodes(rng, 3);

  // Build a flat instruction tape [op, arg, op, arg, ...]; one real APPEND
  // instruction per chunk, with decoy NOOP instructions sprinkled between
  // them so the tape doesn't trivially look like "N identical real ops".
  const tape: number[] = [];
  for (let i = 0; i < chunks.length; i++) {
    if (rng.next() < 0.7) tape.push(OP_NOOP_A, rng.int(0, 255));
    tape.push(OP_APPEND, i + 1);
    if (rng.next() < 0.4) tape.push(OP_NOOP_B, rng.int(0, 255));
  }

  const xorFn = idGen.next();
  const tblVar = idGen.next();
  const ordVar = idGen.next();
  const outVar = idGen.next();
  const posVar = idGen.next();
  const jVar = idGen.next();
  const chVar = idGen.next();
  const ldrVar = idGen.next();
  const fnVar = idGen.next();
  const errVar = idGen.next();
  const scVar = idGen.next();
  const tcVar = idGen.next();
  const tapeVar = idGen.next();
  const pcVar = idGen.next();
  const opVar = idGen.next();
  const argVar = idGen.next();
  const scratchVar = idGen.next();

  let loaderExpr = '(loadstring or load)';
  if (target === 'luau' || target === 'lua51') {
    loaderExpr = 'loadstring';
  } else if (target === 'lua53') {
    loaderExpr = 'load';
  }

  const xorCode = buildPureLuaXorFn(
    xorFn,
    idGen.next(),
    idGen.next(),
    idGen.next(),
    idGen.next(),
    idGen.next(),
    idGen.next()
  );

  return (
    `return (function(...) ` +
    `local ${scVar},${tcVar}=string.char,table.concat ` +
    `${xorCode} ` +
    `local ${tblVar}={${shuffledLiterals.join(',')}} ` +
    `local ${ordVar}={${orderMap.join(',')}} ` +
    `local ${tapeVar}={${tape.join(',')}} ` +
    `local ${outVar},${posVar},${scratchVar}=({}),0,0 ` +
    `local ${pcVar}=1 ` +
    `while ${pcVar}<=#${tapeVar} do ` +
    `local ${opVar},${argVar}=${tapeVar}[${pcVar}],${tapeVar}[${pcVar}+1] ` +
    `if ${opVar}==${OP_APPEND} then ` +
    `local ${chVar}=${tblVar}[${ordVar}[${argVar}]] ` +
    `for ${jVar}=1,#${chVar} do ` +
    `${posVar}=${posVar}+1 ` +
    `${outVar}[${posVar}]=${scVar}((${xorFn}(${chVar}[${jVar}],(${key0}+${posVar}*${keyStep})%256)-${shift}+256)%256) ` +
    `end ` +
    `elseif ${opVar}==${OP_NOOP_A} then ${scratchVar}=(${scratchVar}+${argVar})%256 ` +
    `elseif ${opVar}==${OP_NOOP_B} then ${scratchVar}=(${scratchVar}+${argVar}*2)%256 ` +
    `end ` +
    `${pcVar}=${pcVar}+2 ` +
    `end ` +
    `local ${ldrVar}=${loaderExpr} ` +
    `local ${fnVar},${errVar}=${ldrVar}(${tcVar}(${outVar})) ` +
    `if not ${fnVar} then error(${errVar}) end ` +
    `return ${fnVar}(...) ` +
    `end)(...)`
  );
}

/**
 * Wraps transformed Lua code inside an encrypted, chunk-shuffled payload loader.
 */
function wrapInEncryptedLoader(
  code: string,
  target: TargetRuntime,
  rng: Prng,
  idGen: IdentifierGenerator
): string {
  const rawBytes = Array.from(textEncoder.encode(code));
  const key0 = rng.int(29, 223);
  const keyStep = rng.int(5, 37);
  const shift = rng.int(13, 199);

  // Encrypt each byte with affine shift + rolling XOR
  const encrypted = rawBytes.map((b, idx) => {
    const k = (key0 + (idx + 1) * keyStep) % 256;
    return ((b + shift) % 256) ^ k;
  });

  // Split into 2..5 chunks and shuffle order
  const chunkCount = Math.min(5, Math.max(2, Math.ceil(encrypted.length / 120)));
  const chunkSize = Math.ceil(encrypted.length / chunkCount);
  const chunks: number[][] = [];
  for (let i = 0; i < encrypted.length; i += chunkSize) {
    chunks.push(encrypted.slice(i, i + chunkSize));
  }

  const indices = rng.shuffle(chunks.map((_, i) => i));
  const shuffledLiterals = indices.map((origIdx) => `{${chunks[origIdx].join(',')}}`);
  // Order map: for each logical chunk 0..k-1, find its 1-based position in shuffled table
  const orderMap: number[] = [];
  for (let logical = 0; logical < chunks.length; logical++) {
    orderMap.push(indices.indexOf(logical) + 1);
  }

  const xorFn = idGen.next();
  const tblVar = idGen.next();
  const ordVar = idGen.next();
  const outVar = idGen.next();
  const posVar = idGen.next();
  const iVar = idGen.next();
  const jVar = idGen.next();
  const chVar = idGen.next();
  const ldrVar = idGen.next();
  const fnVar = idGen.next();
  const errVar = idGen.next();
  const scVar = idGen.next();
  const tcVar = idGen.next();

  let loaderExpr = '(loadstring or load)';
  if (target === 'luau' || target === 'lua51') {
    loaderExpr = 'loadstring';
  } else if (target === 'lua53') {
    loaderExpr = 'load';
  }

  const xorCode = buildPureLuaXorFn(
    xorFn,
    idGen.next(),
    idGen.next(),
    idGen.next(),
    idGen.next(),
    idGen.next(),
    idGen.next()
  );

  return (
    `return (function(...) ` +
    `local ${scVar},${tcVar}=string.char,table.concat ` +
    `${xorCode} ` +
    `local ${tblVar}={${shuffledLiterals.join(',')}} ` +
    `local ${ordVar}={${orderMap.join(',')}} ` +
    `local ${outVar},${posVar}={},0 ` +
    `for ${iVar}=1,#${ordVar} do ` +
    `local ${chVar}=${tblVar}[${ordVar}[${iVar}]] ` +
    `for ${jVar}=1,#${chVar} do ` +
    `${posVar}=${posVar}+1 ` +
    `${outVar}[${posVar}]=${scVar}((${xorFn}(${chVar}[${jVar}],(${key0}+${posVar}*${keyStep})%256)-${shift}+256)%256) ` +
    `end end ` +
    `local ${ldrVar}=${loaderExpr} ` +
    `local ${fnVar},${errVar}=${ldrVar}(${tcVar}(${outVar})) ` +
    `if not ${fnVar} then error(${errVar}) end ` +
    `return ${fnVar}(...) ` +
    `end)(...)`
  );
}

export function obfuscateLua(source: string, options: ObfuscatorOptions): ObfuscationResult {
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const warnings: string[] = [];

  if (!source.trim()) {
    return {
      ok: false,
      code: '',
      error: {
        message: 'Masukkan kode Lua terlebih dahulu sebelum melakukan obfuscate.',
        line: 1,
        column: 1,
      },
      warnings,
    };
  }

  let tokens: LuaToken[];
  try {
    tokens = tokenizeLua(source);
  } catch (err) {
    if (err instanceof LuaLexError) {
      return { ok: false, code: '', error: err.diagnostic, warnings };
    }
    return {
      ok: false,
      code: '',
      error: { message: 'Gagal memproses token kode Lua.', line: 1, column: 1 },
      warnings,
    };
  }

  const structError = validateLuaStructure(tokens);
  if (structError) {
    return { ok: false, code: '', error: structError, warnings };
  }

  // Warn if Luau target uses loader wrapper (Roblox ServerScriptService needs LoadStringEnabled)
  if (options.target === 'luau' && options.wrapLoader) {
    warnings.push('Pada Roblox Studio standar, loadstring memerlukan LoadStringEnabled aktif (atau jalankan di executor Luau).');
  }

  const hasInterpolated = tokens.some((t) => t.type === 'interpolated_string');
  if (hasInterpolated && options.encryptStrings) {
    warnings.push('String interpolasi backtick (`...`) dibiarkan utuh agar ekspresi di dalam { } tetap valid.');
  }

  // Reserve all existing identifiers to prevent any collision with globals
  const existingIds = new Set<string>(NEVER_RENAME);
  for (const t of tokens) {
    if (t.type === 'identifier') existingIds.add(t.value);
  }

  const rng = createPrng(options.seed);
  const idGen = new IdentifierGenerator(options.identifierStyle, rng, existingIds);

  const activePasses: string[] = [];
  let commentsStripped = 0;
  let localsRenamed = 0;
  let stringsEncrypted = 0;
  let numbersObfuscated = 0;
  let junkBlocksInjected = 0;

  // 1. Strip comments
  if (options.stripComments) {
    const filtered: LuaToken[] = [];
    for (const t of tokens) {
      if (t.type === 'comment') {
        commentsStripped++;
        continue;
      }
      filtered.push(t);
    }
    tokens = filtered;
    activePasses.push('Hapus Komentar');
  }

  // 2. Rename locals
  if (options.renameLocals) {
    const res = renameLocalIdentifiers(tokens, idGen);
    tokens = res.tokens;
    localsRenamed = res.count;
    activePasses.push('Rename Lokal');
  }

  // 3. Encrypt strings
  let stringHeader = '';
  if (options.encryptStrings) {
    const res = encryptStringLiterals(tokens, rng, idGen);
    tokens = res.tokens;
    stringHeader = res.header;
    stringsEncrypted = res.count;
    activePasses.push('Enkripsi String');
  }

  // 4. Obfuscate numbers
  if (options.obfuscateNumbers) {
    const res = obfuscateNumberLiterals(tokens, rng);
    tokens = res.tokens;
    numbersObfuscated = res.count;
    activePasses.push('Obfuskasi Angka');
  }

  // 5. Inject junk blocks
  if (options.injectJunk) {
    const res = injectJunkBlocks(tokens, rng, idGen);
    tokens = res.tokens;
    junkBlocksInjected = res.count;
    activePasses.push('Junk Code');
  }

  // Emit body
  const effectiveMinify = options.minify || options.wrapLoader;
  let body = emitTokens(tokens, effectiveMinify);
  if (options.minify) {
    activePasses.push('Minify');
  }

  // Combine runtime headers
  const preambleParts: string[] = [];
  if (options.antiTamper) {
    preambleParts.push(buildAntiTamperSnippet(idGen));
    activePasses.push('Anti-Tamper');
  }
  if (stringHeader) {
    preambleParts.push(stringHeader);
  }

  let output = preambleParts.length > 0
    ? `${preambleParts.join(effectiveMinify ? ' ' : '\n')}${effectiveMinify ? ' ' : '\n\n'}${body}`
    : body;

  // 6. Optional encrypted payload loader (plain loop, or opcode-dispatch VM loader)
  if (options.wrapLoader) {
    if (options.vmProtect) {
      output = wrapInVmDispatchLoader(output, options.target, rng, idGen);
      activePasses.push('Payload Loader (VM)');
    } else {
      output = wrapInEncryptedLoader(output, options.target, rng, idGen);
      activePasses.push('Payload Loader');
    }
  }

  // 7. Watermark banner
  const cleanWatermark = options.watermark.replace(/[\r\n]+/g, ' ').trim();
  if (cleanWatermark) {
    output = `-- ${cleanWatermark}\n${output}`;
  }

  const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const inputBytes = byteLength(source);
  const outputBytes = byteLength(output);

  return {
    ok: true,
    code: output,
    warnings,
    stats: {
      inputBytes,
      outputBytes,
      inputLines: lineCount(source),
      outputLines: lineCount(output),
      sizeRatio: inputBytes > 0 ? Number((outputBytes / inputBytes).toFixed(2)) : 0,
      stringsEncrypted,
      localsRenamed,
      numbersObfuscated,
      junkBlocksInjected,
      commentsStripped,
      durationMs: Math.max(0.1, Number((endTime - startTime).toFixed(1))),
      activePasses,
    },
  };
}
