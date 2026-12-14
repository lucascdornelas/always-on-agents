import type { OutboxItem } from '@always-on/shared';
import type { RuntimeControls } from '../controls/state.js';
import type { AppDatabase } from '../db/connection.js';
import type { HandlerService } from '../handler/handler.js';
import type { TelemetryBus } from '../telemetry/bus.js';
import { getBotById, insertMessage } from '../bots/repository.js';
import {
  claimNextOutboxItem,
  markOutboxDelivered,
  markOutboxFailed,
} from './repository.js';
import { resolveCredentialForDispatch } from '../permissions/service.js';

export interface OutboxDispatcher {
  start(): void;
  stop(): void;
  processOnce(): Promise<OutboxItem | null>;
}

export function createOutboxDispatcher(
  db: AppDatabase,
  handler: HandlerService,
  telemetry: TelemetryBus,
  controls: RuntimeControls
): OutboxDispatcher {
  let interval: NodeJS.Timeout | null = null;
  let busy = false;

  async function deliverItem(item: OutboxItem): Promise<OutboxItem> {
    const bot = getBotById(db, item.botId);
    const botName = bot?.name ?? item.botId;

    await controls.paceStep();

    if (controls.getControls().simulateOutboxFailure) {
      const errMsg = '503 Simulated Downstream Gateway Failure (Agente NÃO foi re-executado)';
      const failed = markOutboxFailed(db, item.id, errMsg)!;
      telemetry.emitTrace(db, {
        correlationId: item.correlationId,
        botId: item.botId,
        conversationId: item.conversationId,
        fromNode: 'outbox',
        toNode: 'chat',
        action: 'outbox.delivery_failed',
        level: 'error',
        summary: `Falha simulada no Outbox ao entregar ${item.toolName} de ${botName}.`,
        details: { outboxId: item.id, error: errMsg, attempts: item.attempts },
      });
      return failed;
    }

    if (item.toolName === 'send_message') {
      const content = String(item.payload.text ?? item.payload.content ?? '').trim();
      const msg = insertMessage(db, {
        conversationId: item.conversationId,
        senderType: 'bot',
        senderBotId: item.botId,
        senderName: botName,
        content,
        metadata: {
          kind: 'chat',
          outboxId: item.id,
          toolName: 'send_message',
          hopDepth: item.hopDepth,
          correlationId: item.correlationId,
        },
      });

      const delivered = markOutboxDelivered(db, item.id, {
        messageId: msg.id,
        channel: 'chat',
      })!;

      telemetry.emitTrace(db, {
        correlationId: item.correlationId,
        botId: item.botId,
        conversationId: item.conversationId,
        fromNode: 'outbox',
        toNode: 'chat',
        action: 'outbox.message_delivered',
        level: 'success',
        summary: `Outbox entregou resposta de ${botName} no chat.`,
        details: { outboxId: item.id, messageId: msg.id },
      });

      await handler.handleBotMessageFanout({
        conversationId: item.conversationId,
        fromBotId: item.botId,
        messageId: msg.id,
        content,
        hopDepth: item.hopDepth,
        correlationId: item.correlationId,
      });

      return delivered;
    }

    if (item.toolName === 'post_social' || item.toolName === 'send_webhook') {
      const requiredKey =
        item.credentialKey ??
        (item.toolName === 'post_social' ? 'X_OAUTH_TOKEN' : 'OPS_WEBHOOK_SECRET');

      const resolved = resolveCredentialForDispatch(db, item.botId, requiredKey);
      if (!resolved.found) {
        const errMsg = `Credencial ${requiredKey} não encontrada no cofre do bot.`;
        const failed = markOutboxFailed(db, item.id, errMsg)!;
        telemetry.emitTrace(db, {
          correlationId: item.correlationId,
          botId: item.botId,
          conversationId: item.conversationId,
          fromNode: 'outbox',
          toNode: 'permissions',
          action: 'outbox.missing_credential',
          level: 'error',
          summary: `Outbox abortou ${item.toolName}: credencial ${requiredKey} ausente.`,
          details: { outboxId: item.id, requiredKey },
        });
        return failed;
      }

      const textSummary =
        item.toolName === 'post_social'
          ? `Publicado no canal social por ${botName}: "${String(item.payload.text ?? '')}"`
          : `Webhook enviado por ${botName} para ${String(item.payload.target ?? 'ops-endpoint')}: "${String(item.payload.event ?? '')}"`;

      const msg = insertMessage(db, {
        conversationId: item.conversationId,
        senderType: 'system',
        senderBotId: item.botId,
        senderName: botName,
        content: textSummary,
        metadata: {
          kind: 'outbox_action',
          outboxId: item.id,
          toolName: item.toolName,
          status: 'delivered',
          correlationId: item.correlationId,
        },
      });

      const delivered = markOutboxDelivered(db, item.id, {
        channel: item.toolName,
        credentialInjected: `${resolved.keyName}=${resolved.maskedValue}`,
        httpStatus: 200,
        messageId: msg.id,
      })!;

      telemetry.emitTrace(db, {
        correlationId: item.correlationId,
        botId: item.botId,
        conversationId: item.conversationId,
        fromNode: 'outbox',
        toNode: 'chat',
        action: `outbox.${item.toolName}_delivered`,
        level: 'success',
        summary: `Outbox executou ${item.toolName} com credencial injetada (${resolved.keyName}: ${resolved.maskedValue}).`,
        details: {
          outboxId: item.id,
          credentialKey: resolved.keyName,
          maskedValue: resolved.maskedValue,
        },
      });

      return delivered;
    }

    const delivered = markOutboxDelivered(db, item.id, { ok: true })!;
    return delivered;
  }

  async function processOnce(): Promise<OutboxItem | null> {
    if (busy || controls.getControls().outboxPaused) return null;
    busy = true;
    try {
      const next = claimNextOutboxItem(db);
      if (!next) return null;
      const result = await deliverItem(next);
      telemetry.notifyStateChange();
      return result;
    } finally {
      busy = false;
    }
  }

  return {
    start() {
      if (interval) return;
      interval = setInterval(() => {
        void processOnce();
      }, 300);
    },
    stop() {
      if (interval) {
        clearInterval(interval);
        interval = null;
      }
    },
    processOnce,
  };
}
