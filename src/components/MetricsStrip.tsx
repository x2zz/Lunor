import type { ObfuscationStats } from '../engine/types';
import { formatBytes } from '../utils/format';

interface MetricsStripProps {
  stats: ObfuscationStats | null;
}

export function MetricsStrip({ stats }: MetricsStripProps) {
  const items = [
    { label: 'Ukuran Awal', value: stats ? formatBytes(stats.inputBytes) : '—' },
    { label: 'Ukuran Akhir', value: stats ? formatBytes(stats.outputBytes) : '—' },
    { label: 'Rasio', value: stats ? `${stats.sizeRatio.toFixed(2)}x` : '—' },
    { label: 'String Terenkripsi', value: stats ? String(stats.stringsEncrypted) : '—' },
    { label: 'Lokal Di-rename', value: stats ? String(stats.localsRenamed) : '—' },
    { label: 'Angka / Junk', value: stats ? `${stats.numbersObfuscated} / ${stats.junkBlocksInjected}` : '—' },
    { label: 'Waktu Proses', value: stats ? `${stats.durationMs} ms` : '—' },
  ];

  return (
    <section
      aria-label="Ringkasan transformasi"
      className="neu-base px-4 lg:px-5 py-3 shrink-0"
    >
      <div className="neu-panel-sm px-4 py-3 grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-x-6 gap-y-3">
        {items.map((item) => (
          <div key={item.label} className="min-w-0">
            <div className="text-[11px] neu-text-dim truncate">
              {item.label}
            </div>
            <div className="text-sm font-mono font-medium tabular-nums mt-0.5">
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {stats && stats.activePasses.length > 0 && (
        <div className="mt-2.5 pt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs neu-text-dim">
          <span className="font-medium">Lapisan aktif:</span>
          {stats.activePasses.map((pass, idx) => (
            <span key={pass} className="inline-flex items-center gap-2">
              {idx > 0 && <span aria-hidden="true">·</span>}
              <span className="neu-inset-sm px-2 py-0.5">{pass}</span>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
