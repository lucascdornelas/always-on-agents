import type { RuntimeControls } from '../controls/state.js';
import type { AppDatabase } from '../db/connection.js';
import type { TelemetryBus } from '../telemetry/bus.js';
import type { AgentRunner } from '../agent/agent.js';
import { getBotById, getConversationById } from '../bots/repository.js';
import {
  claimNextEvent,
  markEventDone,
  markEventRetryOrDeadLetter,
} from '../eventbox/repository.js';
import { getRelevantMemories, getShortTermMessages } from '../memory/repository.js';

export interface WorkerLoop {
  start(): void;
  stop(): void;
  processNextOnce(): Promise<boolean>;
}

export function createWorkerLoop(
  db: AppDatabase,
  agent: AgentRunner,
  telemetry: TelemetryBus,
  controls: RuntimeControls
): WorkerLoop {
  const workerId = 'worker-main-1';
  let interval: NodeJS.Timeout | null = null;
  let busy = false;

  async function processNextOnce(): Promise<boolean> {
    if (busy || controls.getControls().workerPaused) return false;
    busy = true;
    try {
      const event = claimNextEvent(db, workerId);
      if (!event) return false;

      const started = Date.now();
      const bot = getBotById(db, event.botId);
      const conv = getConversationById(db, event.conversationId);

      if (!bot || !conv) {
        markEventDone(db, event.id);
        telemetry.notifyStateChange();
        return true;
      }

      telemetry.emitTrace(db, {
        correlationId: event.correlationId,
        botId: bot.id,
        conversationId: conv.id,
        fromNode: 'eventbox',
        toNode: 'worker',
        action: 'worker.event_claimed',
        level: 'info',
        summary: `Worker obteve lock de (${bot.name}, ${conv.title}) para ${event.eventType} (tentativa ${event.attempts}).`,
        details: { eventId: event.id, workerId, hopDepth: event.hopDepth },
      });

      await controls.paceStep();

      try {
        const shortTermMessages = getShortTermMessages(db, conv.id, 14);
        const longTermMemories = getRelevantMemories(db, bot.id, conv.id, 12);

        telemetry.emitTrace(db, {
          correlationId: event.correlationId,
          botId: bot.id,
          conversationId: conv.id,
          fromNode: 'worker',
          toNode: 'memory',
          action: 'memory.loaded',
          level: 'info',
          summary: `Memória carregada para ${bot.name}: ${shortTermMessages.length} msg(s) curto prazo, ${longTermMemories.length} fato(s) longo prazo.`,
          details: {
            shortTermCount: shortTermMessages.length,
            longTermCount: longTermMemories.length,
          },
        });

        await controls.paceStep();

        telemetry.emitTrace(db, {
          correlationId: event.correlationId,
          botId: bot.id,
          conversationId: conv.id,
          fromNode: 'worker',
          toNode: 'agent',
          action: 'agent.invoked',
          level: 'info',
          summary: `Worker invocando Agente (${bot.name}) em modo ${bot.engineMode === 'llm' ? `LLM (${bot.llmProvider})` : 'Simulador'}.`,
        });

        const result = await agent.run({
          bot,
          conversation: conv,
          event,
          shortTermMessages,
          longTermMemories,
        });

        markEventDone(db, event.id);

        telemetry.emitTrace(db, {
          correlationId: event.correlationId,
          botId: bot.id,
          conversationId: conv.id,
          fromNode: 'agent',
          toNode: 'worker',
          action: 'worker.event_completed',
          level: 'success',
          summary: `Worker concluiu evento (${result.toolCount} tool call(s) via ${result.usedMode}).`,
          latencyMs: Date.now() - started,
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        const updated = markEventRetryOrDeadLetter(db, event.id, errMsg);
        telemetry.emitTrace(db, {
          correlationId: event.correlationId,
          botId: bot.id,
          conversationId: conv.id,
          fromNode: 'worker',
          toNode: 'eventbox',
          action: updated?.status === 'dead_letter' ? 'eventbox.dead_letter' : 'eventbox.retry_scheduled',
          level: 'error',
          summary: `Falha no Worker (${errMsg}). Status atualizado: ${updated?.status ?? 'failed'}.`,
          latencyMs: Date.now() - started,
        });
      }

      telemetry.notifyStateChange();
      return true;
    } finally {
      busy = false;
    }
  }

  return {
    start() {
      if (interval) return;
      interval = setInterval(() => {
        void processNextOnce();
      }, 220);
    },
    stop() {
      if (interval) {
        clearInterval(interval);
        interval = null;
      }
    },
    processNextOnce,
  };
}
