import { Moon, RefreshCw, RotateCcw, Sun } from 'lucide-react';
import {
  detectPreset,
  IDENTIFIER_STYLE_LABELS,
  PRESET_CONFIGS,
  PRESET_LABELS,
  TARGET_LABELS,
  type IdentifierStyle,
  type ObfuscatorOptions,
  type PresetId,
  type TargetRuntime,
} from '../engine/types';

interface ConfigSidebarProps {
  options: ObfuscatorOptions;
  onChangeOptions: (next: ObfuscatorOptions) => void;
  onRandomizeSeed: () => void;
  onResetDefaults: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}

interface PassToggleDef {
  key: keyof Pick<
    ObfuscatorOptions,
    | 'stripComments'
    | 'renameLocals'
    | 'encryptStrings'
    | 'obfuscateNumbers'
    | 'injectJunk'
    | 'antiTamper'
    | 'wrapLoader'
    | 'vmProtect'
    | 'minify'
  >;
  label: string;
  hint: string;
}

const PASS_TOGGLES: PassToggleDef[] = [
  { key: 'stripComments', label: 'Hapus Komentar', hint: 'Buang -- dan --[[...]]' },
  { key: 'renameLocals', label: 'Rename Variabel Lokal', hint: 'Acak lokal, parameter, & loop' },
  { key: 'encryptStrings', label: 'Enkripsi String', hint: 'Pool konstanta rolling-XOR' },
  { key: 'obfuscateNumbers', label: 'Obfuskasi Angka', hint: 'Ubah integer jadi aritmetika' },
  { key: 'injectJunk', label: 'Sisipkan Junk Code', hint: 'Blok predikat mati yang aman' },
  { key: 'antiTamper', label: 'Anti-Tamper Guard', hint: 'Cek debug.gethook via pcall' },
  { key: 'wrapLoader', label: 'Payload Loader', hint: 'Bungkus chunk byte terenkripsi' },
  { key: 'vmProtect', label: 'VM Dispatch (butuh Loader)', hint: 'Rekonstruksi via opcode acak + decoy' },
  { key: 'minify', label: 'Minify Whitespace', hint: 'Padatkan spasi & baris baru' },
];

const PRESET_ORDER: Array<Exclude<PresetId, 'custom'>> = ['light', 'standard', 'high', 'max'];

