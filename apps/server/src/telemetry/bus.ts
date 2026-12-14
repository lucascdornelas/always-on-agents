import { EventEmitter } from 'node:events';
import type { ArchNode, TraceEvent, TraceLevel } from '@always-on/shared';
import type { AppDatabase } from '../db/connection.js';
import { newId, nowIso } from '../utils/id.js';

export interface EmitTraceInput {
  correlationId: string;
  botId?: string | null;
  conversationId?: string | null;
  fromNode: ArchNode | 'user' | 'external' | 'chat';
  toNode: ArchNode | 'chat';
  action: string;
  level?: TraceLevel;
  summary: string;
  latencyMs?: number | null;
  details?: Record<string, unknown> | null;
}

export interface TelemetryBus {
  emitTrace(db: AppDatabase, input: EmitTraceInput): TraceEvent;
  listTraces(db: AppDatabase, limit?: number): TraceEvent[];
  notifyStateChange(): void;
  onTrace(listener: (trace: TraceEvent) => void): () => void;
  onStateChange(listener: () => void): () => void;
}

export function createTelemetryBus(): TelemetryBus {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(100);
  let notifyTimer: NodeJS.Timeout | null = null;

  function notifyStateChange(): void {
    if (notifyTimer) return;
    notifyTimer = setTimeout(() => {
      notifyTimer = null;
      emitter.emit('snapshot');
    }, 35);
  }

  return {
    emitTrace(db, input) {
      const trace: TraceEvent = {
        id: newId('tr'),
        correlationId: input.correlationId,
        botId: input.botId ?? null,
        conversationId: input.conversationId ?? null,
        fromNode: input.fromNode,
        toNode: input.toNode,
        action: input.action,
        level: input.level ?? 'info',
        summary: input.summary,
        latencyMs: input.latencyMs ?? null,
        details: input.details ?? null,
        createdAt: nowIso(),
      };

      db.prepare(`
        INSERT INTO traces (
          id, correlation_id, bot_id, conversation_id, from_node, to_node,
          action, level, summary, latency_ms, details_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        trace.id,
        trace.correlationId,
        trace.botId,
        trace.conversationId,
        trace.fromNode,
        trace.toNode,
        trace.action,
        trace.level,
        trace.summary,
        trace.latencyMs,
        trace.details ? JSON.stringify(trace.details) : null,
        trace.createdAt
      );

      // Keep recent 300 rows so SQLite stays nimble during long demos
      db.exec(`
        DELETE FROM traces
        WHERE id NOT IN (
          SELECT id FROM traces ORDER BY created_at DESC LIMIT 300
        )
      `);

      emitter.emit('trace', trace);
      notifyStateChange();
      return trace;
    },

    listTraces(db, limit = 120) {
      const rows = db
        .prepare(
          `SELECT id, correlation_id, bot_id, conversation_id, from_node, to_node,
                  action, level, summary, latency_ms, details_json, created_at
           FROM traces
           ORDER BY created_at DESC
           LIMIT ?`
        )
        .all(limit) as Array<{
        id: string;
        correlation_id: string;
        bot_id: string | null;
        conversation_id: string | null;
        from_node: TraceEvent['fromNode'];
        to_node: TraceEvent['toNode'];
        action: string;
        level: TraceLevel;
        summary: string;
        latency_ms: number | null;
        details_json: string | null;
        created_at: string;
      }>;

      return rows.map((row) => ({
        id: row.id,
        correlationId: row.correlation_id,
        botId: row.bot_id,
        conversationId: row.conversation_id,
        fromNode: row.from_node,
        toNode: row.to_node,
        action: row.action,
        level: row.level,
        summary: row.summary,
        latencyMs: row.latency_ms,
        details: row.details_json ? (JSON.parse(row.details_json) as Record<string, unknown>) : null,
        createdAt: row.created_at,
      }));
    },

    notifyStateChange,

    onTrace(listener) {
      emitter.on('trace', listener);
      return () => emitter.off('trace', listener);
    },

    onStateChange(listener) {
      emitter.on('snapshot', listener);
      return () => emitter.off('snapshot', listener);
    },
  };
}
