import { Lock } from 'lucide-react';

export type AppView = 'editor' | 'history' | 'guide';

interface HeaderProps {
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  onObfuscate: () => void;
  historyCount: number;
}

export function Header({ activeView, onChangeView, onObfuscate, historyCount }: HeaderProps) {
  const navItems: Array<{ id: AppView; label: string }> = [
    { id: 'editor', label: 'Editor' },
    { id: 'history', label: historyCount > 0 ? `Riwayat (${historyCount})` : 'Riwayat' },
    { id: 'guide', label: 'Panduan' },
  ];

  return (
    <header className="sticky top-0 z-30 h-16 neu-base px-2 sm:px-4 lg:px-6 flex items-center">
      <div className="h-full w-full flex items-center justify-between gap-3 sm:gap-8">
        <button
          type="button"
          onClick={() => onChangeView('editor')}
          className="neu-btn h-10 px-4 font-display text-base sm:text-lg font-bold tracking-tight whitespace-nowrap shrink-0 cursor-pointer"
        >
          LuaVeil
        </button>

        <nav
          aria-label="Navigasi utama"
          className="neu-inset flex items-center gap-1 p-1 h-11"
        >
          {navItems.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeView(item.id)}
                aria-current={isActive ? 'page' : undefined}
                aria-pressed={isActive}
                className={`neu-btn h-9 px-2.5 sm:px-4 inline-flex items-center text-[13px] sm:text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive ? 'is-active' : 'neu-text-dim'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onObfuscate}
            title="Jalankan obfuscate (Ctrl+Enter)"
            className="neu-btn-accent inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 sm:py-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Obfuscate</span>
          </button>
        </div>
      </div>
    </header>
  );
}
