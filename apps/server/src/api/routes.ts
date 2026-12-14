import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import { TOOL_NAMES, type ToolName } from '@always-on/shared';
import type { AppRuntime } from '../runtime.js';
import {
  addParticipantToConversation,
  createBot,
  createSharedRoom,
  deleteBot,
  deleteSharedRoom,
  getBotById,
  getConversationById,
  getDirectConversationForBot,
  insertMessage,
  updateBot,
  updateSharedRoom,
} from '../bots/repository.js';
import {
  approveOutboxItem,
  rejectOutboxItem,
  retryOutboxItem,
} from '../outbox/repository.js';
import { cancelTimer, syncBotHeartbeatTimer } from '../timers/repository.js';
import { deleteMemory, saveMemory, updateMemory } from '../memory/repository.js';
import {
  deleteCredential,
  setBotPermission,
  upsertCredential,
} from '../permissions/service.js';
import { resetDemoDatabase, SEED_CONV_IDS } from '../db/seed.js';

const toolNameEnum = z.enum(TOOL_NAMES);
const policyEnum = z.enum(['allow', 'require_approval', 'deny']);
const providerEnum = z.enum(['openai', 'openrouter', 'gemini', 'anthropic']);
const avatarEnum = z.enum(['brand', 'navy', 'azure', 'info']);

