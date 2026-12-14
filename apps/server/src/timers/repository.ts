import type { TimerItem, TimerKind, TimerStatus } from '@always-on/shared';
import type { AppDatabase } from '../db/connection.js';
import { newId, nowIso } from '../utils/id.js';

interface TimerRow {
  id: string;
  bot_id: string;
  conversation_id: string;
  kind: TimerKind;
  label: string;
  payload_json: string;
  run_at: string;
  interval_sec: number | null;
  status: TimerStatus;
  created_at: string;
  fired_at: string | null;
}

function mapTimer(row: TimerRow): TimerItem {
  return {
    id: row.id,
    botId: row.bot_id,
    conversationId: row.conversation_id,
    kind: row.kind,
    label: row.label,
    payload: JSON.parse(row.payload_json) as Record<string, unknown>,
    runAt: row.run_at,
    intervalSec: row.interval_sec,
    status: row.status,
    createdAt: row.created_at,
    firedAt: row.fired_at,
  };
}

export function scheduleTimer(
  db: AppDatabase,
  input: {
    botId: string;
    conversationId: string;
    kind: TimerKind;
    label: string;
    delaySec: number;
    intervalSec?: number | null;
    payload?: Record<string, unknown>;
  }
): TimerItem {
  const now = nowIso();
  const safeDelay = Math.max(1, Math.round(input.delaySec));
  const timer: TimerItem = {
    id: newId('tmr'),
    botId: input.botId,
    conversationId: input.conversationId,
    kind: input.kind,
    label: input.label.trim() || 'Lembrete agendado',
    payload: input.payload ?? {},
    runAt: nowIso(safeDelay * 1000),
    intervalSec: input.kind === 'heartbeat' ? Math.max(10, input.intervalSec ?? safeDelay) : null,
    status: 'scheduled',
    createdAt: now,
    firedAt: null,
  };

  db.prepare(`
    INSERT INTO timers (
      id, bot_id, conversation_id, kind, label, payload_json,
      run_at, interval_sec, status, created_at, fired_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    timer.id,
    timer.botId,
    timer.conversationId,
    timer.kind,
    timer.label,
    JSON.stringify(timer.payload),
    timer.runAt,
    timer.intervalSec,
    timer.status,
    timer.createdAt,
    null
  );

  return timer;
}

export function getTimerById(db: AppDatabase, id: string): TimerItem | null {
  const row = db.prepare('SELECT * FROM timers WHERE id = ?').get(id) as TimerRow | undefined;
  return row ? mapTimer(row) : null;
}

export function cancelTimer(db: AppDatabase, id: string): TimerItem | null {
  const current = getTimerById(db, id);
  if (!current || current.status !== 'scheduled') return null;

  db.prepare(`UPDATE timers SET status = 'cancelled' WHERE id = ?`).run(id);
  return getTimerById(db, id);
}

export function cancelTimersMatching(
  db: AppDatabase,
  botId: string,
  queryOrId?: string
): TimerItem | null {
  const target = queryOrId
    ? ((db
        .prepare(
          `SELECT * FROM timers WHERE bot_id = ? AND status = 'scheduled' AND (id = ? OR lower(label) LIKE lower(?))
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(botId, queryOrId, `%${queryOrId}%`) as TimerRow | undefined))
    : ((db
        .prepare(
          `SELECT * FROM timers WHERE bot_id = ? AND status = 'scheduled' AND kind = 'one_shot'
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(botId) as TimerRow | undefined));

  if (!target) return null;
  db.prepare(`UPDATE timers SET status = 'cancelled' WHERE id = ?`).run(target.id);
  return getTimerById(db, target.id);
}

export function markTimerDueNow(db: AppDatabase, id: string): TimerItem | null {
  const current = getTimerById(db, id);
  if (!current || current.status !== 'scheduled') return null;

  db.prepare(`UPDATE timers SET run_at = ? WHERE id = ?`).run(nowIso(-1000), id);
  return getTimerById(db, id);
}

export function claimDueTimers(db: AppDatabase): TimerItem[] {
  const now = nowIso();
  const rows = db
    .prepare(
      `SELECT * FROM timers WHERE status = 'scheduled' AND run_at <= ? ORDER BY run_at ASC`
    )
    .all(now) as unknown as TimerRow[];

  const claimed: TimerItem[] = [];
  for (const row of rows) {
    const res = db
      .prepare(`UPDATE timers SET status = 'fired', fired_at = ? WHERE id = ? AND status = 'scheduled'`)
      .run(now, row.id);
    if (res.changes > 0) {
      const fired = mapTimer({ ...row, status: 'fired', fired_at: now });
      claimed.push(fired);

      if (row.kind === 'heartbeat' && row.interval_sec) {
        // Reschedule recurring heartbeat only if bot still has heartbeat enabled
        const bot = db
          .prepare('SELECT heartbeat_enabled, heartbeat_interval_sec FROM bots WHERE id = ?')
          .get(row.bot_id) as
          | { heartbeat_enabled: number; heartbeat_interval_sec: number }
          | undefined;
        if (bot?.heartbeat_enabled) {
          scheduleTimer(db, {
            botId: row.bot_id,
            conversationId: row.conversation_id,
            kind: 'heartbeat',
            label: row.label,
            delaySec: bot.heartbeat_interval_sec,
            intervalSec: bot.heartbeat_interval_sec,
            payload: JSON.parse(row.payload_json) as Record<string, unknown>,
          });
        }
      }
    }
  }

  return claimed;
}

export function syncBotHeartbeatTimer(
  db: AppDatabase,
  botId: string,
  conversationId: string,
  botName: string,
  enabled: boolean,
  intervalSec: number
): void {
  const safeInterval = Math.max(10, Math.round(intervalSec));
  db.prepare(
    `UPDATE bots SET heartbeat_enabled = ?, heartbeat_interval_sec = ? WHERE id = ?`
  ).run(enabled ? 1 : 0, safeInterval, botId);

  // Cancel any existing scheduled heartbeat timers for this bot
  db.prepare(
    `UPDATE timers SET status = 'cancelled' WHERE bot_id = ? AND kind = 'heartbeat' AND status = 'scheduled'`
  ).run(botId);

  if (enabled) {
    scheduleTimer(db, {
      botId,
      conversationId,
      kind: 'heartbeat',
      label: `Heartbeat ${botName}`,
      delaySec: safeInterval,
      intervalSec: safeInterval,
      payload: { reason: 'periodic_checkin' },
    });
  }
}

export function listTimers(db: AppDatabase, limit = 100): TimerItem[] {
  const rows = db
    .prepare('SELECT * FROM timers ORDER BY created_at DESC LIMIT ?')
    .all(limit) as unknown as TimerRow[];
  return rows.map(mapTimer);
}
