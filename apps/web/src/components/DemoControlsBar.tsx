import { AlertTriangle, Gauge, PauseCircle, PlayCircle } from 'lucide-react';
import type { DemoControlsState } from '@always-on/shared';

interface DemoControlsBarProps {
  controls: DemoControlsState;
  onUpdate: (patch: Partial<DemoControlsState>) => Promise<void>;
}

export function DemoControlsBar({ controls, onUpdate }: DemoControlsBarProps) {
  return (
    <div className="bg-surface-card border border-ink-100 rounded-lg shadow-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <span className="font-display font-semibold text-xs text-ink-900 uppercase tracking-wide">
          Controles de Palestra
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void onUpdate({ workerPaused: !controls.workerPaused })}
          className={`inline-flex items-center gap-1.5 text-xs font-medium rounded-md px-3 py-1.5 border transition-colors cursor-pointer ${
            controls.workerPaused
              ? 'bg-warning-bg text-warning-text border-ink-200'
              : 'bg-surface-card hover:bg-surface-subtle text-ink-900 border-ink-200'
          }`}
        >
          {controls.workerPaused ? (
            <PlayCircle className="w-3.5 h-3.5" />
          ) : (
            <PauseCircle className="w-3.5 h-3.5 text-brand-500" />
          )}
          Worker: {controls.workerPaused ? 'Pausado' : 'Ativo'}
        </button>

        <button
          type="button"
          onClick={() => void onUpdate({ outboxPaused: !controls.outboxPaused })}
          className={`inline-flex items-center gap-1.5 text-xs font-medium rounded-md px-3 py-1.5 border transition-colors cursor-pointer ${
            controls.outboxPaused
              ? 'bg-warning-bg text-warning-text border-ink-200'
              : 'bg-surface-card hover:bg-surface-subtle text-ink-900 border-ink-200'
          }`}
        >
          {controls.outboxPaused ? (
            <PlayCircle className="w-3.5 h-3.5" />
          ) : (
            <PauseCircle className="w-3.5 h-3.5 text-brand-500" />
          )}
          Outbox: {controls.outboxPaused ? 'Pausado' : 'Ativo'}
        </button>

        <button
          type="button"
          onClick={() =>
            void onUpdate({ simulateOutboxFailure: !controls.simulateOutboxFailure })
          }
          className={`inline-flex items-center gap-1.5 text-xs font-medium rounded-md px-3 py-1.5 border transition-colors cursor-pointer ${
            controls.simulateOutboxFailure
              ? 'bg-danger-bg text-danger-text border-ink-200'
              : 'bg-surface-card hover:bg-surface-subtle text-ink-900 border-ink-200'
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          Falha no Outbox: {controls.simulateOutboxFailure ? 'Simulada' : 'Off'}
        </button>

        <button
          type="button"
          onClick={() =>
            void onUpdate({ slowMoMs: controls.slowMoMs > 0 ? 0 : 650 })
          }
          className={`inline-flex items-center gap-1.5 text-xs font-medium rounded-md px-3 py-1.5 border transition-colors cursor-pointer ${
            controls.slowMoMs > 0
              ? 'bg-brand-500 text-white border-brand-600'
              : 'bg-surface-card hover:bg-surface-subtle text-ink-900 border-ink-200'
          }`}
        >
          <Gauge className="w-3.5 h-3.5" />
          Câmera Lenta: {controls.slowMoMs > 0 ? `${controls.slowMoMs}ms` : 'Off'}
        </button>
      </div>
    </div>
  );
}
