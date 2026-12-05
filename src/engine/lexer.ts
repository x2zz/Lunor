import type { LuaDiagnostic } from './types';

export type TokenType =
  | 'whitespace'
  | 'newline'
  | 'comment'
  | 'string'
  | 'interpolated_string'
  | 'number'
  | 'keyword'
  | 'identifier'
  | 'operator';

export interface LuaToken {
  type: TokenType;
  value: string;
  line: number;
  column: number;
  isLongComment?: boolean;
  isLongString?: boolean;
}

export const LUA_KEYWORDS = new Set<string>([
  'and',
  'break',
  'do',
  'else',
  'elseif',
  'end',
  'false',
  'for',
  'function',
  'goto',
  'if',
  'in',
  'local',
  'nil',
  'not',
  'or',
  'repeat',
  'return',
  'then',
  'true',
  'until',
  'while',
]);

// Multi-character operators ordered longest-first (includes Lua 5.3/5.4 and Luau compound ops)
const MULTI_CHAR_OPS = [
  '...',
  '..=',
  '//=',
  '==',
  '~=',
  '<=',
  '>=',
  '..',
  '::',
  '//',
  '<<',
  '>>',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '^=',
  '->',
];

const SINGLE_CHAR_OPS = new Set([
  '+', '-', '*', '/', '%', '^', '#', '&', '~', '|',
  '<', '>', '=', '(', ')', '{', '}', '[', ']', ';',
  ':', ',', '.', '?',
]);

export class LuaLexError extends Error {
  public diagnostic: LuaDiagnostic;
  constructor(message: string, line: number, column: number) {
    super(message);
    this.name = 'LuaLexError';
    this.diagnostic = { message, line, column };
  }
}

function isIdentStart(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
}

function isIdentPart(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95;
}

function isDigit(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return c >= 48 && c <= 57;
}

function isHexDigit(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
}

function matchLongBracketOpen(src: string, pos: number): number {
  if (src[pos] !== '[') return -1;
  let i = pos + 1;
  while (i < src.length && src[i] === '=') {
    i++;
  }
  if (src[i] === '[') {
    return i - (pos + 1); // number of '=' signs
  }
  return -1;
}

