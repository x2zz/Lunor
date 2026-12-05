import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  Lock,
  Maximize2,
  Minimize2,
  SlidersHorizontal,
  Trash2,
  Upload,
  WrapText,
} from 'lucide-react';
import { CodePane } from './components/CodePane';
import { ConfigSidebar } from './components/ConfigSidebar';
import { GuideView } from './components/GuideView';
import { Header, type AppView } from './components/Header';
import { HistoryView } from './components/HistoryView';
import { MetricsStrip } from './components/MetricsStrip';
import { obfuscateLua } from './engine/obfuscator';
import { generateRandomSeed } from './engine/prng';
import { LUA_SAMPLES } from './engine/samples';
import {
  createDefaultOptions,
  detectPreset,
  type HistoryEntry,
  type LuaDiagnostic,
  type ObfuscationStats,
  type ObfuscatorOptions,
} from './engine/types';
import { deriveScriptLabel } from './utils/format';
import { loadHistory, loadTheme, saveHistory, saveTheme } from './utils/storage';

type MobileTab = 'input' | 'output' | 'config';

export function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => loadTheme());
  const [activeView, setActiveView] = useState<AppView>('editor');
  const [mobileTab, setMobileTab] = useState<MobileTab>('input');

  const [inputCode, setInputCode] = useState<string>(LUA_SAMPLES[0].code);
  const [activeFileName, setActiveFileName] = useState<string>('inventori.lua');
  const [selectedSampleId, setSelectedSampleId] = useState<string>(LUA_SAMPLES[0].id);

  const [options, setOptions] = useState<ObfuscatorOptions>(() => createDefaultOptions('luaveil-2026'));

  // Run an initial obfuscation once so first paint shows a live working result
  const initialRunRef = useRef(false);
  const [outputCode, setOutputCode] = useState<string>('');
  const [stats, setStats] = useState<ObfuscationStats | null>(null);
  const [error, setError] = useState<LuaDiagnostic | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [isStale, setIsStale] = useState<boolean>(false);

  const [wrapOutput, setWrapOutput] = useState<boolean>(true);
  const [expandedPane, setExpandedPane] = useState<'none' | 'output'>('none');
  const [copied, setCopied] = useState<boolean>(false);

  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync `.dark` class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveTheme(theme);
  }, [theme]);

  // Persist history
  useEffect(() => {
    saveHistory(history);
  }, [history]);

  // Execute obfuscation
  const runObfuscate = useCallback(
    (sourceToUse = inputCode, optsToUse = options, recordHistory = true) => {
      const result = obfuscateLua(sourceToUse, optsToUse);
      if (!result.ok) {
        setError(result.error ?? { message: 'Terjadi kesalahan sintaks.', line: 1, column: 1 });
        setWarnings(result.warnings);
        return;
      }

      setError(null);
      setWarnings(result.warnings);
      setOutputCode(result.code);
      setStats(result.stats ?? null);
      setIsStale(false);

      if (activeView !== 'editor') {
        setActiveView('editor');
      }

      if (recordHistory && result.stats) {
        const entry: HistoryEntry = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: Date.now(),
          label: deriveScriptLabel(sourceToUse, activeFileName),
          preset: detectPreset(optsToUse),
          target: optsToUse.target,
          inputCode: sourceToUse,
          outputCode: result.code,
          stats: result.stats,
          options: { ...optsToUse },
        };
        setHistory((prev) => [entry, ...prev].slice(0, 25));
      }
    },
    [inputCode, options, activeView, activeFileName]
  );

  // Populate initial preview on mount without polluting history
  useEffect(() => {
    if (!initialRunRef.current) {
      initialRunRef.current = true;
      runObfuscate(LUA_SAMPLES[0].code, options, false);
    }
  }, [options, runObfuscate]);

  // Keyboard shortcut: Ctrl/Cmd + Enter to obfuscate
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        runObfuscate();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [runObfuscate]);

  const handleInputChange = (val: string) => {
    setInputCode(val);
    setSelectedSampleId('');
    setIsStale(true);
    if (error) setError(null);
  };

  const handleOptionsChange = (next: ObfuscatorOptions) => {
    setOptions(next);
    setIsStale(true);
  };

  const handleSelectSample = (sampleId: string) => {
    const found = LUA_SAMPLES.find((s) => s.id === sampleId);
    if (!found) return;
    setSelectedSampleId(found.id);
    setInputCode(found.code);
    setActiveFileName(`${found.id}.lua`);
    const nextOpts = { ...options, target: found.target };
    setOptions(nextOpts);
    setError(null);
    setIsStale(true);
  };

  const handleFileLoaded = (filename: string, content: string) => {
    setActiveFileName(filename);
    setSelectedSampleId('');
    setInputCode(content);
    setError(null);
    setIsStale(true);
  };

  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setInputCode(text);
        setSelectedSampleId('');
        setIsStale(true);
        setError(null);
      }
    } catch {
      // Clipboard read denied
    }
  };

  const handleClearInput = () => {
    setInputCode('');
    setOutputCode('');
    setStats(null);
    setError(null);
    setWarnings([]);
    setSelectedSampleId('');
    setIsStale(false);
  };

  const handleCopyOutput = async () => {
    if (!outputCode) return;
    try {
      await navigator.clipboard.writeText(outputCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard write unavailable
    }
  };

  const handleDownloadOutput = () => {
    if (!outputCode) return;
    const baseName = activeFileName.replace(/\.(lua|luau|txt)$/i, '') || 'script';
    const ext = options.target === 'luau' ? 'luau' : 'lua';
    const blob = new Blob([outputCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${baseName}.obf.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleRestoreHistory = (entry: HistoryEntry) => {
    setInputCode(entry.inputCode);
    setOutputCode(entry.outputCode);
    setOptions({ ...entry.options });
    setStats(entry.stats);
    setError(null);
    setWarnings([]);
    setIsStale(false);
    setSelectedSampleId('');
    setActiveView('editor');
    setMobileTab('output');
  };

  const handleObfuscateAction = () => {
    runObfuscate(inputCode, options, true);
    if (window.innerWidth < 1024) {
      setMobileTab('output');
    }
  };

  return (
    <div className="min-h-screen lg:h-screen flex flex-col neu-base dead-screen-boot">
      <Header
        activeView={activeView}
        onChangeView={setActiveView}
        onObfuscate={handleObfuscateAction}
        historyCount={history.length}
      />

      {/* Hidden file input for .lua/.luau upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".lua,.luau,.txt"
        className="hidden"
        aria-label="Unggah file skrip Lua"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') {
              handleFileLoaded(file.name, reader.result);
            }
          };
          reader.readAsText(file);
          e.target.value = '';
        }}
      />

      {activeView === 'editor' && (
        <div className="flex-1 flex flex-col lg:flex-row min-h-0">
          {/* Mobile segmented tab switcher (below sticky header, non-sticky to respect 15% mobile cap) */}
          <div className="lg:hidden px-3 py-2 neu-base">
            <div
              role="tablist"
              aria-label="Panel editor"
              className="neu-inset grid grid-cols-3 gap-1 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mobileTab === 'input'}
                onClick={() => setMobileTab('input')}
                className={`neu-btn py-2 text-xs font-medium cursor-pointer ${
                  mobileTab === 'input' ? 'is-active' : 'neu-text-dim'
                }`}
              >
                Input Lua
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileTab === 'output'}
                onClick={() => setMobileTab('output')}
                className={`neu-btn py-2 text-xs font-medium cursor-pointer ${
                  mobileTab === 'output' ? 'is-active' : 'neu-text-dim'
                }`}
              >
                Output
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileTab === 'config'}
                onClick={() => setMobileTab('config')}
                className={`neu-btn py-2 text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer ${
                  mobileTab === 'config' ? 'is-active' : 'neu-text-dim'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Opsi</span>
              </button>
            </div>
          </div>

          {/* Left Config Sidebar */}
          <div className={`${mobileTab === 'config' ? 'flex' : 'hidden'} lg:flex lg:min-h-0`}>
            <ConfigSidebar
              options={options}
              onChangeOptions={handleOptionsChange}
              onRandomizeSeed={() =>
                handleOptionsChange({ ...options, seed: generateRandomSeed() })
              }
              onResetDefaults={() => handleOptionsChange(createDefaultOptions('luaveil-2026'))}
              theme={theme}
              onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            />
          </div>

          {/* Right Main Workspace */}
          <main className="flex-1 flex flex-col min-w-0 min-h-0">
            {/* Inline Diagnostic Banners (icon + explicit text, never hue-only) */}
            {error && (
              <div
                role="alert"
                key={`${error.line}-${error.column}`}
                className="dead-screen neu-base px-4 py-2.5 shrink-0"
              >
                <div className="neu-banner-danger px-3 py-2 text-xs flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <span className="font-semibold">
                      Error sintaks (Baris {error.line}, Kolom {error.column}):
                    </span>{' '}
                    <span>{error.message}</span>
                  </div>
                </div>
              </div>
            )}

            {!error && warnings.length > 0 && (
              <div role="status" className="neu-base px-4 py-2 shrink-0">
                <div className="neu-banner-warn px-3 py-2 text-xs flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{warnings.join(' ')}</span>
                </div>
              </div>
            )}

            {/* Split Dual-Pane Code Editor */}
            <div className="flex-1 flex flex-col lg:flex-row min-h-0 gap-3 p-3 neu-base">
              {/* Input Pane */}
              {expandedPane !== 'output' && (
                <div
                  className={`${
                    mobileTab === 'input' ? 'flex' : 'hidden'
                  } lg:flex flex-1 min-w-0 min-h-0`}
                >
                  <CodePane
                    id="lua-input"
                    title="Input Lua"
                    value={inputCode}
                    onChange={handleInputChange}
                    placeholder="Tempel kode Lua / Luau di sini atau seret file .lua..."
                    onDropFile={handleFileLoaded}
                    errorLine={error?.line ?? null}
                    toolbar={
                      <>
                        <label htmlFor="sample-select" className="sr-only">
                          Muat contoh skrip Lua
                        </label>
                        <select
                          id="sample-select"
                          value={selectedSampleId}
                          onChange={(e) => handleSelectSample(e.target.value)}
                          className="neu-input h-7 px-2 text-xs max-w-[135px]"
                        >
                          <option value="" disabled>
                            Contoh skrip
                          </option>
                          {LUA_SAMPLES.map((sample) => (
                            <option key={sample.id} value={sample.id}>
                              {sample.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={handleUploadClick}
                          aria-label="Unggah file Lua"
                          title="Unggah file (.lua / .luau)"
                          className="neu-btn h-7 w-7 inline-flex items-center justify-center cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={handlePaste}
                          aria-label="Tempel dari clipboard"
                          title="Tempel dari clipboard"
                          className="neu-btn h-7 w-7 inline-flex items-center justify-center cursor-pointer"
                        >
                          <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={handleClearInput}
                          disabled={!inputCode}
                          aria-label="Kosongkan editor"
                          title="Kosongkan editor"
                          className="neu-btn h-7 w-7 inline-flex items-center justify-center disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </>
                    }
                  />
                </div>
              )}

              {/* Output Pane */}
              <div
                className={`${
                  mobileTab === 'output' ? 'flex' : 'hidden'
                } lg:flex flex-1 min-w-0 min-h-0`}
              >
                <CodePane
                  id="lua-output"
                  title={isStale && outputCode ? 'Output (perlu diperbarui)' : 'Output Terobfuskasi'}
                  value={outputCode}
                  readOnly
                  wrapLines={wrapOutput}
                  emptyState={
                    <div className="text-center max-w-xs">
                      <p className="text-sm font-medium">
                        Output masih kosong
                      </p>
                      <p className="text-xs neu-text-dim mt-1">
                        Tekan tombol Obfuscate atau Ctrl+Enter untuk menghasilkan skrip Lua terproteksi.
                      </p>
                      <button
                        type="button"
                        onClick={handleObfuscateAction}
                        className="neu-btn-accent mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Obfuscate sekarang</span>
                      </button>
                    </div>
                  }
                  toolbar={
                    <>
                      <button
                        type="button"
                        onClick={() => setWrapOutput((w) => !w)}
                        aria-pressed={wrapOutput}
                        aria-label="Aktifkan atau matikan word wrap"
                        title={wrapOutput ? 'Matikan word wrap' : 'Aktifkan word wrap'}
                        className={`neu-btn h-7 w-7 inline-flex items-center justify-center cursor-pointer ${
                          wrapOutput ? 'is-active' : 'neu-text-dim'
                        }`}
                      >
                        <WrapText className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyOutput}
                        disabled={!outputCode}
                        className="neu-btn h-7 px-2 inline-flex items-center gap-1.5 text-xs font-medium disabled:opacity-35 disabled:pointer-events-none whitespace-nowrap cursor-pointer"
                      >
                        {copied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                            <span>Tersalin</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Salin</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadOutput}
                        disabled={!outputCode}
                        className="neu-btn h-7 px-2 inline-flex items-center gap-1.5 text-xs font-medium disabled:opacity-35 disabled:pointer-events-none whitespace-nowrap cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span className="hidden sm:inline">Unduh</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPane((prev) => (prev === 'output' ? 'none' : 'output'))
                        }
                        aria-label={expandedPane === 'output' ? 'Kecilkan panel output' : 'Perbesar panel output'}
                        title={expandedPane === 'output' ? 'Tampilkan dua panel' : 'Perbesar output'}
                        className="neu-btn hidden lg:inline-flex h-7 w-7 items-center justify-center cursor-pointer"
                      >
                        {expandedPane === 'output' ? (
                          <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </>
                  }
                />
              </div>
            </div>

            {/* Transformation Metrics Strip */}
            <MetricsStrip stats={stats} />
          </main>
        </div>
      )}

      {activeView === 'history' && (
        <HistoryView
          entries={history}
          onRestore={handleRestoreHistory}
          onDelete={(id) => setHistory((prev) => prev.filter((item) => item.id !== id))}
          onClearAll={() => setHistory([])}
          onGoToEditor={() => setActiveView('editor')}
        />
      )}

      {activeView === 'guide' && (
        <GuideView onGoToEditor={() => setActiveView('editor')} />
      )}
    </div>
  );
}

export default App;
