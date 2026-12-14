import { TOOL_META, type MemoryKind, type MemoryScope, type ToolName } from '@always-on/shared';
import type { RuntimeControls } from '../controls/state.js';
import type { AppDatabase } from '../db/connection.js';
import type { TelemetryBus } from '../telemetry/bus.js';
import { getBotById, insertMessage } from '../bots/repository.js';
import { forgetMemoryByMatch, saveMemory } from '../memory/repository.js';
import { enqueueOutbox } from '../outbox/repository.js';
import {
  checkRateLimit,
  checkToolPermission,
  resolveCredentialForDispatch,
} from '../permissions/service.js';
import { cancelTimersMatching, scheduleTimer } from '../timers/repository.js';

export interface ToolExecutionContext {
  correlationId: string;
  botId: string;
  conversationId: string;
  hopDepth: number;
}

export interface ToolExecutionResult {
  ok: boolean;
  status:
    | 'queued_outbox'
    | 'awaiting_approval'
    | 'denied'
    | 'missing_credential'
    | 'rate_limited'
    | 'scheduled'
    | 'cancelled'
    | 'saved'
    | 'forgotten'
    | 'no_op'
    | 'error';
  message: string;
  data?: Record<string, unknown>;
}

export interface ToolSenderService {
  executeTool(
    ctx: ToolExecutionContext,
    toolName: ToolName,
    args: Record<string, unknown>
  ): Promise<ToolExecutionResult>;
}