export function tokenizeLua(source: string): LuaToken[] {
  const tokens: LuaToken[] = [];
  const len = source.length;
  let pos = 0;
  let line = 1;
  let col = 1;

  const advance = (count = 1): void => {
    for (let k = 0; k < count; k++) {
      if (source[pos] === '\n') {
        line++;
        col = 1;
      } else {
        col++;
      }
      pos++;
    }
  };

  while (pos < len) {
    const ch = source[pos];
    const startLine = line;
    const startCol = col;

    // Newlines
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && source[pos + 1] === '\n') {
        tokens.push({ type: 'newline', value: '\r\n', line: startLine, column: startCol });
        advance(2);
      } else {
        tokens.push({ type: 'newline', value: ch, line: startLine, column: startCol });
        advance(1);
      }
      continue;
    }

    // Horizontal whitespace
    if (ch === ' ' || ch === '\t' || ch === '\f' || ch === '\v') {
      const start = pos;
      while (pos < len && (source[pos] === ' ' || source[pos] === '\t' || source[pos] === '\f' || source[pos] === '\v')) {
        advance(1);
      }
      tokens.push({ type: 'whitespace', value: source.slice(start, pos), line: startLine, column: startCol });
      continue;
    }

    // Comments: -- or --[[ ... ]]
    if (ch === '-' && source[pos + 1] === '-') {
      const start = pos;
      advance(2);
      const eqLevel = matchLongBracketOpen(source, pos);
      if (eqLevel >= 0) {
        advance(eqLevel + 2);
        const closeSeq = `]${'='.repeat(eqLevel)}]`;
        const closeIdx = source.indexOf(closeSeq, pos);
        if (closeIdx === -1) {
          throw new LuaLexError(
            `Komentar multi-baris belum ditutup (diharapkan ${closeSeq}).`,
            startLine,
            startCol
          );
        }
        advance(closeIdx - pos + closeSeq.length);
        tokens.push({
          type: 'comment',
          value: source.slice(start, pos),
          line: startLine,
          column: startCol,
          isLongComment: true,
        });
      } else {
        while (pos < len && source[pos] !== '\n' && source[pos] !== '\r') {
          advance(1);
        }
        tokens.push({
          type: 'comment',
          value: source.slice(start, pos),
          line: startLine,
          column: startCol,
          isLongComment: false,
        });
      }
      continue;
    }

    // Long bracket strings: [[...]] or [=[...]=]
    if (ch === '[') {
      const eqLevel = matchLongBracketOpen(source, pos);
      if (eqLevel >= 0) {
        const start = pos;
        advance(eqLevel + 2);
        const closeSeq = `]${'='.repeat(eqLevel)}]`;
        const closeIdx = source.indexOf(closeSeq, pos);
        if (closeIdx === -1) {
          throw new LuaLexError(
            `String kurung panjang belum ditutup (diharapkan ${closeSeq}).`,
            startLine,
            startCol
          );
        }
        advance(closeIdx - pos + closeSeq.length);
        tokens.push({
          type: 'string',
          value: source.slice(start, pos),
          line: startLine,
          column: startCol,
          isLongString: true,
        });
        continue;
      }
    }

    // Quoted strings: '...' or "..."
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = pos;
      advance(1);
      let closed = false;
      while (pos < len) {
        const c = source[pos];
        if (c === '\\') {
          if (pos + 1 >= len) {
            throw new LuaLexError('Karakter escape tidak lengkap di akhir string.', line, col);
          }
          if (source[pos + 1] === '\r' && source[pos + 2] === '\n') {
            advance(3);
          } else {
            advance(2);
          }
          continue;
        }
        if (c === '\n' || c === '\r') {
          throw new LuaLexError(`String ${quote}...${quote} belum ditutup sebelum akhir baris.`, startLine, startCol);
        }
        if (c === quote) {
          advance(1);
          closed = true;
          break;
        }
        advance(1);
      }
      if (!closed) {
        throw new LuaLexError(`String ${quote}...${quote} belum ditutup.`, startLine, startCol);
      }
      tokens.push({
        type: 'string',
        value: source.slice(start, pos),
        line: startLine,
        column: startCol,
        isLongString: false,
      });
      continue;
    }

    // Luau interpolated backtick strings: `hello {x}`
    if (ch === '`') {
      const start = pos;
      advance(1);
      let braceDepth = 0;
      let closed = false;
      while (pos < len) {
        const c = source[pos];
        if (c === '\\') {
          advance(Math.min(2, len - pos));
          continue;
        }
        if (c === '{') {
          braceDepth++;
          advance(1);
          continue;
        }
        if (c === '}' && braceDepth > 0) {
          braceDepth--;
          advance(1);
          continue;
        }
        if (c === '`' && braceDepth === 0) {
          advance(1);
          closed = true;
          break;
        }
        advance(1);
      }
      if (!closed) {
        throw new LuaLexError('String interpolasi backtick (`...`) belum ditutup.', startLine, startCol);
      }
      tokens.push({
        type: 'interpolated_string',
        value: source.slice(start, pos),
        line: startLine,
        column: startCol,
      });
      continue;
    }

    // Numbers: decimal, hex (0x), binary (0b Luau), floats, scientific notation
    if (isDigit(ch) || (ch === '.' && pos + 1 < len && isDigit(source[pos + 1]))) {
      const start = pos;
      if (ch === '0' && (source[pos + 1] === 'x' || source[pos + 1] === 'X')) {
        advance(2);
        while (pos < len && (isHexDigit(source[pos]) || source[pos] === '_')) advance(1);
        if (pos < len && source[pos] === '.') {
          advance(1);
          while (pos < len && (isHexDigit(source[pos]) || source[pos] === '_')) advance(1);
        }
        if (pos < len && (source[pos] === 'p' || source[pos] === 'P')) {
          advance(1);
          if (pos < len && (source[pos] === '+' || source[pos] === '-')) advance(1);
          while (pos < len && (isDigit(source[pos]) || source[pos] === '_')) advance(1);
        }
      } else if (ch === '0' && (source[pos + 1] === 'b' || source[pos + 1] === 'B')) {
        advance(2);
        while (pos < len && (source[pos] === '0' || source[pos] === '1' || source[pos] === '_')) advance(1);
      } else {
        while (pos < len && (isDigit(source[pos]) || source[pos] === '_')) advance(1);
        if (pos < len && source[pos] === '.' && source[pos + 1] !== '.') {
          advance(1);
          while (pos < len && (isDigit(source[pos]) || source[pos] === '_')) advance(1);
        }
        if (pos < len && (source[pos] === 'e' || source[pos] === 'E')) {
          advance(1);
          if (pos < len && (source[pos] === '+' || source[pos] === '-')) advance(1);
          while (pos < len && (isDigit(source[pos]) || source[pos] === '_')) advance(1);
        }
      }
      tokens.push({ type: 'number', value: source.slice(start, pos), line: startLine, column: startCol });
      continue;
    }

    // Identifiers & keywords
    if (isIdentStart(ch)) {
      const start = pos;
      advance(1);
      while (pos < len && isIdentPart(source[pos])) {
        advance(1);
      }
      const word = source.slice(start, pos);
      tokens.push({
        type: LUA_KEYWORDS.has(word) ? 'keyword' : 'identifier',
        value: word,
        line: startLine,
        column: startCol,
      });
      continue;
    }

    // Multi-char operators
    let matchedOp = '';
    for (const op of MULTI_CHAR_OPS) {
      if (source.startsWith(op, pos)) {
        matchedOp = op;
        break;
      }
    }
    if (matchedOp) {
      tokens.push({ type: 'operator', value: matchedOp, line: startLine, column: startCol });
      advance(matchedOp.length);
      continue;
    }

    // Single-char operators
    if (SINGLE_CHAR_OPS.has(ch)) {
      tokens.push({ type: 'operator', value: ch, line: startLine, column: startCol });
      advance(1);
      continue;
    }

    // Shebang on very first line (#!)
    if (pos === 0 && ch === '#' && source[pos + 1] === '!') {
      const start = pos;
      while (pos < len && source[pos] !== '\n' && source[pos] !== '\r') advance(1);
      tokens.push({ type: 'comment', value: source.slice(start, pos), line: startLine, column: startCol });
      continue;
    }

    throw new LuaLexError(`Karakter tidak dikenali '${ch}'.`, startLine, startCol);
  }

  return tokens;
}