export function createApiApp(runtime: AppRuntime): Hono {
  const app = new Hono();
  const { db, controls, telemetry, handler, scheduler } = runtime;

  app.use('/api/*', cors());

  app.get('/api/health', (c) => {
    return c.json({
      ok: true,
      service: 'always-on-server',
      time: new Date().toISOString(),
    });
  });

  app.get('/api/snapshot', (c) => {
    return c.json(runtime.getSnapshot());
  });

  app.get('/api/stream', (c) => {
    return streamSSE(c, async (stream) => {
      let closed = false;
      stream.onAbort(() => {
        closed = true;
      });

      const sendEvent = async (event: string, data: unknown) => {
        if (closed) return;
        try {
          await stream.writeSSE({
            event,
            data: JSON.stringify(data),
          });
        } catch {
          closed = true;
        }
      };

      await sendEvent('snapshot', runtime.getSnapshot());

      const unsubTrace = telemetry.onTrace((trace) => {
        void sendEvent('trace', trace);
      });

      const unsubState = telemetry.onStateChange(() => {
        void sendEvent('snapshot', runtime.getSnapshot());
      });

      const keepAlive = setInterval(() => {
        void sendEvent('ping', { t: Date.now() });
      }, 15_000);

      try {
        while (!closed) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      } finally {
        clearInterval(keepAlive);
        unsubTrace();
        unsubState();
      }
    });
  });

  // --- Bots ---
  const createBotSchema = z.object({
    name: z.string().min(1).max(40),
    roleTitle: z.string().max(80).optional(),
    persona: z.string().min(1).max(600),
    avatarVariant: avatarEnum.optional(),
    engineMode: z.enum(['simulator', 'llm']).optional(),
    llmProvider: providerEnum.optional(),
    llmModel: z.string().max(100).optional(),
    heartbeatEnabled: z.boolean().optional(),
    heartbeatIntervalSec: z.number().int().min(10).max(3600).optional(),
    maxBotHops: z.number().int().min(1).max(5).optional(),
    rateLimitPerMin: z.number().int().min(1).max(60).optional(),
    addToSharedRoom: z.boolean().optional(),
    addToRoomIds: z.array(z.string().min(1)).optional(),
    permissions: z.record(toolNameEnum, policyEnum).optional(),
    credentials: z
      .array(
        z.object({
          keyName: z.string().min(1),
          secretValue: z.string().min(1),
          description: z.string().optional(),
        })
      )
      .optional(),
  });

  app.post('/api/bots', async (c) => {
    const parsed = createBotSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return c.json({ error: parsed.error.flatten() }, 400);
    }

    const result = createBot(db, parsed.data);
    const roomIds = new Set<string>(parsed.data.addToRoomIds ?? []);
    if (parsed.data.addToSharedRoom && roomIds.size === 0) {
      roomIds.add(SEED_CONV_IDS.DUET_ROOM);
    }
    for (const roomId of roomIds) {
      const room = getConversationById(db, roomId);
      if (room && room.type === 'shared_room') {
        addParticipantToConversation(db, room.id, result.bot.id);
      }
    }

    telemetry.emitTrace(db, {
      correlationId: `bot_create_${result.bot.id}`,
      botId: result.bot.id,
      conversationId: result.conversation.id,
      fromNode: 'handler',
      toNode: 'permissions',
      action: 'bot.created',
      level: 'success',
      summary: `Novo bot "${result.bot.name}" criado e registrado no pipeline.`,
    });

    return c.json(result, 201);
  });

  const updateBotSchema = z.object({
    name: z.string().min(1).max(40).optional(),
    roleTitle: z.string().max(80).optional(),
    persona: z.string().min(1).max(600).optional(),
    avatarVariant: avatarEnum.optional(),
    engineMode: z.enum(['simulator', 'llm']).optional(),
    llmProvider: providerEnum.optional(),
    llmModel: z.string().max(100).optional(),
    heartbeatEnabled: z.boolean().optional(),
    heartbeatIntervalSec: z.number().int().min(10).max(3600).optional(),
    maxBotHops: z.number().int().min(1).max(5).optional(),
    rateLimitPerMin: z.number().int().min(1).max(60).optional(),
  });

  app.patch('/api/bots/:id', async (c) => {
    const botId = c.req.param('id');
    const parsed = updateBotSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return c.json({ error: parsed.error.flatten() }, 400);
    }
    const updated = updateBot(db, botId, parsed.data);
    if (!updated) return c.json({ error: 'Bot não encontrado' }, 404);

    if (
      parsed.data.heartbeatEnabled !== undefined ||
      parsed.data.heartbeatIntervalSec !== undefined
    ) {
      const conv = getDirectConversationForBot(db, botId);
      if (conv) {
        syncBotHeartbeatTimer(
          db,
          botId,
          conv.id,
          updated.name,
          updated.heartbeatEnabled,
          updated.heartbeatIntervalSec
        );
      }
    }

    telemetry.notifyStateChange();
    return c.json(updated);
  });

  app.delete('/api/bots/:id', (c) => {
    const ok = deleteBot(db, c.req.param('id'));
    if (!ok) return c.json({ error: 'Bot não encontrado' }, 404);
    telemetry.notifyStateChange();
    return c.json({ ok: true });
  });

  // --- Shared Rooms (Conversations) ---
  const createRoomSchema = z.object({
    title: z.string().min(1).max(60),
    subtitle: z.string().max(120).optional(),
    participantBotIds: z.array(z.string().min(1)).min(1),
  });

  app.post('/api/conversations', async (c) => {
    const parsed = createRoomSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return c.json({ error: parsed.error.flatten() }, 400);
    }
    try {
      const room = createSharedRoom(db, parsed.data);
      telemetry.emitTrace(db, {
        correlationId: `room_create_${room.id}`,
        conversationId: room.id,
        fromNode: 'handler',
        toNode: 'handler',
        action: 'room.created',
        level: 'success',
        summary: `Sala compartilhada "${room.title}" criada com ${room.participantBotIds.length} assistente(s).`,
        details: { participantBotIds: room.participantBotIds },
      });
      return c.json(room, 201);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao criar sala';
      return c.json({ error: message }, 400);
    }
  });

  const updateRoomSchema = z.object({
    title: z.string().min(1).max(60).optional(),
    subtitle: z.string().max(120).optional(),
    participantBotIds: z.array(z.string().min(1)).min(1).optional(),
  });

  app.patch('/api/conversations/:id', async (c) => {
    const parsed = updateRoomSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return c.json({ error: parsed.error.flatten() }, 400);
    }
    try {
      const updated = updateSharedRoom(db, c.req.param('id'), parsed.data);
      if (!updated) return c.json({ error: 'Sala compartilhada não encontrada' }, 404);
      telemetry.notifyStateChange();
      return c.json(updated);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao atualizar sala';
      return c.json({ error: message }, 400);
    }
  });

  app.delete('/api/conversations/:id', (c) => {
    const ok = deleteSharedRoom(db, c.req.param('id'));
    if (!ok) return c.json({ error: 'Sala compartilhada não encontrada' }, 404);
    telemetry.notifyStateChange();
    return c.json({ ok: true });
  });

  // --- Messages -> Handler ---
  const postMessageSchema = z.object({
    content: z.string().min(1).max(2000),
    idempotencyKey: z.string().max(120).optional(),
  });

  app.post('/api/conversations/:id/messages', async (c) => {
    const convId = c.req.param('id');
    const parsed = postMessageSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return c.json({ error: parsed.error.flatten() }, 400);
    }

    try {
      const result = await handler.handleUserMessage({
        conversationId: convId,
        content: parsed.data.content,
        idempotencyKey: parsed.data.idempotencyKey,
      });
      return c.json(result, 201);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao processar mensagem';
      return c.json({ error: message }, 404);
    }
  });

  // --- External Events -> Handler ---
  const externalEventSchema = z.object({
    conversationId: z.string().min(1),
    botId: z.string().optional(),
    type: z.enum(['social_mention', 'deploy_alert', 'user_inactive']),
    summaryText: z.string().max(400).optional(),
  });

  app.post('/api/events/external', async (c) => {
    const parsed = externalEventSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return c.json({ error: parsed.error.flatten() }, 400);
    }
    try {
      const result = await handler.handleExternalEvent(parsed.data);
      return c.json(result, 201);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao injetar evento externo';
      return c.json({ error: message }, 404);
    }
  });

  // --- Outbox Actions ---
  app.post('/api/outbox/:id/approve', (c) => {
    const item = approveOutboxItem(db, c.req.param('id'));
    if (!item) return c.json({ error: 'Item não está aguardando aprovação' }, 404);

    telemetry.emitTrace(db, {
      correlationId: item.correlationId,
      botId: item.botId,
      conversationId: item.conversationId,
      fromNode: 'permissions',
      toNode: 'outbox',
      action: 'outbox.approved',
      level: 'success',
      summary: `Operador humano APROVOU ${item.toolName} no Outbox (pronto para envio).`,
      details: { outboxId: item.id },
    });
    return c.json(item);
  });

  app.post('/api/outbox/:id/reject', (c) => {
    const item = rejectOutboxItem(db, c.req.param('id'));
    if (!item) return c.json({ error: 'Item não está aguardando aprovação' }, 404);

    const bot = getBotById(db, item.botId);
    insertMessage(db, {
      conversationId: item.conversationId,
      senderType: 'system',
      senderBotId: item.botId,
      senderName: bot?.name ?? 'Bot',
      content: `Ação "${item.toolName}" de ${bot?.name ?? item.botId} foi rejeitada pelo operador humano no Outbox.`,
      metadata: {
        kind: 'outbox_action',
        outboxId: item.id,
        toolName: item.toolName,
        status: 'rejected',
      },
    });

    telemetry.emitTrace(db, {
      correlationId: item.correlationId,
      botId: item.botId,
      conversationId: item.conversationId,
      fromNode: 'outbox',
      toNode: 'chat',
      action: 'outbox.rejected',
      level: 'warning',
      summary: `Operador humano REJEITOU ${item.toolName} no Outbox.`,
      details: { outboxId: item.id },
    });
    return c.json(item);
  });

  app.post('/api/outbox/:id/retry', (c) => {
    const item = retryOutboxItem(db, c.req.param('id'));
    if (!item) return c.json({ error: 'Item não está em falha' }, 404);

    telemetry.emitTrace(db, {
      correlationId: item.correlationId,
      botId: item.botId,
      conversationId: item.conversationId,
      fromNode: 'outbox',
      toNode: 'outbox',
      action: 'outbox.retry_queued',
      level: 'info',
      summary: `Reenvio manual enfileirado no Outbox para ${item.toolName} (sem re-executar o Agente).`,
      details: { outboxId: item.id },
    });
    return c.json(item);
  });

  // --- Timers & Heartbeat ---
  app.post('/api/timers/:id/fire-now', async (c) => {
    const ok = await scheduler.fireTimerNow(c.req.param('id'));
    if (!ok) return c.json({ error: 'Timer não encontrado ou já disparado' }, 404);
    return c.json({ ok: true });
  });

  app.post('/api/timers/:id/cancel', (c) => {
    const cancelled = cancelTimer(db, c.req.param('id'));
    if (!cancelled) return c.json({ error: 'Timer não encontrado ou não agendado' }, 404);
    telemetry.notifyStateChange();
    return c.json(cancelled);
  });

  const heartbeatSchema = z.object({
    enabled: z.boolean(),
    intervalSec: z.number().int().min(10).max(3600).optional(),
  });

  app.post('/api/bots/:id/heartbeat', async (c) => {
    const bot = getBotById(db, c.req.param('id'));
    if (!bot) return c.json({ error: 'Bot não encontrado' }, 404);
    const parsed = heartbeatSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const conv = getDirectConversationForBot(db, bot.id);
    if (!conv) return c.json({ error: 'Conversa 1:1 do bot não encontrada' }, 404);

    const intervalSec = parsed.data.intervalSec ?? bot.heartbeatIntervalSec;
    syncBotHeartbeatTimer(db, bot.id, conv.id, bot.name, parsed.data.enabled, intervalSec);

    telemetry.emitTrace(db, {
      correlationId: `hb_cfg_${bot.id}`,
      botId: bot.id,
      conversationId: conv.id,
      fromNode: 'handler',
      toNode: 'timers',
      action: parsed.data.enabled ? 'heartbeat.enabled' : 'heartbeat.disabled',
      level: 'info',
      summary: parsed.data.enabled
        ? `Heartbeat recorrente ativado para ${bot.name} a cada ${intervalSec}s.`
        : `Heartbeat recorrente desativado para ${bot.name}.`,
    });

    return c.json({ ok: true, enabled: parsed.data.enabled, intervalSec });
  });

  // --- Memories ---
  const createMemorySchema = z.object({
    botId: z.string().min(1),
    conversationId: z.string().nullable().optional(),
    scope: z.enum(['global', 'conversation']).optional(),
    kind: z.enum(['fact', 'preference', 'commitment']).optional(),
    content: z.string().min(1).max(400),
  });

  app.post('/api/memories', async (c) => {
    const parsed = createMemorySchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
    const saved = saveMemory(db, parsed.data);
    telemetry.notifyStateChange();
    return c.json(saved, 201);
  });

  const updateMemorySchema = z.object({
    content: z.string().min(1).max(400).optional(),
    kind: z.enum(['fact', 'preference', 'commitment']).optional(),
    scope: z.enum(['global', 'conversation']).optional(),
  });

  app.patch('/api/memories/:id', async (c) => {
    const parsed = updateMemorySchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
    const updated = updateMemory(db, c.req.param('id'), parsed.data);
    if (!updated) return c.json({ error: 'Memória não encontrada' }, 404);
    telemetry.notifyStateChange();
    return c.json(updated);
  });

  app.delete('/api/memories/:id', (c) => {
    const ok = deleteMemory(db, c.req.param('id'));
    if (!ok) return c.json({ error: 'Memória não encontrada' }, 404);
    telemetry.notifyStateChange();
    return c.json({ ok: true });
  });

  // --- Permissions & Credentials ---
  app.put('/api/bots/:id/permissions/:toolName', async (c) => {
    const botId = c.req.param('id');
    const rawTool = c.req.param('toolName');
    const toolParsed = toolNameEnum.safeParse(rawTool);
    if (!toolParsed.success) return c.json({ error: 'Tool inválida' }, 400);

    const body = (await c.req.json()) as { policy?: unknown };
    const policyParsed = policyEnum.safeParse(body.policy);
    if (!policyParsed.success) return c.json({ error: 'Política inválida' }, 400);

    const updated = setBotPermission(db, botId, toolParsed.data as ToolName, policyParsed.data);
    telemetry.emitTrace(db, {
      correlationId: `perm_${botId}`,
      botId,
      fromNode: 'permissions',
      toNode: 'tool_sender',
      action: 'permissions.updated',
      level: 'info',
      summary: `Política de ${toolParsed.data} alterada para "${policyParsed.data}".`,
    });
    return c.json(updated);
  });

  const createCredentialSchema = z.object({
    keyName: z.string().min(2).max(60),
    secretValue: z.string().min(3).max(300),
    description: z.string().max(150).optional(),
  });

  app.post('/api/bots/:id/credentials', async (c) => {
    const botId = c.req.param('id');
    const parsed = createCredentialSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    const summary = upsertCredential(db, {
      botId,
      keyName: parsed.data.keyName,
      secretValue: parsed.data.secretValue,
      description: parsed.data.description,
    });
    telemetry.notifyStateChange();
    return c.json(summary, 201);
  });

  app.delete('/api/bots/:id/credentials/:credId', (c) => {
    const ok = deleteCredential(db, c.req.param('credId'));
    if (!ok) return c.json({ error: 'Credencial não encontrada' }, 404);
    telemetry.notifyStateChange();
    return c.json({ ok: true });
  });

  // --- Demo Controls ---
  const controlsSchema = z.object({
    workerPaused: z.boolean().optional(),
    outboxPaused: z.boolean().optional(),
    simulateOutboxFailure: z.boolean().optional(),
    slowMoMs: z.number().int().min(0).max(3000).optional(),
  });

  app.patch('/api/controls', async (c) => {
    const parsed = controlsSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
    const updated = controls.updateControls(parsed.data);
    telemetry.notifyStateChange();
    return c.json(updated);
  });

  // --- LLM Settings ---
  const llmSettingsSchema = z.object({
    providers: z.record(
      providerEnum,
      z.object({
        apiKey: z.string().optional(),
        defaultModel: z.string().optional(),
      })
    ),
  });

  app.put('/api/settings/llm', async (c) => {
    const parsed = llmSettingsSchema.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

    for (const [provider, settings] of Object.entries(parsed.data.providers)) {
      controls.setProviderSettings(provider as z.infer<typeof providerEnum>, settings);
    }
    const status = controls.getLLMStatus();
    telemetry.notifyStateChange();
    return c.json(status);
  });

  // --- Reset Demo ---
  app.post('/api/demo/reset', (c) => {
    controls.resetControls();
    resetDemoDatabase(db);
    telemetry.notifyStateChange();
    return c.json(runtime.getSnapshot());
  });

  return app;
}
