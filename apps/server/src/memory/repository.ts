import type {
  MemoryItem,
  MemoryKind,
  MemoryScope,
  Message,
  MessageMetadata,
} from '@always-on/shared';
import type { AppDatabase } from '../db/connection.js';
import { newId, nowIso } from '../utils/id.js';

interface MemoryRow {
  id: string;
  bot_id: string;
  conversation_id: string | null;
  scope: MemoryScope;
  kind: MemoryKind;
  content: string;
  created_at: string;
  updated_at: string;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  sender_type: Message['senderType'];
  sender_bot_id: string | null;
  sender_name: string;
  content: string;
  metadata_json: string | null;
  created_at: string;
}

function mapMemory(row: MemoryRow): MemoryItem {
  return {
    id: row.id,
    botId: row.bot_id,
    conversationId: row.conversation_id,
    scope: row.scope,
    kind: row.kind,
    content: row.content,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getShortTermMessages(
  db: AppDatabase,
  conversationId: string,
  limit = 14
): Message[] {
  const rows = db
    .prepare(
      `SELECT id, conversation_id, sender_type, sender_bot_id, sender_name, content, metadata_json, created_at
       FROM messages
       WHERE conversation_id = ?
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(conversationId, limit) as unknown as MessageRow[];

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

export function listMemories(db: AppDatabase, botId?: string): MemoryItem[] {
  const rows = botId
    ? (db
        .prepare(
          `SELECT id, bot_id, conversation_id, scope, kind, content, created_at, updated_at
           FROM memories WHERE bot_id = ? ORDER BY updated_at DESC`
        )
        .all(botId) as unknown as MemoryRow[])
    : (db
        .prepare(
          `SELECT id, bot_id, conversation_id, scope, kind, content, created_at, updated_at
           FROM memories ORDER BY updated_at DESC`
        )
        .all() as unknown as MemoryRow[]);

  return rows.map(mapMemory);
}

export function getRelevantMemories(
  db: AppDatabase,
  botId: string,
  conversationId: string,
  limit = 12
): MemoryItem[] {
  const rows = db
    .prepare(
      `SELECT id, bot_id, conversation_id, scope, kind, content, created_at, updated_at
       FROM memories
       WHERE bot_id = ? AND (scope = 'global' OR conversation_id = ?)
       ORDER BY updated_at DESC
       LIMIT ?`
    )
    .all(botId, conversationId, limit) as unknown as MemoryRow[];

  return rows.map(mapMemory);
}

export function saveMemory(
  db: AppDatabase,
  input: {
    botId: string;
    conversationId?: string | null;
    scope?: MemoryScope;
    kind?: MemoryKind;
    content: string;
  }
): MemoryItem {
  const now = nowIso();
  const scope: MemoryScope = input.scope ?? 'global';
  const kind: MemoryKind = input.kind ?? 'fact';
  const conversationId = scope === 'conversation' ? (input.conversationId ?? null) : null;
  const trimmed = input.content.trim();

  // Avoid duplicate identical memory content for same bot + scope
  const existing = db
    .prepare(
      `SELECT id, bot_id, conversation_id, scope, kind, content, created_at, updated_at
       FROM memories
       WHERE bot_id = ? AND scope = ? AND lower(content) = lower(?)
       LIMIT 1`
    )
    .get(input.botId, scope, trimmed) as MemoryRow | undefined;

  if (existing) {
    db.prepare('UPDATE memories SET kind = ?, updated_at = ? WHERE id = ?').run(
      kind,
      now,
      existing.id
    );
    return mapMemory({ ...existing, kind, updated_at: now });
  }

  const item: MemoryItem = {
    id: newId('mem'),
    botId: input.botId,
    conversationId,
    scope,
    kind,
    content: trimmed,
    createdAt: now,
    updatedAt: now,
  };

  db.prepare(
    `INSERT INTO memories (id, bot_id, conversation_id, scope, kind, content, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    item.id,
    item.botId,
    item.conversationId,
    item.scope,
    item.kind,
    item.content,
    item.createdAt,
    item.updatedAt
  );

  return item;
}

export function updateMemory(
  db: AppDatabase,
  id: string,
  patch: { content?: string; kind?: MemoryKind; scope?: MemoryScope }
): MemoryItem | null {
  const current = db
    .prepare(
      `SELECT id, bot_id, conversation_id, scope, kind, content, created_at, updated_at
       FROM memories WHERE id = ?`
    )
    .get(id) as MemoryRow | undefined;

  if (!current) return null;

  const updatedAt = nowIso();
  const nextContent = patch.content !== undefined ? patch.content.trim() : current.content;
  const nextKind = patch.kind ?? current.kind;
  const nextScope = patch.scope ?? current.scope;

  db.prepare(
    `UPDATE memories SET content = ?, kind = ?, scope = ?, updated_at = ? WHERE id = ?`
  ).run(nextContent, nextKind, nextScope, updatedAt, id);

  return mapMemory({
    ...current,
    content: nextContent,
    kind: nextKind,
    scope: nextScope,
    updated_at: updatedAt,
  });
}

export function forgetMemoryByMatch(
  db: AppDatabase,
  botId: string,
  queryOrId: string
): MemoryItem | null {
  const byId = db
    .prepare(
      `SELECT id, bot_id, conversation_id, scope, kind, content, created_at, updated_at
       FROM memories WHERE bot_id = ? AND id = ?`
    )
    .get(botId, queryOrId) as MemoryRow | undefined;

  const target =
    byId ??
    (db
      .prepare(
        `SELECT id, bot_id, conversation_id, scope, kind, content, created_at, updated_at
         FROM memories
         WHERE bot_id = ? AND lower(content) LIKE lower(?)
         ORDER BY updated_at DESC
         LIMIT 1`
      )
      .get(botId, `%${queryOrId.trim()}%`) as MemoryRow | undefined);

  if (!target) return null;

  db.prepare('DELETE FROM memories WHERE id = ?').run(target.id);
  return mapMemory(target);
}

export function deleteMemory(db: AppDatabase, id: string): boolean {
  const res = db.prepare('DELETE FROM memories WHERE id = ?').run(id);
  return res.changes > 0;
}
