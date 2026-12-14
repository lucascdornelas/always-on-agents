import type { ExternalEventType, Message, TimerItem } from '@always-on/shared';
import type { AppDatabase } from '../db/connection.js';
import type { RuntimeControls } from '../controls/state.js';
import type { TelemetryBus } from '../telemetry/bus.js';
import {
  getBotById,
  getConversationById,
  insertMessage,
  listBots,
} from '../bots/repository.js';
import { enqueueEvent } from '../eventbox/repository.js';
import { newId } from '../utils/id.js';

export interface HandlerService {
  handleUserMessage(input: {
    conversationId: string;
    content: string;
    idempotencyKey?: string;
  }): Promise<{ message: Message; correlationId: string; enqueuedCount: number; duplicate: boolean }>;
  handleTimerFired(timer: TimerItem): Promise<void>;
  handleExternalEvent(input: {
    conversationId: string;
    botId?: string;
    type: ExternalEventType;
    summaryText?: string;
  }): Promise<{ correlationId: string; enqueuedCount: number }>;
  handleBotMessageFanout(input: {
    conversationId: string;
    fromBotId: string;
    messageId: string;
    content: string;
    hopDepth: number;
    correlationId: string;
  }): Promise<void>;
}

const EXTERNAL_EVENT_TEMPLATES: Record<
  ExternalEventType,
  { title: string; message: string; payload: Record<string, unknown> }
> = {
  social_mention: {
    title: 'Menção Social Recebida',
    message:
      'Webhook externo: @dev_lucas perguntou no X "Como vocês evitam loop infinito em bots Always On?"',
    payload: {
      source: 'x_webhook',
      author: '@dev_lucas',
      text: 'Como vocês evitam loop infinito em bots Always On?',
    },
  },
  deploy_alert: {
    title: 'Alerta de Deploy',
    message:
      'Webhook externo: Deploy v2.4.0 concluído em produção com latência p95 de 142ms. Nenhum incidente crítico.',
    payload: {
      source: 'ci_cd_webhook',
      release: 'v2.4.0',
      p95Ms: 142,
      status: 'healthy',
    },
  },
  user_inactive: {
    title: 'Sinal de Inatividade do Usuário',
    message:
      'Webhook externo: Usuário ficou inativo há 15 minutos com 1 tarefa de palestra pendente.',
    payload: {
      source: 'presence_tracker',
      inactiveMinutes: 15,
      pendingTask: 'Revisar slides da arquitetura Always On',
    },
  },
};