export function createToolSenderService(
  db: AppDatabase,
  telemetry: TelemetryBus,
  controls: RuntimeControls
): ToolSenderService {
  return {
    async executeTool(ctx, toolName, args) {
      const bot = getBotById(db, ctx.botId);
      const botName = bot?.name ?? ctx.botId;
      const meta = TOOL_META[toolName];

      telemetry.emitTrace(db, {
        correlationId: ctx.correlationId,
        botId: ctx.botId,
        conversationId: ctx.conversationId,
        fromNode: 'agent',
        toNode: 'tool_sender',
        action: `tool.requested.${toolName}`,
        level: 'info',
        summary: `Agente (${botName}) solicitou tool ${toolName}.`,
        details: { toolName, args },
      });

      await controls.paceStep();

      // 1. Check Permissions & Rate Limit
      telemetry.emitTrace(db, {
        correlationId: ctx.correlationId,
        botId: ctx.botId,
        conversationId: ctx.conversationId,
        fromNode: 'tool_sender',
        toNode: 'permissions',
        action: `permissions.check.${toolName}`,
        level: 'info',
        summary: `Tool Sender consultando Permissões e Rate Limit para ${toolName}.`,
      });

      const perm = checkToolPermission(db, ctx.botId, toolName);
      if (!perm.allowed) {
        telemetry.emitTrace(db, {
          correlationId: ctx.correlationId,
          botId: ctx.botId,
          conversationId: ctx.conversationId,
          fromNode: 'permissions',
          toNode: 'tool_sender',
          action: `permissions.denied.${toolName}`,
          level: 'error',
          summary: `Permissão NEGADA para ${botName} executar ${toolName}.`,
          details: { toolName, policy: perm.decision },
        });
        return {
          ok: false,
          status: 'denied',
          message: perm.reason,
        };
      }

      if (toolName === 'send_message' || toolName === 'post_social' || toolName === 'send_webhook') {
        const rate = checkRateLimit(db, ctx.botId);
        if (!rate.ok) {
          telemetry.emitTrace(db, {
            correlationId: ctx.correlationId,
            botId: ctx.botId,
            conversationId: ctx.conversationId,
            fromNode: 'permissions',
            toNode: 'tool_sender',
            action: 'permissions.rate_limited',
            level: 'warning',
            summary: `Rate limit atingido para ${botName} (${rate.recentCount}/${rate.limit}/min).`,
          });
          return {
            ok: false,
            status: 'rate_limited',
            message: `Limite de taxa atingido (${rate.recentCount}/${rate.limit} ações por minuto).`,
          };
        }
      }

      // Check required credential in Vault for external tools (never expose secretValue!)
      let credentialKey: string | null = null;
      if (meta.requiredCredential) {
        const cred = resolveCredentialForDispatch(db, ctx.botId, meta.requiredCredential);
        if (!cred.found) {
          telemetry.emitTrace(db, {
            correlationId: ctx.correlationId,
            botId: ctx.botId,
            conversationId: ctx.conversationId,
            fromNode: 'permissions',
            toNode: 'tool_sender',
            action: `credentials.missing.${meta.requiredCredential}`,
            level: 'error',
            summary: `Cofre sem credencial ${meta.requiredCredential} para ${botName}.`,
          });
          return {
            ok: false,
            status: 'missing_credential',
            message: `Credencial obrigatória '${meta.requiredCredential}' não configurada no cofre de ${botName}.`,
          };
        }
        credentialKey = cred.keyName;
        telemetry.emitTrace(db, {
          correlationId: ctx.correlationId,
          botId: ctx.botId,
          conversationId: ctx.conversationId,
          fromNode: 'permissions',
          toNode: 'tool_sender',
          action: `permissions.authorized.${toolName}`,
          level: 'success',
          summary: `Permissão (${perm.decision}) e credencial ${cred.keyName} (${cred.maskedValue}) validadas.`,
          details: { policy: perm.decision, credentialKey: cred.keyName },
        });
      } else {
        telemetry.emitTrace(db, {
          correlationId: ctx.correlationId,
          botId: ctx.botId,
          conversationId: ctx.conversationId,
          fromNode: 'permissions',
          toNode: 'tool_sender',
          action: `permissions.authorized.${toolName}`,
          level: 'success',
          summary: `Permissão (${perm.decision}) confirmada para ${toolName}.`,
        });
      }

      await controls.paceStep();

      // 2. Route to destination module
      if (toolName === 'send_message' || toolName === 'post_social' || toolName === 'send_webhook') {
        const requiresApproval = perm.decision === 'require_approval';
        const outboxItem = enqueueOutbox(db, {
          correlationId: ctx.correlationId,
          conversationId: ctx.conversationId,
          botId: ctx.botId,
          toolName,
          payload: args,
          requiresApproval,
          hopDepth: ctx.hopDepth,
          credentialKey,
        });

        telemetry.emitTrace(db, {
          correlationId: ctx.correlationId,
          botId: ctx.botId,
          conversationId: ctx.conversationId,
          fromNode: 'tool_sender',
          toNode: 'outbox',
          action: requiresApproval ? 'outbox.awaiting_approval' : 'outbox.enqueued',
          level: requiresApproval ? 'warning' : 'info',
          summary: requiresApproval
            ? `Tool Sender enviou ${toolName} ao Outbox AGUARDANDO APROVAÇÃO humana.`
            : `Tool Sender enfileirou ${toolName} no Outbox para envio.`,
          details: { outboxId: outboxItem.id, status: outboxItem.status },
        });

        if (requiresApproval) {
          insertMessage(db, {
            conversationId: ctx.conversationId,
            senderType: 'system',
            senderBotId: ctx.botId,
            senderName: botName,
            content: `Ação "${toolName}" criada por ${botName} e pausada no Outbox aguardando aprovação humana.`,
            metadata: {
              kind: 'approval_notice',
              outboxId: outboxItem.id,
              toolName,
              status: 'awaiting_approval',
              correlationId: ctx.correlationId,
            },
          });
        }

        return {
          ok: true,
          status: requiresApproval ? 'awaiting_approval' : 'queued_outbox',
          message: requiresApproval
            ? `Ação ${toolName} enfileirada no Outbox aguardando aprovação humana (ID ${outboxItem.id}).`
            : `Ação ${toolName} enfileirada no Outbox para entrega.`,
          data: { outboxId: outboxItem.id },
        };
      }

      if (toolName === 'schedule_timer') {
        const delaySec = Number(args.delaySec ?? args.delay_sec ?? 12);
        const label = String(args.label ?? 'Lembrete proativo');
        const messageText = String(args.message ?? label);

        const timer = scheduleTimer(db, {
          botId: ctx.botId,
          conversationId: ctx.conversationId,
          kind: 'one_shot',
          label,
          delaySec: Number.isFinite(delaySec) ? delaySec : 12,
          payload: { message: messageText, createdByTool: true },
        });

        telemetry.emitTrace(db, {
          correlationId: ctx.correlationId,
          botId: ctx.botId,
          conversationId: ctx.conversationId,
          fromNode: 'tool_sender',
          toNode: 'timers',
          action: 'timers.scheduled',
          level: 'success',
          summary: `Timer "${timer.label}" agendado para daqui a ${Math.max(1, Math.round(delaySec))}s.`,
          details: { timerId: timer.id, runAt: timer.runAt },
        });

        return {
          ok: true,
          status: 'scheduled',
          message: `Timer agendado (${timer.label}) para ${Math.max(1, Math.round(delaySec))}s.`,
          data: { timerId: timer.id, runAt: timer.runAt },
        };
      }

      if (toolName === 'cancel_timer') {
        const query = args.timerId ? String(args.timerId) : args.label ? String(args.label) : undefined;
        const cancelled = cancelTimersMatching(db, ctx.botId, query);
        telemetry.emitTrace(db, {
          correlationId: ctx.correlationId,
          botId: ctx.botId,
          conversationId: ctx.conversationId,
          fromNode: 'tool_sender',
          toNode: 'timers',
          action: cancelled ? 'timers.cancelled' : 'timers.not_found',
          level: cancelled ? 'info' : 'warning',
          summary: cancelled
            ? `Timer "${cancelled.label}" cancelado.`
            : 'Nenhum timer ativo encontrado para cancelar.',
        });

        return {
          ok: Boolean(cancelled),
          status: cancelled ? 'cancelled' : 'error',
          message: cancelled
            ? `Timer "${cancelled.label}" cancelado.`
            : 'Nenhum timer agendado encontrado para cancelar.',
        };
      }

      if (toolName === 'save_memory') {
        const content = String(args.content ?? '').trim();
        if (!content) {
          return { ok: false, status: 'error', message: 'Conteúdo de memória vazio.' };
        }
        const kind = (args.kind as MemoryKind) ?? 'fact';
        const scope = (args.scope as MemoryScope) ?? 'global';
        const saved = saveMemory(db, {
          botId: ctx.botId,
          conversationId: ctx.conversationId,
          scope,
          kind,
          content,
        });

        telemetry.emitTrace(db, {
          correlationId: ctx.correlationId,
          botId: ctx.botId,
          conversationId: ctx.conversationId,
          fromNode: 'tool_sender',
          toNode: 'memory',
          action: 'memory.saved',
          level: 'success',
          summary: `${botName} salvou memória (${saved.kind}): "${saved.content}"`,
          details: { memoryId: saved.id, scope: saved.scope, kind: saved.kind },
        });

        return {
          ok: true,
          status: 'saved',
          message: `Memória gravada: "${saved.content}".`,
          data: { memoryId: saved.id },
        };
      }

      if (toolName === 'forget_memory') {
        const query = String(args.query ?? args.memoryId ?? '').trim();
        const removed = query ? forgetMemoryByMatch(db, ctx.botId, query) : null;
        telemetry.emitTrace(db, {
          correlationId: ctx.correlationId,
          botId: ctx.botId,
          conversationId: ctx.conversationId,
          fromNode: 'tool_sender',
          toNode: 'memory',
          action: removed ? 'memory.forgotten' : 'memory.not_found',
          level: removed ? 'info' : 'warning',
          summary: removed
            ? `Memória removida: "${removed.content}".`
            : `Nenhuma memória correspondente a "${query}" encontrada.`,
        });
        return {
          ok: Boolean(removed),
          status: removed ? 'forgotten' : 'error',
          message: removed
            ? `Memória removida: "${removed.content}".`
            : 'Memória não encontrada para remoção.',
        };
      }

      if (toolName === 'stay_silent') {
        const reason = String(args.reason ?? 'Não é necessário responder agora.');
        insertMessage(db, {
          conversationId: ctx.conversationId,
          senderType: 'system',
          senderBotId: ctx.botId,
          senderName: botName,
          content: `${botName} escolheu NO_OP (stay_silent): ${reason}`,
          metadata: {
            kind: 'no_op',
            toolName: 'stay_silent',
            hopDepth: ctx.hopDepth,
            correlationId: ctx.correlationId,
          },
        });

        telemetry.emitTrace(db, {
          correlationId: ctx.correlationId,
          botId: ctx.botId,
          conversationId: ctx.conversationId,
          fromNode: 'tool_sender',
          toNode: 'chat',
          action: 'agent.no_op',
          level: 'info',
          summary: `${botName} decidiu NO_OP (ficar em silêncio): ${reason}`,
          details: { reason },
        });

        return {
          ok: true,
          status: 'no_op',
          message: `NO_OP registrado: ${reason}`,
        };
      }

      return { ok: false, status: 'error', message: `Tool desconhecida: ${toolName}` };
    },
  };
}
