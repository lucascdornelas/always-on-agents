import {
  DEFAULT_MODEL_BY_PROVIDER,
  TOOL_NAMES,
  type Bot,
  type BotAvatarVariant,
  type Conversation,
  type CreateBotInput,
  type CreateRoomInput,
  type Message,
  type MessageMetadata,
  type MessageSenderType,
  type PermissionPolicy,
  type ToolName,
  type UpdateBotInput,
  type UpdateRoomInput,
} from '@always-on/shared';
import type { AppDatabase } from '../db/connection.js';
import { withTransaction } from '../db/connection.js';
import { newId, nowIso } from '../utils/id.js';
import { upsertCredential } from '../permissions/service.js';

interface BotRow {
  id: string;
  name: string;
  role_title: string;
  persona: string;
  avatar_variant: BotAvatarVariant;
  engine_mode: Bot['engineMode'];
  llm_provider: Bot['llmProvider'];
  llm_model: string;
  heartbeat_enabled: number;
  heartbeat_interval_sec: number;
  max_bot_hops: number;
  rate_limit_per_min: number;
  created_at: string;
}

function mapBot(row: BotRow): Bot {
  return {
    id: row.id,
    name: row.name,
    roleTitle: row.role_title,
    persona: row.persona,
    avatarVariant: row.avatar_variant,
    engineMode: row.engine_mode,
    llmProvider: row.llm_provider,
    llmModel: row.llm_model,
    heartbeatEnabled: Boolean(row.heartbeat_enabled),
    heartbeatIntervalSec: row.heartbeat_interval_sec,
    maxBotHops: row.max_bot_hops,
    rateLimitPerMin: row.rate_limit_per_min,
    createdAt: row.created_at,
  };
}

export function listBots(db: AppDatabase): Bot[] {
  const rows = db
    .prepare('SELECT * FROM bots ORDER BY created_at ASC')
    .all() as unknown as BotRow[];
  return rows.map(mapBot);
}

export function getBotById(db: AppDatabase, id: string): Bot | null {
  const row = db
    .prepare('SELECT * FROM bots WHERE id = ?')
    .get(id) as BotRow | undefined;
  return row ? mapBot(row) : null;
}