/**
 * Validates balanced blocks (`function`/`if`/`for`/`while`/`do`/`repeat` vs `end`/`until`)
 * and delimiter pairs (`()`, `{}`, `[]`).
 */
export function validateLuaStructure(tokens: LuaToken[]): LuaDiagnostic | null {
  const sig = tokens.filter((t) => t.type !== 'whitespace' && t.type !== 'newline' && t.type !== 'comment');
  const blockStack: Array<{ kind: string; line: number; column: number }> = [];
  const delimStack: Array<{ open: string; expected: string; line: number; column: number }> = [];

  for (let i = 0; i < sig.length; i++) {
    const t = sig[i];

    if (t.type === 'operator') {
      if (t.value === '(') delimStack.push({ open: '(', expected: ')', line: t.line, column: t.column });
      else if (t.value === '{') delimStack.push({ open: '{', expected: '}', line: t.line, column: t.column });
      else if (t.value === '[') delimStack.push({ open: '[', expected: ']', line: t.line, column: t.column });
      else if (t.value === ')' || t.value === '}' || t.value === ']') {
        const top = delimStack.pop();
        if (!top) {
          return { message: `Tanda '${t.value}' tidak memiliki pasangan pembuka.`, line: t.line, column: t.column };
        }
        if (top.expected !== t.value) {
          return {
            message: `Tanda penutup tidak cocok: ditemukan '${t.value}', diharapkan '${top.expected}' untuk '${top.open}' di baris ${top.line}.`,
            line: t.line,
            column: t.column,
          };
        }
      }
    }

    if (t.type === 'keyword') {
      if (t.value === 'function') {
        blockStack.push({ kind: 'function', line: t.line, column: t.column });
      } else if (t.value === 'if') {
        // Distinguish Luau inline if-expression inside parens? No, wait: Luau `local x = if a then b else c` has no `end`.
        // Detect classic statement `if` vs Luau expression `if`: preceded by `=`, `(`, `,`, `return`, `{`, `[`, binary op
        const prev = i > 0 ? sig[i - 1] : null;
        const isLuauIfExpr =
          prev !== null &&
          ((prev.type === 'operator' && ['=', '(', ',', '{', '[', '+', '-', '*', '/', '..', '==', '~=', '<', '>', '<=', '>='].includes(prev.value)) ||
            (prev.type === 'keyword' && ['return', 'and', 'or', 'not', 'then', 'else'].includes(prev.value)));
        if (!isLuauIfExpr) {
          blockStack.push({ kind: 'if', line: t.line, column: t.column });
        }
      } else if (t.value === 'for' || t.value === 'while') {
        blockStack.push({ kind: t.value, line: t.line, column: t.column });
      } else if (t.value === 'do') {
        // If matching a `for` or `while` already on top (without an intervening `do`), don't push twice
        const top = blockStack[blockStack.length - 1];
        if (top && (top.kind === 'for' || top.kind === 'while')) {
          top.kind = `${top.kind}_body`;
        } else {
          blockStack.push({ kind: 'do', line: t.line, column: t.column });
        }
      } else if (t.value === 'repeat') {
        blockStack.push({ kind: 'repeat', line: t.line, column: t.column });
      } else if (t.value === 'until') {
        const top = blockStack.pop();
        if (!top || top.kind !== 'repeat') {
          return { message: `Kata kunci 'until' tidak memiliki pasangan 'repeat'.`, line: t.line, column: t.column };
        }
      } else if (t.value === 'end') {
        const top = blockStack.pop();
        if (!top) {
          return { message: `Kata kunci 'end' berlebih tanpa blok pembuka.`, line: t.line, column: t.column };
        }
        if (top.kind === 'repeat') {
          return {
            message: `Blok 'repeat' di baris ${top.line} harus ditutup dengan 'until', bukan 'end'.`,
            line: t.line,
            column: t.column,
          };
        }
      }
    }
  }

  if (delimStack.length > 0) {
    const unclosed = delimStack[delimStack.length - 1];
    return {
      message: `Tanda '${unclosed.open}' belum ditutup (diharapkan '${unclosed.expected}').`,
      line: unclosed.line,
      column: unclosed.column,
    };
  }

  if (blockStack.length > 0) {
    const unclosed = blockStack[blockStack.length - 1];
    const label = unclosed.kind.replace('_body', '');
    const closer = label === 'repeat' ? 'until' : 'end';
    return {
      message: `Blok '${label}' di baris ${unclosed.line} belum ditutup dengan '${closer}'.`,
      line: unclosed.line,
      column: unclosed.column,
    };
  }

  return null;
}

