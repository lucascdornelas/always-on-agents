import type { RuntimeControls } from '../controls/state.js';
import type { AppDatabase } from '../db/connection.js';
import type { HandlerService } from '../handler/handler.js';
import type { TelemetryBus } from '../telemetry/bus.js';
import { claimDueTimers, markTimerDueNow } from '../timers/repository.js';

export interface BackgroundJobScheduler {
  start(): void;
  stop(): void;
  tickOnce(): Promise<number>;
  fireTimerNow(timerId: string): Promise<boolean>;
}

export function createBackgroundJobScheduler(
  db: AppDatabase,
  handler: HandlerService,
  telemetry: TelemetryBus,
  controls: RuntimeControls
): BackgroundJobScheduler {
  let interval: NodeJS.Timeout | null = null;
  let running = false;

  async function tickOnce(): Promise<number> {
    if (running) return 0;
    running = true;
    try {
      const due = claimDueTimers(db);
      for (const timer of due) {
        telemetry.emitTrace(db, {
          correlationId: `tmr_${timer.id}`,
          botId: timer.botId,
          conversationId: timer.conversationId,
          fromNode: 'timers',
          toNode: 'background_job',
          action: 'timer.due',
          level: 'info',
          summary: `Background Job coletou timer vencido "${timer.label}".`,
          details: { timerId: timer.id, kind: timer.kind },
        });

        await controls.paceStep();
        await handler.handleTimerFired(timer);
      }
      if (due.length > 0) {
        telemetry.notifyStateChange();
      }
      return due.length;
    } finally {
      running = false;
    }
  }

  return {
    start() {
      if (interval) return;
      interval = setInterval(() => {
        void tickOnce();
      }, 900);
    },
    stop() {
      if (interval) {
        clearInterval(interval);
        interval = null;
      }
    },
    tickOnce,
    async fireTimerNow(timerId) {
      const marked = markTimerDueNow(db, timerId);
      if (!marked) return false;
      await tickOnce();
      return true;
    },
  };
}
