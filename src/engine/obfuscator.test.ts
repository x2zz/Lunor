import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeLuaStringToBytes, tokenizeLua, validateLuaStructure } from './lexer';
import { obfuscateLua } from './obfuscator';
import { LUA_SAMPLES } from './samples';
import { createDefaultOptions, detectPreset, PRESET_CONFIGS, type PresetId } from './types';

test('lexer tokenizes comments, strings, numbers, and operators cleanly', () => {
  const src = `
    -- single line
    --[[ multi
      line ]]
    local x = 0xFF + 3.14
    local s = "halo\\ndunia"
    local m = [=[panjang [nested]]=]
    return x ~= 0 and s .. m
  `;
  const tokens = tokenizeLua(src);
  assert.equal(validateLuaStructure(tokens), null);
  assert.ok(tokens.some((t) => t.type === 'comment' && !t.isLongComment));
  assert.ok(tokens.some((t) => t.type === 'comment' && t.isLongComment));
  assert.ok(tokens.some((t) => t.type === 'string' && t.isLongString));
  assert.ok(tokens.some((t) => t.type === 'number' && t.value === '0xFF'));
  assert.ok(tokens.some((t) => t.type === 'operator' && t.value === '~='));
});

test('decodeLuaStringToBytes handles escapes, hex, unicode, and long brackets', () => {
  const decoder = new TextDecoder();
  const b1 = decodeLuaStringToBytes('"halo\\n\\x41\\066"');
  assert.ok(b1);
  assert.equal(decoder.decode(new Uint8Array(b1)), 'halo\nAB');

  const b2 = decodeLuaStringToBytes('[[\nbaris 1\nbaris 2]]', true);
  assert.ok(b2);
  assert.equal(decoder.decode(new Uint8Array(b2)), 'baris 1\nbaris 2');
});

test('syntax validation catches empty input, unclosed strings, and unbalanced blocks', () => {
  const opts = createDefaultOptions('test-seed');

  const emptyRes = obfuscateLua('   \n  ', opts);
  assert.equal(emptyRes.ok, false);
  assert.ok(emptyRes.error?.message);

  const unclosedStr = obfuscateLua('local a = "belum tutup', opts);
  assert.equal(unclosedStr.ok, false);
  assert.equal(unclosedStr.error?.line, 1);

  const unclosedBlock = obfuscateLua('local function foo()\n  print(1)\n', opts);
  assert.equal(unclosedBlock.ok, false);
  assert.equal(unclosedBlock.error?.line, 1);

  const extraEnd = obfuscateLua('local x = 1\nend', opts);
  assert.equal(extraEnd.ok, false);
  assert.equal(extraEnd.error?.line, 2);

  const badDelim = obfuscateLua('local t = { 1, 2 )', opts);
  assert.equal(badDelim.ok, false);
  assert.equal(badDelim.error?.line, 1);
});

test('obfuscation is deterministic for identical seeds and varies across seeds', () => {
  const src = `local rahasia = "Kunci rahasia 123"\nprint(rahasia)`;
  const r1 = obfuscateLua(src, createDefaultOptions('seed-alpha'));
  const r2 = obfuscateLua(src, createDefaultOptions('seed-alpha'));
  const r3 = obfuscateLua(src, createDefaultOptions('seed-beta'));

  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(r3.ok, true);
  assert.equal(r1.code, r2.code);
  assert.notEqual(r1.code, r3.code);
});

test('renameLocals renames locals/params while preserving globals, table keys, and methods', () => {
  const src = `
    local Players = game:GetService("Players")
    local function hitung(nilaiAwal)
      local hasil = { total = nilaiAwal + 1 }
      return hasil.total
    end
    print(Players.Name, hitung(10))
  `;
  const opts = {
    ...createDefaultOptions('rename-seed'),
    encryptStrings: false,
    obfuscateNumbers: false,
    injectJunk: false,
    wrapLoader: false,
    watermark: '',
  };
  const res = obfuscateLua(src, opts);
  assert.equal(res.ok, true);
  assert.ok(res.stats && res.stats.localsRenamed >= 4);
  // Globals, method names, and table field keys stay intact
  assert.ok(res.code.includes('game:GetService'));
  assert.ok(res.code.includes('total='));
  assert.ok(res.code.includes('.total'));
  assert.ok(res.code.includes('.Name'));
  assert.ok(res.code.includes('print('));
  // Local identifier names should be renamed away
  assert.equal(res.code.includes('nilaiAwal'), false);
  assert.equal(res.code.includes('local Players'), false);
  assert.equal(res.code.includes('local hasil'), false);
});