const textEncoder = new TextEncoder();

/**
 * Decodes a Lua string literal token into raw bytes (UTF-8 for characters, exact byte for \ddd / \xHH).
 * Returns null if the literal contains an unsupported escape so caller can safely keep it verbatim.
 */
export function decodeLuaStringToBytes(raw: string, isLongString?: boolean): number[] | null {
  if (isLongString) {
    const eqEnd = raw.indexOf('[', 1);
    if (eqEnd === -1) return null;
    const eqLen = eqEnd - 1;
    let body = raw.slice(eqEnd + 1, raw.length - (eqLen + 2));
    // Per Lua spec, an immediate first newline after opening [[ is ignored
    if (body.startsWith('\r\n')) body = body.slice(2);
    else if (body.startsWith('\n') || body.startsWith('\r')) body = body.slice(1);
    return Array.from(textEncoder.encode(body));
  }

  const inner = raw.slice(1, -1);
  const bytes: number[] = [];
  let i = 0;

  while (i < inner.length) {
    const ch = inner[i];
    if (ch !== '\\') {
      const cp = inner.codePointAt(i)!;
      const charStr = String.fromCodePoint(cp);
      const encoded = textEncoder.encode(charStr);
      for (const b of encoded) bytes.push(b);
      i += charStr.length;
      continue;
    }

    i++; // skip '\'
    if (i >= inner.length) return null;
    const esc = inner[i];
    switch (esc) {
      case 'a': bytes.push(7); i++; break;
      case 'b': bytes.push(8); i++; break;
      case 'f': bytes.push(12); i++; break;
      case 'n': bytes.push(10); i++; break;
      case 'r': bytes.push(13); i++; break;
      case 't': bytes.push(9); i++; break;
      case 'v': bytes.push(11); i++; break;
      case '\\': bytes.push(92); i++; break;
      case '"': bytes.push(34); i++; break;
      case "'": bytes.push(39); i++; break;
      case '\n': bytes.push(10); i++; break;
      case '\r':
        bytes.push(10);
        i += inner[i + 1] === '\n' ? 2 : 1;
        break;
      case 'z':
        // Skip following whitespace
        i++;
        while (i < inner.length && /\s/.test(inner[i])) i++;
        break;
      case 'x': {
        const hex = inner.slice(i + 1, i + 3);
        if (hex.length !== 2 || !/^[0-9a-fA-F]{2}$/.test(hex)) return null;
        bytes.push(parseInt(hex, 16));
        i += 3;
        break;
      }
      case 'u': {
        if (inner[i + 1] !== '{') return null;
        const endBrace = inner.indexOf('}', i + 2);
        if (endBrace === -1) return null;
        const hex = inner.slice(i + 2, endBrace);
        if (!/^[0-9a-fA-F]+$/.test(hex)) return null;
        const cp = parseInt(hex, 16);
        if (cp > 0x10ffff) return null;
        const encoded = textEncoder.encode(String.fromCodePoint(cp));
        for (const b of encoded) bytes.push(b);
        i = endBrace + 1;
        break;
      }
      default: {
        if (isDigit(esc)) {
          let digits = esc;
          i++;
          if (i < inner.length && isDigit(inner[i])) { digits += inner[i]; i++; }
          if (i < inner.length && isDigit(inner[i])) { digits += inner[i]; i++; }
          const val = parseInt(digits, 10);
          if (val > 255) return null;
          bytes.push(val);
        } else {
          // Unknown escape - skip encryption for this literal
          return null;
        }
      }
    }
  }

  return bytes;
}
