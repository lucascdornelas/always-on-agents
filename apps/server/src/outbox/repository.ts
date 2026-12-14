import type { OutboxItem, OutboxStatus, ToolName } from '@always-on/shared';
import type { AppDatabase } from '../db/connection.js';
import { withTransaction } from '../db/connection.js';
import { newId, nowIso } from '../utils/id.js';

interface OutboxRow {
  id: string;
  correlation_id: string;
  conversation_id: string;
  bot_id: string;
  tool_name: ToolName;
  payload_json: string;
  status: OutboxStatus;
  attempts: number;
  hop_depth: number;
  credential_key: string | null;
  delivery_result_json: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

function mapOutbox(row: OutboxRow): OutboxItem {
  return {
    id: row.id,
    correlationId: row.correlation_id,
    conversationId: row.conversation_id,
    botId: row.bot_id,
    toolName: row.tool_name,
    payload: JSON.parse(row.payload_json) as Record<string, unknown>,
    status: row.status,
    attempts: row.attempts,
    hopDepth: row.hop_depth,
    credentialKey: row.credential_key,
    deliveryResult: row.delivery_result_json
      ? (JSON.parse(row.delivery_result_json) as Record<string, unknown>)
      : null,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function enqueueOutbox(
  db: AppDatabase,
  input: {
    correlationId: string;
    conversationId: string;
    botId: string;
    toolName: ToolName;
    payload: Record<string, unknown>;
    requiresApproval: boolean;
    hopDepth?: number;
    credentialKey?: string | null;
  }
): OutboxItem {
  const now = nowIso();
  const item: OutboxItem = {
    id: newId('out'),
    correlationId: input.correlationId,
    conversationId: input.conversationId,
    botId: input.botId,
    toolName: input.toolName,
    payload: input.payload,
    status: input.requiresApproval ? 'awaiting_approval' : 'pending',
    attempts: 0,
    hopDepth: input.hopDepth ?? 0,
    credentialKey: input.credentialKey ?? null,
    deliveryResult: null,
    lastError: null,
    createdAt: now,
    updatedAt: now,
  };

  db.prepare(`
    INSERT INTO outbox (
      id, correlation_id, conversation_id, bot_id, tool_name, payload_json,
      status, attempts, hop_depth, credential_key, delivery_result_json,
      last_error, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    item.id,
    item.correlationId,
    item.conversationId,
    item.botId,
    item.toolName,
    JSON.stringify(item.payload),
    item.status,
    item.attempts,
    item.hopDepth,
    item.credentialKey,
    null,
    null,
    item.createdAt,
    item.updatedAt
  );

  return item;
}

export function getOutboxById(db: AppDatabase, id: string): OutboxItem | null {
  const row = db.prepare('SELECT * FROM outbox WHERE id = ?').get(id) as OutboxRow | undefined;
  return row ? mapOutbox(row) : null;
}

export function claimNextOutboxItem(db: AppDatabase): OutboxItem | null {
  return withTransaction(db, () => {
    const candidate = db
      .prepare(
        `SELECT * FROM outbox WHERE status = 'pending' ORDER BY created_at ASC LIMIT 1`
      )
      .get() as OutboxRow | undefined;

    if (!candidate) return null;

    const now = nowIso();
    db.prepare(
      `UPDATE outbox SET status = 'delivering', attempts = attempts + 1, updated_at = ? WHERE id = ?`
    ).run(now, candidate.id);

    const updated = db
      .prepare('SELECT * FROM outbox WHERE id = ?')
      .get(candidate.id) as unknown as OutboxRow;
    return mapOutbox(updated);
  });
}

export function markOutboxDelivered(
  db: AppDatabase,
  id: string,
  deliveryResult: Record<string, unknown>
): OutboxItem | null {
  const now = nowIso();
  db.prepare(
    `UPDATE outbox SET status = 'delivered', delivery_result_json = ?, last_error = NULL, updated_at = ? WHERE id = ?`
  ).run(JSON.stringify(deliveryResult), now, id);
  return getOutboxById(db, id);
}

export function markOutboxFailed(
  db: AppDatabase,
  id: string,
  errorMessage: string
): OutboxItem | null {
  const now = nowIso();
  db.prepare(
    `UPDATE outbox SET status = 'failed', last_error = ?, updated_at = ? WHERE id = ?`
  ).run(errorMessage, now, id);
  return getOutboxById(db, id);
}

export function approveOutboxItem(db: AppDatabase, id: string): OutboxItem | null {
  const current = getOutboxById(db, id);
  if (!current || current.status !== 'awaiting_approval') return null;

  db.prepare(`UPDATE outbox SET status = 'pending', updated_at = ? WHERE id = ?`).run(
    nowIso(),
    id
  );
  return getOutboxById(db, id);
}

export function rejectOutboxItem(db: AppDatabase, id: string): OutboxItem | null {
  const current = getOutboxById(db, id);
  if (!current || current.status !== 'awaiting_approval') return null;

  db.prepare(
    `UPDATE outbox SET status = 'rejected', last_error = 'Rejeitado pelo operador humano', updated_at = ? WHERE id = ?`
  ).run(nowIso(), id);
  return getOutboxById(db, id);
}

export function retryOutboxItem(db: AppDatabase, id: string): OutboxItem | null {
  const current = getOutboxById(db, id);
  if (!current || current.status !== 'failed') return null;

  db.prepare(
    `UPDATE outbox SET status = 'pending', last_error = NULL, updated_at = ? WHERE id = ?`
  ).run(nowIso(), id);
  return getOutboxById(db, id);
}

export function listOutbox(db: AppDatabase, limit = 100): OutboxItem[] {
  const rows = db
    .prepare('SELECT * FROM outbox ORDER BY created_at DESC LIMIT ?')
    .all(limit) as unknown as OutboxRow[];
  return rows.map(mapOutbox);
}