test('encryptStrings strips plaintext and wraps Lua call-without-parens sugar safely', () => {
  const src = `print "rahasia_super_aman"\nlocal x = 'halo'`;
  const res = obfuscateLua(src, {
    ...createDefaultOptions('str-seed'),
    wrapLoader: false,
    watermark: '',
  });
  assert.equal(res.ok, true);
  assert.equal(res.code.includes('rahasia_super_aman'), false);
  assert.equal(res.code.includes('halo'), false);
  assert.equal(res.stats?.stringsEncrypted, 2);
  // Call sugar `print "str"` must become `print((decoder(idx)))` or `print(decoder(idx))` with parens
  assert.match(res.code, /print\(_0x[0-9a-f]+\(\d+\)\)/);
  // Output re-tokenizes with zero structural errors
  const outTokens = tokenizeLua(res.code);
  assert.equal(validateLuaStructure(outTokens), null);
});

test('wrapLoader emits target-specific loader expression and handles Luau warning', () => {
  const src = 'local x = 42\nprint(x)';

  const uni = obfuscateLua(src, { ...createDefaultOptions('w1'), ...PRESET_CONFIGS.max, target: 'universal' });
  assert.equal(uni.ok, true);
  assert.ok(uni.code.includes('(loadstring or load)'));

  const lua53 = obfuscateLua(src, { ...createDefaultOptions('w2'), ...PRESET_CONFIGS.max, target: 'lua53' });
  assert.equal(lua53.ok, true);
  assert.ok(lua53.code.includes('=load '));

  const luau = obfuscateLua(src, { ...createDefaultOptions('w3'), ...PRESET_CONFIGS.max, target: 'luau' });
  assert.equal(luau.ok, true);
  assert.ok(luau.code.includes('=loadstring '));
  assert.ok(luau.warnings.length > 0);
});

test('vmProtect produces an opcode-dispatch loader that still reassembles to valid Lua', () => {
  const src = 'local x = 10\nfor i = 1, x do print(i * 2) end';

  const withoutVm = obfuscateLua(src, {
    ...createDefaultOptions('vm-off'),
    ...PRESET_CONFIGS.max,
    vmProtect: false,
  });
  const withVm = obfuscateLua(src, {
    ...createDefaultOptions('vm-on'),
    ...PRESET_CONFIGS.max,
    vmProtect: true,
  });

  assert.equal(withoutVm.ok, true);
  assert.equal(withVm.ok, true);
  assert.notEqual(withoutVm.code, withVm.code);

  // The VM build must introduce a program-counter dispatch loop...
  assert.match(withVm.code, /while .+<=#.+ do/);
  // ...and must NOT fall back to the plain reconstruction loop's shape.
  assert.notEqual(withVm.stats?.activePasses.includes('Payload Loader (VM)'), false);
  assert.equal(withoutVm.stats?.activePasses.includes('Payload Loader'), true);

  const outTokens = tokenizeLua(withVm.code);
  assert.equal(validateLuaStructure(outTokens), null);

  // Turning wrapLoader off makes vmProtect inert (no dispatch loop emitted).
  const vmWithoutLoader = obfuscateLua(src, {
    ...createDefaultOptions('vm-inert'),
    ...PRESET_CONFIGS.max,
    wrapLoader: false,
    vmProtect: true,
  });
  assert.equal(vmWithoutLoader.ok, true);
  assert.equal(vmWithoutLoader.stats?.activePasses.includes('Payload Loader (VM)'), false);
});

test('all sample scripts produce structurally valid Lua across all 4 presets', () => {
  const presets: Array<Exclude<PresetId, 'custom'>> = ['light', 'standard', 'high', 'max'];
  for (const sample of LUA_SAMPLES) {
    for (const preset of presets) {
      const opts = {
        ...createDefaultOptions(`s-${sample.id}-${preset}`),
        ...PRESET_CONFIGS[preset],
        target: sample.target,
      };
      assert.equal(detectPreset(opts), preset);
      const res = obfuscateLua(sample.code, opts);
      assert.equal(res.ok, true, `Failed on ${sample.id} with preset ${preset}: ${res.error?.message}`);
      const tokens = tokenizeLua(res.code);
      assert.equal(
        validateLuaStructure(tokens),
        null,
        `Invalid structure emitted for ${sample.id} (${preset})`
      );
    }
  }
});

test('preserves Luau backtick interpolated strings with warning', () => {
  const src = 'local nama = "Budi"\nprint(`Halo {nama}!`)';
  const res = obfuscateLua(src, {
    ...createDefaultOptions('interp-seed'),
    renameLocals: false,
    encryptStrings: true,
    wrapLoader: false,
  });
  assert.equal(res.ok, true);
  assert.ok(res.code.includes('`Halo {nama}!`'));
  assert.ok(res.warnings.some((w) => w.includes('backtick')));
});
