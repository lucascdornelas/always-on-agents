import {
  TOOL_NAMES,
  type BotCredentialSummary,
  type BotPermission,
  type PermissionPolicy,
  type ToolName,
} from '@always-on/shared';
import type { AppDatabase } from '../db/connection.js';
import { newId, nowIso } from '../utils/id.js';

export function maskSecret(secret: string): string {
  const clean = secret.trim();
  if (clean.length <= 4) {
    return '••••';
  }
  if (clean.length <= 8) {
    return `${clean.slice(0, 2)}••••${clean.slice(-2)}`;
  }
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export function listAllPermissions(db: AppDatabase): BotPermission[] {
  const rows = db
    .prepare('SELECT bot_id, tool_name, policy FROM bot_permissions ORDER BY bot_id, tool_name')
    .all() as Array<{ bot_id: string; tool_name: ToolName; policy: PermissionPolicy }>;

  return rows.map((row) => ({
    botId: row.bot_id,
    toolName: row.tool_name,
    policy: row.policy,
  }));
}

export function getBotPermissions(db: AppDatabase, botId: string): BotPermission[] {
  const rows = db
    .prepare('SELECT bot_id, tool_name, policy FROM bot_permissions WHERE bot_id = ?')
    .all(botId) as Array<{ bot_id: string; tool_name: ToolName; policy: PermissionPolicy }>;

  const map = new Map<ToolName, PermissionPolicy>();
  for (const r of rows) {
    map.set(r.tool_name, r.policy);
  }

  return TOOL_NAMES.map((toolName) => ({
    botId,
    toolName,
    policy: map.get(toolName) ?? 'allow',
  }));
}

export function setBotPermission(
  db: AppDatabase,
  botId: string,
  toolName: ToolName,
  policy: PermissionPolicy
): BotPermission {
  db.prepare(
    `INSERT INTO bot_permissions (bot_id, tool_name, policy)
     VALUES (?, ?, ?)
     ON CONFLICT (bot_id, tool_name) DO UPDATE SET policy = excluded.policy`
  ).run(botId, toolName, policy);

  return { botId, toolName, policy };
}

export function checkToolPermission(
  db: AppDatabase,
  botId: string,
  toolName: ToolName
): { allowed: boolean; decision: PermissionPolicy; reason: string } {
  const row = db
    .prepare('SELECT policy FROM bot_permissions WHERE bot_id = ? AND tool_name = ?')
    .get(botId, toolName) as { policy: PermissionPolicy } | undefined;

  const decision: PermissionPolicy = row?.policy ?? 'allow';

  if (decision === 'deny') {
    return {
      allowed: false,
      decision: 'deny',
      reason: `Política de segurança bloqueou a tool '${toolName}' (Deny).`,
    };
  }

  if (decision === 'require_approval') {
    return {
      allowed: true,
      decision: 'require_approval',
      reason: `Tool '${toolName}' requer aprovação humana no Outbox antes do envio.`,
    };
  }

  return {
    allowed: true,
    decision: 'allow',
    reason: `Tool '${toolName}' autorizada pela política do bot.`,
  };
}

export function checkRateLimit(
  db: AppDatabase,
  botId: string
): { ok: boolean; recentCount: number; limit: number } {
  const bot = db
    .prepare('SELECT rate_limit_per_min FROM bots WHERE id = ?')
    .get(botId) as { rate_limit_per_min: number } | undefined;

  const limit = bot?.rate_limit_per_min ?? 12;
  const oneMinuteAgo = nowIso(-60_000);

  const row = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM outbox
       WHERE bot_id = ? AND created_at >= ? AND status != 'rejected'`
    )
    .get(botId, oneMinuteAgo) as { cnt: number };

  return {
    ok: row.cnt < limit,
    recentCount: row.cnt,
    limit,
  };
}

export function listCredentialsSummary(
  db: AppDatabase,
  botId?: string
): BotCredentialSummary[] {
  const rows = botId
    ? (db
        .prepare(
          `SELECT id, bot_id, key_name, secret_value, description, created_at
           FROM bot_credentials WHERE bot_id = ? ORDER BY key_name`
        )
        .all(botId) as Array<{
        id: string;
        bot_id: string;
        key_name: string;
        secret_value: string;
        description: string;
        created_at: string;
      }>)
    : (db
        .prepare(
          `SELECT id, bot_id, key_name, secret_value, description, created_at
           FROM bot_credentials ORDER BY bot_id, key_name`
        )
        .all() as Array<{
        id: string;
        bot_id: string;
        key_name: string;
        secret_value: string;
        description: string;
        created_at: string;
      }>);

  return rows.map((row) => ({
    id: row.id,
    botId: row.bot_id,
    keyName: row.key_name,
    maskedValue: maskSecret(row.secret_value),
    description: row.description,
    createdAt: row.created_at,
  }));
}

export function upsertCredential(
  db: AppDatabase,
  input: { botId: string; keyName: string; secretValue: string; description?: string }
): BotCredentialSummary {
  const now = nowIso();
  const cleanKey = input.keyName.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  const existing = db
    .prepare('SELECT id FROM bot_credentials WHERE bot_id = ? AND key_name = ?')
    .get(input.botId, cleanKey) as { id: string } | undefined;

  const id = existing?.id ?? newId('cred');

  db.prepare(
    `INSERT INTO bot_credentials (id, bot_id, key_name, secret_value, description, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (bot_id, key_name) DO UPDATE SET
       secret_value = excluded.secret_value,
       description = excluded.description`
  ).run(id, input.botId, cleanKey, input.secretValue.trim(), input.description?.trim() ?? '', now);

  return {
    id,
    botId: input.botId,
    keyName: cleanKey,
    maskedValue: maskSecret(input.secretValue),
    description: input.description?.trim() ?? '',
    createdAt: now,
  };
}

export function deleteCredential(db: AppDatabase, credId: string): boolean {
  const res = db.prepare('DELETE FROM bot_credentials WHERE id = ?').run(credId);
  return res.changes > 0;
}

export function resolveCredentialForDispatch(
  db: AppDatabase,
  botId: string,
  keyName: string
): { found: true; keyName: string; maskedValue: string; secretValue: string } | { found: false; keyName: string } {
  const row = db
    .prepare('SELECT key_name, secret_value FROM bot_credentials WHERE bot_id = ? AND key_name = ?')
    .get(botId, keyName) as { key_name: string; secret_value: string } | undefined;

  if (!row || !row.secret_value.trim()) {
    return { found: false, keyName };
  }

  return {
    found: true,
    keyName: row.key_name,
    maskedValue: maskSecret(row.secret_value),
    secretValue: row.secret_value,
  };
}