export function createBot(
  db: AppDatabase,
  input: CreateBotInput
): { bot: Bot; conversation: Conversation } {
  const now = nowIso();
  const botId = newId('bot');
  const convId = newId('conv');
  const provider = input.llmProvider ?? 'openai';
  const model = input.llmModel?.trim() || DEFAULT_MODEL_BY_PROVIDER[provider];
  const avatarVariant: BotAvatarVariant = input.avatarVariant ?? 'brand';
  const roleTitle = input.roleTitle?.trim() || 'Assistente Always On';
  const engineMode = input.engineMode ?? 'simulator';
  const heartbeatEnabled = Boolean(input.heartbeatEnabled);
  const heartbeatIntervalSec = Math.max(10, input.heartbeatIntervalSec ?? 45);
  const maxBotHops = Math.max(1, Math.min(5, input.maxBotHops ?? 2));
  const rateLimitPerMin = Math.max(1, Math.min(60, input.rateLimitPerMin ?? 12));

  withTransaction(db, () => {
    db.prepare(`
      INSERT INTO bots (
        id, name, role_title, persona, avatar_variant, engine_mode,
        llm_provider, llm_model, heartbeat_enabled, heartbeat_interval_sec,
        max_bot_hops, rate_limit_per_min, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      botId,
      input.name.trim(),
      roleTitle,
      input.persona.trim(),
      avatarVariant,
      engineMode,
      provider,
      model,
      heartbeatEnabled ? 1 : 0,
      heartbeatIntervalSec,
      maxBotHops,
      rateLimitPerMin,
      now
    );

    const permStmt = db.prepare(
      'INSERT INTO bot_permissions (bot_id, tool_name, policy) VALUES (?, ?, ?)'
    );
    for (const tool of TOOL_NAMES) {
      const defaultPolicy: PermissionPolicy =
        tool === 'post_social' || tool === 'send_webhook' ? 'require_approval' : 'allow';
      const policy = input.permissions?.[tool] ?? defaultPolicy;
      permStmt.run(botId, tool, policy);
    }

    if (input.credentials) {
      for (const cred of input.credentials) {
        if (cred.keyName.trim() && cred.secretValue.trim()) {
          upsertCredential(db, {
            botId,
            keyName: cred.keyName,
            secretValue: cred.secretValue,
            description: cred.description,
          });
        }
      }
    }

    db.prepare(
      'INSERT INTO conversations (id, title, subtitle, type, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(convId, input.name.trim(), roleTitle, 'direct', now);

    db.prepare(
      'INSERT INTO conversation_participants (conversation_id, bot_id) VALUES (?, ?)'
    ).run(convId, botId);

    db.prepare(
      `INSERT INTO messages (id, conversation_id, sender_type, sender_bot_id, sender_name, content, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newId('msg'),
      convId,
      'bot',
      botId,
      input.name.trim(),
      `Olá! Sou ${input.name.trim()} (${roleTitle}). Como posso ajudar hoje?`,
      JSON.stringify({ kind: 'chat' }),
      now
    );

    if (heartbeatEnabled) {
      db.prepare(
        `INSERT INTO timers (id, bot_id, conversation_id, kind, label, payload_json, run_at, interval_sec, status, created_at, fired_at)
         VALUES (?, ?, ?, 'heartbeat', ?, ?, ?, ?, 'scheduled', ?, NULL)`
      ).run(
        newId('tmr'),
        botId,
        convId,
        `Heartbeat ${input.name.trim()}`,
        JSON.stringify({ reason: 'periodic_checkin' }),
        nowIso(heartbeatIntervalSec * 1000),
        heartbeatIntervalSec,
        now
      );
    }
  });

  const bot = getBotById(db, botId)!;
  const conversation = getConversationById(db, convId)!;
  return { bot, conversation };
}

export function updateBot(db: AppDatabase, botId: string, patch: UpdateBotInput): Bot | null {
  const existing = getBotById(db, botId);
  if (!existing) return null;

  const next: Bot = {
    ...existing,
    ...patch,
    name: patch.name !== undefined ? patch.name.trim() : existing.name,
    roleTitle: patch.roleTitle !== undefined ? patch.roleTitle.trim() : existing.roleTitle,
    persona: patch.persona !== undefined ? patch.persona.trim() : existing.persona,
    heartbeatIntervalSec:
      patch.heartbeatIntervalSec !== undefined
        ? Math.max(10, patch.heartbeatIntervalSec)
        : existing.heartbeatIntervalSec,
    maxBotHops:
      patch.maxBotHops !== undefined
        ? Math.max(1, Math.min(5, patch.maxBotHops))
        : existing.maxBotHops,
    rateLimitPerMin:
      patch.rateLimitPerMin !== undefined
        ? Math.max(1, Math.min(60, patch.rateLimitPerMin))
        : existing.rateLimitPerMin,
  };

  db.prepare(`
    UPDATE bots SET
      name = ?, role_title = ?, persona = ?, avatar_variant = ?,
      engine_mode = ?, llm_provider = ?, llm_model = ?,
      heartbeat_enabled = ?, heartbeat_interval_sec = ?,
      max_bot_hops = ?, rate_limit_per_min = ?
    WHERE id = ?
  `).run(
    next.name,
    next.roleTitle,
    next.persona,
    next.avatarVariant,
    next.engineMode,
    next.llmProvider,
    next.llmModel,
    next.heartbeatEnabled ? 1 : 0,
    next.heartbeatIntervalSec,
    next.maxBotHops,
    next.rateLimitPerMin,
    botId
  );

  // Keep 1:1 conversation title synced if renamed
  db.prepare(
    `UPDATE conversations SET title = ?, subtitle = ?
     WHERE type = 'direct' AND id IN (
       SELECT conversation_id FROM conversation_participants WHERE bot_id = ?
     )`
  ).run(next.name, `1:1 • ${next.roleTitle}`, botId);

  return next;
}

export function deleteBot(db: AppDatabase, botId: string): boolean {
  return withTransaction(db, () => {
    const directConvs = db
      .prepare(
        `SELECT c.id FROM conversations c
         JOIN conversation_participants cp ON cp.conversation_id = c.id
         WHERE c.type = 'direct' AND cp.bot_id = ?`
      )
      .all(botId) as Array<{ id: string }>;

    const res = db.prepare('DELETE FROM bots WHERE id = ?').run(botId);
    for (const c of directConvs) {
      db.prepare('DELETE FROM conversations WHERE id = ?').run(c.id);
    }
    return res.changes > 0;
  });
}

export function listConversations(db: AppDatabase): Conversation[] {
  const convRows = db
    .prepare('SELECT id, title, subtitle, type, created_at FROM conversations ORDER BY created_at ASC')
    .all() as Array<{
    id: string;
    title: string;
    subtitle: string;
    type: Conversation['type'];
    created_at: string;
  }>;

  const participantRows = db
    .prepare('SELECT conversation_id, bot_id FROM conversation_participants')
    .all() as Array<{ conversation_id: string; bot_id: string }>;

  const participantsMap = new Map<string, string[]>();
  for (const row of participantRows) {
    const list = participantsMap.get(row.conversation_id) ?? [];
    list.push(row.bot_id);
    participantsMap.set(row.conversation_id, list);
  }

  return convRows.map((row) => ({
    id: row.id,
    title: row.title,
    subtitle: row.subtitle,
    type: row.type,
    participantBotIds: participantsMap.get(row.id) ?? [],
    createdAt: row.created_at,
  }));
}

export function getConversationById(db: AppDatabase, id: string): Conversation | null {
  const conv = db
    .prepare('SELECT id, title, subtitle, type, created_at FROM conversations WHERE id = ?')
    .get(id) as
    | {
        id: string;
        title: string;
        subtitle: string;
        type: Conversation['type'];
        created_at: string;
      }
    | undefined;
  if (!conv) return null;

  const participants = db
    .prepare('SELECT bot_id FROM conversation_participants WHERE conversation_id = ?')
    .all(id) as Array<{ bot_id: string }>;

  return {
    id: conv.id,
    title: conv.title,
    subtitle: conv.subtitle,
    type: conv.type,
    participantBotIds: participants.map((p) => p.bot_id),
    createdAt: conv.created_at,
  };
}

export function getDirectConversationForBot(db: AppDatabase, botId: string): Conversation | null {
  const row = db
    .prepare(
      `SELECT c.id FROM conversations c
       JOIN conversation_participants cp ON cp.conversation_id = c.id
       WHERE c.type = 'direct' AND cp.bot_id = ?
       LIMIT 1`
    )
    .get(botId) as { id: string } | undefined;

  return row ? getConversationById(db, row.id) : null;
}

export function addParticipantToConversation(
  db: AppDatabase,
  conversationId: string,
  botId: string
): void {
  db.prepare(
    'INSERT OR IGNORE INTO conversation_participants (conversation_id, bot_id) VALUES (?, ?)'
  ).run(conversationId, botId);

  const conv = getConversationById(db, conversationId);
  if (conv && conv.type === 'shared_room' && conv.subtitle.startsWith('Sala compartilhada •')) {
    const names = conv.participantBotIds
      .map((id) => getBotById(db, id)?.name)
      .filter((n): n is string => Boolean(n));
    if (names.length > 0) {
      db.prepare('UPDATE conversations SET subtitle = ? WHERE id = ?').run(
        `Sala compartilhada • ${names.join(', ')}`,
        conversationId
      );
    }
  }
}

function resolveValidParticipantBots(db: AppDatabase, participantBotIds: string[]): Bot[] {
  const uniqueIds = Array.from(new Set(participantBotIds.map((id) => id.trim()).filter(Boolean)));
  const bots: Bot[] = [];
  for (const botId of uniqueIds) {
    const bot = getBotById(db, botId);
    if (bot) bots.push(bot);
  }
  return bots;
}

export function createSharedRoom(db: AppDatabase, input: CreateRoomInput): Conversation {
  const title = input.title.trim();
  if (!title) {
    throw new Error('O nome da sala é obrigatório.');
  }

  const bots = resolveValidParticipantBots(db, input.participantBotIds);
  if (bots.length === 0) {
    throw new Error('Selecione pelo menos 1 assistente válido para criar a sala.');
  }

  const now = nowIso();
  const convId = newId('conv_room');
  const subtitle =
    input.subtitle?.trim() || `Sala compartilhada • ${bots.map((b) => b.name).join(', ')}`;

  withTransaction(db, () => {
    db.prepare(
      'INSERT INTO conversations (id, title, subtitle, type, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(convId, title, subtitle, 'shared_room', now);

    const insertPart = db.prepare(
      'INSERT INTO conversation_participants (conversation_id, bot_id) VALUES (?, ?)'
    );
    for (const bot of bots) {
      insertPart.run(convId, bot.id);
    }

    const firstBot = bots[0];
    const mentionHint =
      bots.length > 1
        ? `mencione @${firstBot.name} para direcionar sua mensagem.`
        : `envie uma mensagem para começar.`;

    db.prepare(
      `INSERT INTO messages (id, conversation_id, sender_type, sender_bot_id, sender_name, content, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newId('msg'),
      convId,
      'system',
      null,
      'Sistema',
      `Sala "${title}" criada com ${bots.map((b) => b.name).join(', ')}. Converse livremente ou ${mentionHint}`,
      JSON.stringify({ kind: 'chat' }),
      now
    );
  });

  return getConversationById(db, convId)!;
}

export function updateSharedRoom(
  db: AppDatabase,
  conversationId: string,
  patch: UpdateRoomInput
): Conversation | null {
  const existing = getConversationById(db, conversationId);
  if (!existing || existing.type !== 'shared_room') {
    return null;
  }

  const nextTitle = patch.title !== undefined ? patch.title.trim() : existing.title;
  if (!nextTitle) {
    throw new Error('O nome da sala não pode ficar vazio.');
  }

  let nextBotIds = existing.participantBotIds;
  let validBots: Bot[] | null = null;
  if (patch.participantBotIds !== undefined) {
    validBots = resolveValidParticipantBots(db, patch.participantBotIds);
    if (validBots.length === 0) {
      throw new Error('A sala deve ter pelo menos 1 assistente participante.');
    }
    nextBotIds = validBots.map((b) => b.id);
  }

  let nextSubtitle = existing.subtitle;
  if (patch.subtitle !== undefined) {
    nextSubtitle = patch.subtitle.trim();
  } else if (validBots && existing.subtitle.startsWith('Sala compartilhada •')) {
    nextSubtitle = `Sala compartilhada • ${validBots.map((b) => b.name).join(', ')}`;
  }

  withTransaction(db, () => {
    db.prepare('UPDATE conversations SET title = ?, subtitle = ? WHERE id = ?').run(
      nextTitle,
      nextSubtitle,
      conversationId
    );

    if (patch.participantBotIds !== undefined) {
      db.prepare('DELETE FROM conversation_participants WHERE conversation_id = ?').run(
        conversationId
      );
      const insertPart = db.prepare(
        'INSERT INTO conversation_participants (conversation_id, bot_id) VALUES (?, ?)'
      );
      for (const botId of nextBotIds) {
        insertPart.run(conversationId, botId);
      }
    }
  });

  return getConversationById(db, conversationId);
}

export function deleteSharedRoom(db: AppDatabase, conversationId: string): boolean {
  const res = db
    .prepare(`DELETE FROM conversations WHERE id = ? AND type = 'shared_room'`)
    .run(conversationId);
  return res.changes > 0;
}

export function listAllMessages(db: AppDatabase, limit = 300): Message[] {
  const rows = db
    .prepare(
      `SELECT id, conversation_id, sender_type, sender_bot_id, sender_name, content, metadata_json, created_at
       FROM messages
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(limit) as Array<{
    id: string;
    conversation_id: string;
    sender_type: MessageSenderType;
    sender_bot_id: string | null;
    sender_name: string;
    content: string;
    metadata_json: string | null;
    created_at: string;
  }>;

  return rows.reverse().map((row) => ({
    id: row.id,
    conversationId: row.conversation_id,
    senderType: row.sender_type,
    senderBotId: row.sender_bot_id,
    senderName: row.sender_name,
    content: row.content,
    metadata: row.metadata_json ? (JSON.parse(row.metadata_json) as MessageMetadata) : null,
    createdAt: row.created_at,
  }));
}

export function insertMessage(
  db: AppDatabase,
  input: {
    conversationId: string;
    senderType: MessageSenderType;
    senderBotId?: string | null;
    senderName: string;
    content: string;
    metadata?: MessageMetadata | null;
  }
): Message {
  const msg: Message = {
    id: newId('msg'),
    conversationId: input.conversationId,
    senderType: input.senderType,
    senderBotId: input.senderBotId ?? null,
    senderName: input.senderName,
    content: input.content,
    metadata: input.metadata ?? null,
    createdAt: nowIso(),
  };

  db.prepare(
    `INSERT INTO messages (id, conversation_id, sender_type, sender_bot_id, sender_name, content, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    msg.id,
    msg.conversationId,
    msg.senderType,
    msg.senderBotId,
    msg.senderName,
    msg.content,
    msg.metadata ? JSON.stringify(msg.metadata) : null,
    msg.createdAt
  );

  return msg;
}
