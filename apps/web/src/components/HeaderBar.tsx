import { Columns2, EyeOff, Maximize2 } from 'lucide-react';

export type DevLayoutMode = 'split' | 'full';

interface HeaderBarProps {
  botCount: number;
  devMode: boolean;
  devLayout: DevLayoutMode;
  onLogoClick: () => void;
  onChangeDevLayout: (layout: DevLayoutMode) => void;
  onCloseDev: () => void;
}

export function HeaderBar({
  botCount,
  devMode,
  devLayout,
  onLogoClick,
  onChangeDevLayout,
  onCloseDev,
}: HeaderBarProps) {
  return (
    <header className="bg-surface-card border-b border-ink-100 px-4 lg:px-6 h-16 flex items-center justify-between shrink-0">
      <div className="flex items-center gap-3.5 min-w-0">
        <button
          type="button"
          onClick={onLogoClick}
          className="cursor-default focus:outline-none shrink-0 flex items-center"
          aria-label="Onfly"
        >
          <img
            src="/logo-onfly-azul.svg"
            alt="Onfly"
            className="h-7 w-auto select-none pointer-events-none"
          />
        </button>

        <span className="h-5 w-px bg-ink-200 shrink-0" aria-hidden="true" />

        <div className="min-w-0">
          <h1 className="font-display font-semibold text-base text-ink-900 leading-tight tracking-tight truncate">
            Always On
          </h1>
          <p className="text-xs text-ink-500 truncate">Assistentes Inteligentes</p>
        </div>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        {!devMode ? (
          <span className="bg-surface-subtle text-ink-700 border border-ink-100 rounded-md px-3 py-1 text-xs font-medium">
            {botCount} {botCount === 1 ? 'assistente ativo' : 'assistentes ativos'}
          </span>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5 bg-ink-900 text-white text-xs font-medium px-2.5 py-1 rounded-sm">
              <span className="w-2 h-2 rounded-full bg-accent-lime" />
              Modo Dev
            </span>

            <div className="inline-flex rounded-md border border-ink-200 bg-surface-canvas p-0.5">
              <button
                type="button"
                onClick={() => onChangeDevLayout('split')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                  devLayout === 'split'
                    ? 'bg-brand-500 text-white'
                    : 'text-ink-700 hover:text-ink-900'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Split-Screen</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeDevLayout('full')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                  devLayout === 'full'
                    ? 'bg-brand-500 text-white'
                    : 'text-ink-700 hover:text-ink-900'
                }`}
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Arquitetura Full</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onCloseDev}
              className="inline-flex items-center gap-1.5 bg-surface-card hover:bg-surface-subtle text-ink-900 border border-ink-200 font-medium text-xs rounded-md px-3 py-1.5 transition-colors cursor-pointer"
            >
              <EyeOff className="w-3.5 h-3.5 text-ink-700" />
              <span className="hidden sm:inline">Ocultar Dev</span>
            </button>
          </>
        )}
      </div>
    </header>
  );
}