export function createHandlerService(
  db: AppDatabase,
  telemetry: TelemetryBus,
  controls: RuntimeControls
): HandlerService {
  return {
    async handleUserMessage(input) {
      const conv = getConversationById(db, input.conversationId);
      if (!conv) {
        throw new Error(`Conversa não encontrada: ${input.conversationId}`);
      }

      const correlationId = newId('corr');
      const baseKey = input.idempotencyKey?.trim() || `user_msg:${newId('idem')}`;

      const msg = insertMessage(db, {
        conversationId: conv.id,
        senderType: 'user',
        senderBotId: null,
        senderName: 'Você',
        content: input.content.trim(),
        metadata: { kind: 'chat', correlationId },
      });

      telemetry.emitTrace(db, {
        correlationId,
        conversationId: conv.id,
        fromNode: 'user',
        toNode: 'handler',
        action: 'user.message.received',
        level: 'info',
        summary: `Handler recebeu mensagem na conversa "${conv.title}".`,
        details: { messageId: msg.id, participants: conv.participantBotIds.length },
      });

      await controls.paceStep();

      let enqueuedCount = 0;
      let anyDuplicate = false;

      for (const botId of conv.participantBotIds) {
        const bot = getBotById(db, botId);
        const idemKey = `${baseKey}:${botId}`;
        const { duplicate, event } = enqueueEvent(db, {
          idempotencyKey: idemKey,
          correlationId,
          conversationId: conv.id,
          botId,
          eventType: 'user.message',
          payload: {
            messageId: msg.id,
            senderName: 'Você',
            content: msg.content,
            conversationType: conv.type,
          },
          hopDepth: 0,
        });

        if (duplicate) {
          anyDuplicate = true;
          telemetry.emitTrace(db, {
            correlationId,
            botId,
            conversationId: conv.id,
            fromNode: 'handler',
            toNode: 'eventbox',
            action: 'eventbox.deduplicated',
            level: 'warning',
            summary: `Idempotência: evento duplicado descartado para ${bot?.name ?? botId}.`,
            details: { idempotencyKey: idemKey, existingEventId: event.id },
          });
        } else {
          enqueuedCount += 1;
          telemetry.emitTrace(db, {
            correlationId,
            botId,
            conversationId: conv.id,
            fromNode: 'handler',
            toNode: 'eventbox',
            action: 'eventbox.enqueued',
            level: 'info',
            summary: `Handler enfileirou evento no Eventbox para ${bot?.name ?? botId}.`,
            details: { eventId: event.id, idempotencyKey: idemKey },
          });
        }
      }

      return {
        message: msg,
        correlationId,
        enqueuedCount,
        duplicate: anyDuplicate && enqueuedCount === 0,
      };
    },

    async handleTimerFired(timer) {
      const correlationId = newId('corr');
      const bot = getBotById(db, timer.botId);
      const idemKey = `timer:${timer.id}:${timer.firedAt ?? new Date().toISOString()}`;

      telemetry.emitTrace(db, {
        correlationId,
        botId: timer.botId,
        conversationId: timer.conversationId,
        fromNode: 'background_job',
        toNode: 'handler',
        action: 'timer.fired',
        level: 'info',
        summary: `Background Job notificou Handler: timer "${timer.label}" venceu.`,
        details: { timerId: timer.id, kind: timer.kind },
      });

      await controls.paceStep();

      const { event } = enqueueEvent(db, {
        idempotencyKey: idemKey,
        correlationId,
        conversationId: timer.conversationId,
        botId: timer.botId,
        eventType: 'timer.fired',
        payload: {
          timerId: timer.id,
          timerKind: timer.kind,
          label: timer.label,
          timerPayload: timer.payload,
        },
        hopDepth: 0,
      });

      telemetry.emitTrace(db, {
        correlationId,
        botId: timer.botId,
        conversationId: timer.conversationId,
        fromNode: 'handler',
        toNode: 'eventbox',
        action: 'eventbox.enqueued',
        level: 'info',
        summary: `Handler enfileirou timer.fired no Eventbox para ${bot?.name ?? timer.botId}.`,
        details: { eventId: event.id, timerKind: timer.kind },
      });
    },

    async handleExternalEvent(input) {
      const conv = getConversationById(db, input.conversationId);
      if (!conv) {
        throw new Error(`Conversa não encontrada: ${input.conversationId}`);
      }

      const correlationId = newId('corr');
      const template = EXTERNAL_EVENT_TEMPLATES[input.type];
      const text = input.summaryText?.trim() || template.message;

      insertMessage(db, {
        conversationId: conv.id,
        senderType: 'system',
        senderBotId: null,
        senderName: 'Evento Externo',
        content: text,
        metadata: {
          kind: 'external_event',
          externalType: input.type,
          correlationId,
        },
      });

      telemetry.emitTrace(db, {
        correlationId,
        conversationId: conv.id,
        fromNode: 'external',
        toNode: 'handler',
        action: `external.${input.type}`,
        level: 'info',
        summary: `Handler recebeu webhook externo (${template.title}).`,
        details: template.payload,
      });

      await controls.paceStep();

      const targets = input.botId
        ? conv.participantBotIds.filter((id) => id === input.botId)
        : conv.participantBotIds;

      let enqueuedCount = 0;
      for (const botId of targets) {
        const bot = getBotById(db, botId);
        const { event } = enqueueEvent(db, {
          idempotencyKey: `ext:${input.type}:${correlationId}:${botId}`,
          correlationId,
          conversationId: conv.id,
          botId,
          eventType: 'external.webhook',
          payload: {
            externalType: input.type,
            title: template.title,
            text,
            data: template.payload,
          },
          hopDepth: 0,
        });
        enqueuedCount += 1;

        telemetry.emitTrace(db, {
          correlationId,
          botId,
          conversationId: conv.id,
          fromNode: 'handler',
          toNode: 'eventbox',
          action: 'eventbox.enqueued',
          level: 'info',
          summary: `Handler enfileirou evento externo para ${bot?.name ?? botId}.`,
          details: { eventId: event.id, externalType: input.type },
        });
      }

      return { correlationId, enqueuedCount };
    },

    async handleBotMessageFanout(input) {
      const conv = getConversationById(db, input.conversationId);
      if (!conv || conv.type !== 'shared_room') return;

      const allBots = new Map(listBots(db).map((b) => [b.id, b]));
      const senderBot = allBots.get(input.fromBotId);
      const nextHop = input.hopDepth + 1;

      for (const targetBotId of conv.participantBotIds) {
        if (targetBotId === input.fromBotId) continue;
        const targetBot = allBots.get(targetBotId);
        if (!targetBot) continue;

        if (nextHop > targetBot.maxBotHops) {
          telemetry.emitTrace(db, {
            correlationId: input.correlationId,
            botId: targetBotId,
            conversationId: conv.id,
            fromNode: 'handler',
            toNode: 'eventbox',
            action: 'handler.loop_prevented',
            level: 'warning',
            summary: `Proteção anti-loop: hop ${nextHop} excedeu max_bot_hops (${targetBot.maxBotHops}) de ${targetBot.name}.`,
            details: { fromBotId: input.fromBotId, hopDepth: nextHop },
          });
          continue;
        }

        const { event } = enqueueEvent(db, {
          idempotencyKey: `bot_msg:${input.messageId}:${targetBotId}`,
          correlationId: input.correlationId,
          conversationId: conv.id,
          botId: targetBotId,
          eventType: 'bot.message',
          payload: {
            messageId: input.messageId,
            fromBotId: input.fromBotId,
            fromBotName: senderBot?.name ?? input.fromBotId,
            content: input.content,
            conversationType: conv.type,
          },
          hopDepth: nextHop,
        });

        telemetry.emitTrace(db, {
          correlationId: input.correlationId,
          botId: targetBotId,
          conversationId: conv.id,
          fromNode: 'handler',
          toNode: 'eventbox',
          action: 'eventbox.bot_fanout',
          level: 'info',
          summary: `Handler notificou ${targetBot.name} sobre mensagem de ${senderBot?.name ?? 'bot'} (hop ${nextHop}).`,
          details: { eventId: event.id, hopDepth: nextHop },
        });
      }
    },
  };
}
