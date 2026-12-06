export type PresetId = 'light' | 'standard' | 'high' | 'max' | 'custom';

export type TargetRuntime = 'universal' | 'luau' | 'lua51' | 'lua53';

export type IdentifierStyle = 'confusable' | 'hex' | 'short';

export interface ObfuscatorOptions {
  target: TargetRuntime;
  identifierStyle: IdentifierStyle;
  stripComments: boolean;
  renameLocals: boolean;
  encryptStrings: boolean;
  obfuscateNumbers: boolean;
  injectJunk: boolean;
  antiTamper: boolean;
  wrapLoader: boolean;
  vmProtect: boolean;
  minify: boolean;
  watermark: string;
  seed: string;
}

export interface ObfuscationStats {
  inputBytes: number;
  outputBytes: number;
  inputLines: number;
  outputLines: number;
  sizeRatio: number;
  stringsEncrypted: number;
  localsRenamed: number;
  numbersObfuscated: number;
  junkBlocksInjected: number;
  commentsStripped: number;
  durationMs: number;
  activePasses: string[];
}

export interface LuaDiagnostic {
  message: string;
  line: number;
  column: number;
}

export interface ObfuscationResult {
  ok: boolean;
  code: string;
  stats?: ObfuscationStats;
  error?: LuaDiagnostic;
  warnings: string[];
}

export interface HistoryEntry {
  id: string;
  timestamp: number;
  label: string;
  preset: PresetId;
  target: TargetRuntime;
  inputCode: string;
  outputCode: string;
  stats: ObfuscationStats;
  options: ObfuscatorOptions;
}

export const PRESET_CONFIGS: Record<Exclude<PresetId, 'custom'>, Omit<ObfuscatorOptions, 'target' | 'watermark' | 'seed'>> = {
  light: {
    identifierStyle: 'short',
    stripComments: true,
    renameLocals: true,
    encryptStrings: false,
    obfuscateNumbers: false,
    injectJunk: false,
    antiTamper: false,
    wrapLoader: false,
    vmProtect: false,
    minify: true,
  },
  standard: {
    identifierStyle: 'hex',
    stripComments: true,
    renameLocals: true,
    encryptStrings: true,
    obfuscateNumbers: false,
    injectJunk: false,
    antiTamper: false,
    wrapLoader: false,
    vmProtect: false,
    minify: true,
  },
  high: {
    identifierStyle: 'confusable',
    stripComments: true,
    renameLocals: true,
    encryptStrings: true,
    obfuscateNumbers: true,
    injectJunk: true,
    antiTamper: false,
    wrapLoader: false,
    vmProtect: false,
    minify: true,
  },
  max: {
    identifierStyle: 'confusable',
    stripComments: true,
    renameLocals: true,
    encryptStrings: true,
    obfuscateNumbers: true,
    injectJunk: true,
    antiTamper: true,
    wrapLoader: true,
    vmProtect: true,
    minify: true,
  },
};

export const PRESET_LABELS: Record<PresetId, string> = {
  light: 'Ringan',
  standard: 'Standar',
  high: 'Tinggi',
  max: 'Maks',
  custom: 'Kustom',
};

export const TARGET_LABELS: Record<TargetRuntime, string> = {
  universal: 'Universal (5.1 – 5.4)',
  luau: 'Luau / Roblox',
  lua51: 'Lua 5.1 / LuaJIT',
  lua53: 'Lua 5.3 / 5.4',
};

export const IDENTIFIER_STYLE_LABELS: Record<IdentifierStyle, string> = {
  confusable: 'Il1 Confusable',
  hex: 'Hex (_0x4f2a)',
  short: 'Pendek (_a3)',
};

export function createDefaultOptions(seed = 'luaveil-2026'): ObfuscatorOptions {
  return {
    target: 'universal',
    ...PRESET_CONFIGS.standard,
    watermark: 'Protected by LuaVeil',
    seed,
  };
}

export function detectPreset(options: ObfuscatorOptions): PresetId {
  const keys = Object.keys(PRESET_CONFIGS) as Array<Exclude<PresetId, 'custom'>>;
  for (const key of keys) {
    const cfg = PRESET_CONFIGS[key];
    if (
      options.identifierStyle === cfg.identifierStyle &&
      options.stripComments === cfg.stripComments &&
      options.renameLocals === cfg.renameLocals &&
      options.encryptStrings === cfg.encryptStrings &&
      options.obfuscateNumbers === cfg.obfuscateNumbers &&
      options.injectJunk === cfg.injectJunk &&
      options.antiTamper === cfg.antiTamper &&
      options.wrapLoader === cfg.wrapLoader &&
      options.vmProtect === cfg.vmProtect &&
      options.minify === cfg.minify
    ) {
      return key;
    }
  }
  return 'custom';
}
