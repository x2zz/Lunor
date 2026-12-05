import { useMemo, useState } from 'react';
import { ArrowUpRight, Check, Copy, Search, Trash2 } from 'lucide-react';
import { PRESET_LABELS, TARGET_LABELS, type HistoryEntry } from '../engine/types';
import { formatBytes, formatTimestamp } from '../utils/format';

interface HistoryViewProps {
  entries: HistoryEntry[];
  onRestore: (entry: HistoryEntry) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
  onGoToEditor: () => void;
}

export function HistoryView({
  entries,
  onRestore,
  onDelete,
  onClearAll,
  onGoToEditor,
}: HistoryViewProps) {
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((entry) => {
      return (
        entry.label.toLowerCase().includes(q) ||
        PRESET_LABELS[entry.preset].toLowerCase().includes(q) ||
        TARGET_LABELS[entry.target].toLowerCase().includes(q)
      );
    });
  }, [entries, query]);

  const handleCopy = async (entry: HistoryEntry) => {
    try {
      await navigator.clipboard.writeText(entry.outputCode);
      setCopiedId(entry.id);
      setTimeout(() => setCopiedId((prev) => (prev === entry.id ? null : prev)), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <main className="flex-1 overflow-y-auto px-4 lg:px-8 py-8 neu-base dead-screen-boot">
      <div className="max-w-5xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">
              Riwayat Obfuskasi
            </h1>
            <p className="text-sm neu-text-dim mt-1">
              Tersimpan lokal di browser Anda hingga 25 proses terakhir.
            </p>
          </div>

          {entries.length > 0 && (
            <div className="flex items-center gap-2 shrink-0">
              {confirmClear ? (
                <>
                  <span className="text-xs" style={{ color: "var(--neu-danger)" }}>
                    Hapus semua riwayat?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearAll();
                      setConfirmClear(false);
                    }}
                    className="neu-btn px-3 py-1.5 text-xs font-semibold cursor-pointer" style={{ color: "var(--neu-danger)" }}
                  >
                    Ya, hapus
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="neu-btn px-3 py-1.5 text-xs font-medium cursor-pointer"
                  >
                    Batal
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="neu-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Bersihkan semua</span>
                </button>
              )}
            </div>
          )}
        </div>

        {entries.length === 0 ? (
          <div className="py-20 text-center">
            <h2 className="text-base font-semibold">
              Belum ada riwayat tersimpan
            </h2>
            <p className="text-sm neu-text-dim mt-1 max-w-md mx-auto">
              Setiap kali Anda menekan Obfuscate di editor, hasil beserta konfigurasinya akan muncul di sini agar mudah dipulihkan.
            </p>
            <button
              type="button"
              onClick={onGoToEditor}
              className="neu-btn-accent mt-5 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold cursor-pointer"
            >
              <span>Buka Editor</span>
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            {/* Search filter */}
            <div className="relative max-w-sm">
              <Search
                className="w-4 h-4 neu-text-dim absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <label htmlFor="history-search" className="sr-only">
                Cari riwayat obfuskasi
              </label>
              <input
                id="history-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari nama skrip, preset, atau target..."
                className="neu-input w-full h-9 pl-9 pr-3 text-sm"
              />
            </div>

            {filtered.length === 0 ? (
              <div className="neu-inset py-12 text-center text-sm neu-text-dim">
                Tidak ada riwayat yang cocok dengan &ldquo;{query}&rdquo;.
              </div>
            ) : (
              <div className="neu-panel overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="neu-divider text-xs font-medium neu-text-dim">
                      <th className="py-2.5 px-4">Skrip</th>
                      <th className="py-2.5 px-3">Preset · Target</th>
                      <th className="py-2.5 px-3 text-right">Ukuran</th>
                      <th className="py-2.5 px-3 text-right">Rasio</th>
                      <th className="py-2.5 px-3 text-right">Waktu</th>
                      <th className="py-2.5 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="text-sm">
                    {filtered.map((entry) => (
                      <tr
                        key={entry.id}
                        className="hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors"
                      >
                        <td className="py-2.5 px-4 max-w-[260px]">
                          <div className="font-medium truncate">
                            {entry.label}
                          </div>
                          <div className="text-xs font-mono tabular-nums neu-text-dim">
                            {entry.stats.stringsEncrypted} string · {entry.stats.localsRenamed} lokal
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-xs whitespace-nowrap">
                          <span>{PRESET_LABELS[entry.preset]}</span>
                          <span aria-hidden="true" className="mx-1.5 neu-text-dim">·</span>
                          <span className="neu-text-dim">
                            {TARGET_LABELS[entry.target]}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          {formatBytes(entry.stats.inputBytes)} → {formatBytes(entry.stats.outputBytes)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums neu-text-dim whitespace-nowrap">
                          {entry.stats.sizeRatio.toFixed(2)}x
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums neu-text-dim whitespace-nowrap">
                          {formatTimestamp(entry.timestamp)}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onRestore(entry)}
                              aria-label={`Muat ulang '${entry.label}' ke editor`}
                              title="Muat ulang ke editor"
                              className="neu-btn inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium cursor-pointer" style={{ color: "var(--neu-accent)" }}
                            >
                              <span>Muat</span>
                              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopy(entry)}
                              aria-label={`Salin output '${entry.label}'`}
                              title="Salin output"
                              className="neu-btn p-1.5 neu-text-dim cursor-pointer"
                            >
                              {copiedId === entry.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onDelete(entry.id)}
                              aria-label={`Hapus '${entry.label}'`}
                              title="Hapus"
                              className="neu-btn p-1.5 neu-text-dim cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