export function ConfigSidebar({
  options,
  onChangeOptions,
  onRandomizeSeed,
  onResetDefaults,
  theme,
  onToggleTheme,
}: ConfigSidebarProps) {
  const activePreset = detectPreset(options);

  const applyPreset = (preset: Exclude<PresetId, 'custom'>) => {
    onChangeOptions({
      ...options,
      ...PRESET_CONFIGS[preset],
    });
  };

  const togglePass = (key: PassToggleDef['key']) => {
    const nextValue = !options[key];
    if (key === 'vmProtect' && nextValue) {
      // VM dispatch only has an effect on top of the payload loader.
      onChangeOptions({ ...options, vmProtect: true, wrapLoader: true });
      return;
    }
    if (key === 'wrapLoader' && !nextValue) {
      // Turning the loader off makes VM dispatch meaningless too.
      onChangeOptions({ ...options, wrapLoader: false, vmProtect: false });
      return;
    }
    onChangeOptions({
      ...options,
      [key]: nextValue,
    });
  };

  return (
    <aside
      aria-label="Pengaturan obfuscator"
      className="neu-panel w-full lg:w-[278px] shrink-0 flex flex-col overflow-hidden"
    >
      <div className="p-3.5 space-y-3.5 flex-1 overflow-y-auto code-scroll">
        {/* Preset selector */}
        <section>
          <div className="flex items-center justify-between mb-1.5">
            <h2 className="text-xs font-semibold">
              Preset Perlindungan
            </h2>
            {activePreset === 'custom' && (
              <span className="text-xs neu-text-dim">Kustom</span>
            )}
          </div>
          <div
            role="group"
            aria-label="Pilih preset obfuscation"
            className="neu-inset grid grid-cols-4 gap-1 p-1"
          >
            {PRESET_ORDER.map((preset) => {
              const selected = activePreset === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  aria-pressed={selected}
                  className={`neu-btn py-1.5 px-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                    selected ? 'is-active' : 'neu-text-dim'
                  }`}
                >
                  {PRESET_LABELS[preset]}
                </button>
              );
            })}
          </div>
        </section>

        {/* Runtime target & identifier style */}
        <section className="space-y-2.5 pt-3">
          <div>
            <label
              htmlFor="target-runtime"
              className="block text-xs font-semibold mb-1"
            >
              Target Runtime
            </label>
            <select
              id="target-runtime"
              value={options.target}
              onChange={(e) =>
                onChangeOptions({ ...options, target: e.target.value as TargetRuntime })
              }
              className="neu-input w-full h-8 px-2.5 text-xs"
            >
              {(Object.keys(TARGET_LABELS) as TargetRuntime[]).map((rt) => (
                <option key={rt} value={rt}>
                  {TARGET_LABELS[rt]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="identifier-style"
              className="block text-xs font-semibold mb-1"
            >
              Gaya Nama Variabel
            </label>
            <select
              id="identifier-style"
              value={options.identifierStyle}
              onChange={(e) =>
                onChangeOptions({
                  ...options,
                  identifierStyle: e.target.value as IdentifierStyle,
                })
              }
              className="neu-input w-full h-8 px-2.5 text-xs"
            >
              {(Object.keys(IDENTIFIER_STYLE_LABELS) as IdentifierStyle[]).map((style) => (
                <option key={style} value={style}>
                  {IDENTIFIER_STYLE_LABELS[style]}
                </option>
              ))}
            </select>
          </div>
        </section>

        {/* Transformation passes */}
        <section className="pt-3">
          <h2 className="text-xs font-semibold mb-1.5">
            Lapisan Transformasi
          </h2>
          <div className="space-y-0.5">
            {PASS_TOGGLES.map((pass) => {
              const checked = options[pass.key];
              const inputId = `pass-${pass.key}`;
              return (
                <label
                  key={pass.key}
                  htmlFor={inputId}
                  className="flex items-start justify-between gap-3 py-1.5 px-2 -mx-2 rounded-xl hover:bg-black/[0.03] dark:hover:bg-white/[0.03] cursor-pointer transition-colors"
                >
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium leading-tight">
                      {pass.label}
                    </span>
                    <span className="block text-[11px] neu-text-dim leading-tight mt-0.5">
                      {pass.hint}
                    </span>
                  </span>
                  <input
                    id={inputId}
                    type="checkbox"
                    checked={checked}
                    onChange={() => togglePass(pass.key)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[var(--neu-accent)] cursor-pointer"
                  />
                </label>
              );
            })}
          </div>
        </section>

        {/* Watermark & Seed */}
        <section className="space-y-2.5 pt-3">
          <div>
            <label
              htmlFor="watermark-input"
              className="block text-xs font-semibold mb-1"
            >
              Watermark Komentar
            </label>
            <input
              id="watermark-input"
              type="text"
              value={options.watermark}
              onChange={(e) => onChangeOptions({ ...options, watermark: e.target.value })}
              placeholder="Kosongkan jika tanpa header"
              className="neu-input w-full h-8 px-2.5 text-xs font-mono"
            />
          </div>

          <div>
            <label
              htmlFor="seed-input"
              className="block text-xs font-semibold mb-1"
            >
              Seed Acak
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="seed-input"
                type="text"
                value={options.seed}
                onChange={(e) => onChangeOptions({ ...options, seed: e.target.value })}
                placeholder="luaveil-2026"
                className="neu-input min-w-0 flex-1 h-8 px-2.5 text-xs font-mono"
              />
              <button
                type="button"
                onClick={onRandomizeSeed}
                aria-label="Buat seed acak baru"
                title="Buat seed acak baru"
                className="neu-btn h-8 w-8 shrink-0 inline-flex items-center justify-center cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Footer utility row inside sidebar */}
      <div className="p-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onResetDefaults}
          className="neu-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Reset</span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Beralih ke mode terang' : 'Beralih ke mode gelap'}
          className="neu-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Terang</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Gelap</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
}
