import type { EventType, EventboxItem, EventboxStatus } from '@always-on/shared';
import type { AppDatabase } from '../db/connection.js';
import { withTransaction } from '../db/connection.js';
import { newId, nowIso } from '../utils/id.js';

interface EventboxRow {
  id: string;
  idempotency_key: string;
  correlation_id: string;
  conversation_id: string;
  bot_id: string;
  event_type: EventType;
  payload_json: string;
  status: EventboxStatus;
  attempts: number;
  max_attempts: number;
  next_attempt_at: string;
  locked_by: string | null;
  locked_until: string | null;
  hop_depth: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

function mapEvent(row: EventboxRow): EventboxItem {
  return {
    id: row.id,
    idempotencyKey: row.idempotency_key,
    correlationId: row.correlation_id,
    conversationId: row.conversation_id,
    botId: row.bot_id,
    eventType: row.event_type,
    payload: JSON.parse(row.payload_json) as Record<string, unknown>,
    status: row.status,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    nextAttemptAt: row.next_attempt_at,
    lockedBy: row.locked_by,
    lockedUntil: row.locked_until,
    hopDepth: row.hop_depth,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function enqueueEvent(
  db: AppDatabase,
  input: {
    idempotencyKey: string;
    correlationId: string;
    conversationId: string;
    botId: string;
    eventType: EventType;
    payload: Record<string, unknown>;
    hopDepth?: number;
    maxAttempts?: number;
  }
): { duplicate: boolean; event: EventboxItem } {
  const existing = db
    .prepare('SELECT * FROM eventbox WHERE idempotency_key = ?')
    .get(input.idempotencyKey) as EventboxRow | undefined;

  if (existing) {
    return { duplicate: true, event: mapEvent(existing) };
  }

  const now = nowIso();
  const item: EventboxItem = {
    id: newId('evt'),
    idempotencyKey: input.idempotencyKey,
    correlationId: input.correlationId,
    conversationId: input.conversationId,
    botId: input.botId,
    eventType: input.eventType,
    payload: input.payload,
    status: 'pending',
    attempts: 0,
    maxAttempts: input.maxAttempts ?? 3,
    nextAttemptAt: now,
    lockedBy: null,
    lockedUntil: null,
    hopDepth: input.hopDepth ?? 0,
    lastError: null,
    createdAt: now,
    updatedAt: now,
  };

  db.prepare(`
    INSERT INTO eventbox (
      id, idempotency_key, correlation_id, conversation_id, bot_id, event_type,
      payload_json, status, attempts, max_attempts, next_attempt_at,
      locked_by, locked_until, hop_depth, last_error, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    item.id,
    item.idempotencyKey,
    item.correlationId,
    item.conversationId,
    item.botId,
    item.eventType,
    JSON.stringify(item.payload),
    item.status,
    item.attempts,
    item.maxAttempts,
    item.nextAttemptAt,
    item.lockedBy,
    item.lockedUntil,
    item.hopDepth,
    item.lastError,
    item.createdAt,
    item.updatedAt
  );

  return { duplicate: false, event: item };
}

export function claimNextEvent(db: AppDatabase, workerId: string): EventboxItem | null {
  return withTransaction(db, () => {
    const now = nowIso();
    const lockUntil = nowIso(30_000);

    // Reclaim expired leases first
    db.prepare(`
      UPDATE eventbox
      SET status = 'pending', locked_by = NULL, locked_until = NULL, updated_at = ?
      WHERE status = 'processing' AND locked_until IS NOT NULL AND locked_until <= ?
    `).run(now, now);

    // Select oldest ready event whose (bot_id, conversation_id) does NOT already have an active processing lock
    const candidate = db
      .prepare(`
        SELECT e.*
        FROM eventbox e
        WHERE e.status IN ('pending', 'failed')
          AND e.next_attempt_at <= ?
          AND NOT EXISTS (
            SELECT 1 FROM eventbox active
            WHERE active.bot_id = e.bot_id
              AND active.conversation_id = e.conversation_id
              AND active.status = 'processing'
              AND active.locked_until > ?
          )
        ORDER BY e.created_at ASC
        LIMIT 1
      `)
      .get(now, now) as EventboxRow | undefined;

    if (!candidate) return null;

    db.prepare(`
      UPDATE eventbox
      SET status = 'processing',
          attempts = attempts + 1,
          locked_by = ?,
          locked_until = ?,
          updated_at = ?
      WHERE id = ?
    `).run(workerId, lockUntil, now, candidate.id);

    const claimed = db
      .prepare('SELECT * FROM eventbox WHERE id = ?')
      .get(candidate.id) as unknown as EventboxRow;

    return mapEvent(claimed);
  });
}

export function markEventDone(db: AppDatabase, eventId: string): void {
  const now = nowIso();
  db.prepare(`
    UPDATE eventbox
    SET status = 'done', locked_by = NULL, locked_until = NULL, last_error = NULL, updated_at = ?
    WHERE id = ?
  `).run(now, eventId);
}

export function markEventRetryOrDeadLetter(
  db: AppDatabase,
  eventId: string,
  errorMessage: string
): EventboxItem | null {
  const row = db
    .prepare('SELECT * FROM eventbox WHERE id = ?')
    .get(eventId) as EventboxRow | undefined;
  if (!row) return null;

  const now = nowIso();
  const exhausted = row.attempts >= row.max_attempts;
  const nextStatus: EventboxStatus = exhausted ? 'dead_letter' : 'failed';
  const backoffMs = Math.min(16_000, Math.pow(2, row.attempts) * 1000);
  const nextAttemptAt = exhausted ? now : nowIso(backoffMs);

  db.prepare(`
    UPDATE eventbox
    SET status = ?,
        next_attempt_at = ?,
        locked_by = NULL,
        locked_until = NULL,
        last_error = ?,
        updated_at = ?
    WHERE id = ?
  `).run(nextStatus, nextAttemptAt, errorMessage, now, eventId);

  const updated = db
    .prepare('SELECT * FROM eventbox WHERE id = ?')
    .get(eventId) as unknown as EventboxRow;
  return mapEvent(updated);
}

export function listEventbox(db: AppDatabase, limit = 100): EventboxItem[] {
  const rows = db
    .prepare('SELECT * FROM eventbox ORDER BY created_at DESC LIMIT ?')
    .all(limit) as unknown as EventboxRow[];
  return rows.map(mapEvent);
}
