import type { AppDatabase } from './connection.js';

export function initSchema(db: AppDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS bots (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role_title TEXT NOT NULL,
      persona TEXT NOT NULL,
      avatar_variant TEXT NOT NULL DEFAULT 'brand',
      engine_mode TEXT NOT NULL DEFAULT 'simulator',
      llm_provider TEXT NOT NULL DEFAULT 'openai',
      llm_model TEXT NOT NULL DEFAULT 'gpt-4o-mini',
      heartbeat_enabled INTEGER NOT NULL DEFAULT 0,
      heartbeat_interval_sec INTEGER NOT NULL DEFAULT 45,
      max_bot_hops INTEGER NOT NULL DEFAULT 2,
      rate_limit_per_min INTEGER NOT NULL DEFAULT 12,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversation_participants (
      conversation_id TEXT NOT NULL,
      bot_id TEXT NOT NULL,
      PRIMARY KEY (conversation_id, bot_id),
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      sender_type TEXT NOT NULL,
      sender_bot_id TEXT,
      sender_name TEXT NOT NULL,
      content TEXT NOT NULL,
      metadata_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS eventbox (
      id TEXT PRIMARY KEY,
      idempotency_key TEXT NOT NULL UNIQUE,
      correlation_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      bot_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      next_attempt_at TEXT NOT NULL,
      locked_by TEXT,
      locked_until TEXT,
      hop_depth INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS outbox (
      id TEXT PRIMARY KEY,
      correlation_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      bot_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      hop_depth INTEGER NOT NULL DEFAULT 0,
      credential_key TEXT,
      delivery_result_json TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL,
      conversation_id TEXT,
      scope TEXT NOT NULL,
      kind TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS timers (
      id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      label TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      run_at TEXT NOT NULL,
      interval_sec INTEGER,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      fired_at TEXT,
      FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bot_permissions (
      bot_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      policy TEXT NOT NULL,
      PRIMARY KEY (bot_id, tool_name),
      FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bot_credentials (
      id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL,
      key_name TEXT NOT NULL,
      secret_value TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE (bot_id, key_name),
      FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS traces (
      id TEXT PRIMARY KEY,
      correlation_id TEXT NOT NULL,
      bot_id TEXT,
      conversation_id TEXT,
      from_node TEXT NOT NULL,
      to_node TEXT NOT NULL,
      action TEXT NOT NULL,
      level TEXT NOT NULL,
      summary TEXT NOT NULL,
      latency_ms INTEGER,
      details_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_eventbox_status_next ON eventbox(status, next_attempt_at);
    CREATE INDEX IF NOT EXISTS idx_eventbox_lock ON eventbox(bot_id, conversation_id, status, locked_until);
    CREATE INDEX IF NOT EXISTS idx_outbox_status_created ON outbox(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_timers_status_run_at ON timers(status, run_at);
    CREATE INDEX IF NOT EXISTS idx_traces_created_desc ON traces(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON messages(conversation_id, created_at);
  `);
}
