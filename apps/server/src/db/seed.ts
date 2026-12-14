import { TOOL_NAMES, type PermissionPolicy, type ToolName } from '@always-on/shared';
import type { AppDatabase } from './connection.js';
import { withTransaction } from './connection.js';
import { nowIso } from '../utils/id.js';

export const SEED_BOT_IDS = {
  MUSE: 'bot_muse',
  GROK_OPS: 'bot_grok_ops',
} as const;

export const SEED_CONV_IDS = {
  MUSE_DM: 'conv_muse',
  GROK_DM: 'conv_grok_ops',
  DUET_ROOM: 'conv_duet_room',
} as const;

function insertBotPermissions(
  db: AppDatabase,
  botId: string,
  overrides: Partial<Record<ToolName, PermissionPolicy>>
): void {
  const stmt = db.prepare(
    'INSERT INTO bot_permissions (bot_id, tool_name, policy) VALUES (?, ?, ?)'
  );
  for (const tool of TOOL_NAMES) {
    const policy: PermissionPolicy = overrides[tool] ?? 'allow';
    stmt.run(botId, tool, policy);
  }
}

export function seedIfEmpty(db: AppDatabase): boolean {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM bots').get() as { cnt: number };
  if (row.cnt > 0) {
    return false;
  }

  seedDemoData(db);
  return true;
}

export function resetDemoDatabase(db: AppDatabase): void {
  withTransaction(db, () => {
    db.exec(`
      DELETE FROM traces;
      DELETE FROM outbox;
      DELETE FROM eventbox;
      DELETE FROM timers;
      DELETE FROM memories;
      DELETE FROM bot_credentials;
      DELETE FROM bot_permissions;
      DELETE FROM messages;
      DELETE FROM conversation_participants;
      DELETE FROM conversations;
      DELETE FROM bots;
    `);
  });

  seedDemoData(db);
}

function seedDemoData(db: AppDatabase): void {
  const t0 = nowIso(-60_000);
  const t1 = nowIso(-45_000);
  const t2 = nowIso(-30_000);
  const t3 = nowIso(-15_000);

  withTransaction(db, () => {
    const insertBot = db.prepare(`
      INSERT INTO bots (
        id, name, role_title, persona, avatar_variant, engine_mode,
        llm_provider, llm_model, heartbeat_enabled, heartbeat_interval_sec,
        max_bot_hops, rate_limit_per_min, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertBot.run(
      SEED_BOT_IDS.MUSE,
      'Muse',
      'Assistente Proativo & Memória',
      'Você é Muse, um bot always-on gentil e proativo especializado em lembrar compromissos, salvar fatos na memória e fazer check-ins contextuais sem ser intrusivo.',
      'brand',
      'simulator',
      'openai',
      'gpt-4o-mini',
      0,
      45,
      2,
      12,
      t0
    );

    insertBot.run(
      SEED_BOT_IDS.GROK_OPS,
      'Grok Ops',
      'Bot Social & Governança',
      'Você é Grok Ops, especialista em comunicação externa e incidentes operacionais. Você respeita políticas de aprovação humana para publicações e nunca vaza credenciais.',
      'navy',
      'simulator',
      'openai',
      'gpt-4o-mini',
      0,
      60,
      2,
      12,
      t0
    );

    insertBotPermissions(db, SEED_BOT_IDS.MUSE, {
      send_message: 'allow',
      schedule_timer: 'allow',
      cancel_timer: 'allow',
      save_memory: 'allow',
      forget_memory: 'allow',
      stay_silent: 'allow',
      post_social: 'deny',
      send_webhook: 'deny',
    });

    insertBotPermissions(db, SEED_BOT_IDS.GROK_OPS, {
      send_message: 'allow',
      schedule_timer: 'allow',
      cancel_timer: 'allow',
      save_memory: 'allow',
      forget_memory: 'allow',
      stay_silent: 'allow',
      post_social: 'require_approval',
      send_webhook: 'deny',
    });

    const insertCred = db.prepare(`
      INSERT INTO bot_credentials (id, bot_id, key_name, secret_value, description, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    insertCred.run(
      'cred_grok_social',
      SEED_BOT_IDS.GROK_OPS,
      'X_OAUTH_TOKEN',
      'x_live_demo_token_94f2a1',
      'Token OAuth para publicação em canal social oficial',
      t0
    );

    insertCred.run(
      'cred_grok_webhook',
      SEED_BOT_IDS.GROK_OPS,
      'OPS_WEBHOOK_SECRET',
      'whsec_onfly_demo_77c8b2',
      'Segredo HMAC para disparo de webhooks operacionais',
      t0
    );

    const insertMemory = db.prepare(`
      INSERT INTO memories (id, bot_id, conversation_id, scope, kind, content, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertMemory.run(
      'mem_muse_1',
      SEED_BOT_IDS.MUSE,
      null,
      'global',
      'fact',
      'Lucas está preparando uma palestra sobre arquitetura Always On.',
      t0,
      t0
    );

    insertMemory.run(
      'mem_muse_2',
      SEED_BOT_IDS.MUSE,
      null,
      'global',
      'preference',
      'Preferir respostas curtas e objetivas em português.',
      t1,
      t1
    );

    insertMemory.run(
      'mem_grok_1',
      SEED_BOT_IDS.GROK_OPS,
      null,
      'global',
      'fact',
      'Canal oficial de anúncios exige revisão humana antes de publicar.',
      t0,
      t0
    );

    const insertConv = db.prepare(`
      INSERT INTO conversations (id, title, subtitle, type, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);

    insertConv.run(
      SEED_CONV_IDS.MUSE_DM,
      'Muse',
      'Assistente pessoal • Lembretes e memória',
      'direct',
      t0
    );
    insertConv.run(
      SEED_CONV_IDS.GROK_DM,
      'Grok Ops',
      'Comunicação & Operações',
      'direct',
      t0
    );
    insertConv.run(
      SEED_CONV_IDS.DUET_ROOM,
      'Duet Room',
      'Sala compartilhada • Muse e Grok Ops',
      'shared_room',
      t0
    );

    const insertParticipant = db.prepare(`
      INSERT INTO conversation_participants (conversation_id, bot_id)
      VALUES (?, ?)
    `);

    insertParticipant.run(SEED_CONV_IDS.MUSE_DM, SEED_BOT_IDS.MUSE);
    insertParticipant.run(SEED_CONV_IDS.GROK_DM, SEED_BOT_IDS.GROK_OPS);
    insertParticipant.run(SEED_CONV_IDS.DUET_ROOM, SEED_BOT_IDS.MUSE);
    insertParticipant.run(SEED_CONV_IDS.DUET_ROOM, SEED_BOT_IDS.GROK_OPS);

    const insertMsg = db.prepare(`
      INSERT INTO messages (id, conversation_id, sender_type, sender_bot_id, sender_name, content, metadata_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertMsg.run(
      'msg_seed_muse',
      SEED_CONV_IDS.MUSE_DM,
      'bot',
      SEED_BOT_IDS.MUSE,
      'Muse',
      'Olá! Estou pronta para ajudar. Posso lembrar preferências importantes sobre você ou agendar lembretes proativos quando precisar.',
      JSON.stringify({ kind: 'chat' }),
      t2
    );

    insertMsg.run(
      'msg_seed_grok',
      SEED_CONV_IDS.GROK_DM,
      'bot',
      SEED_BOT_IDS.GROK_OPS,
      'Grok Ops',
      'Olá! Sou o Grok Ops. Posso preparar publicações para sua aprovação antes do envio e ajudar com alertas operacionais.',
      JSON.stringify({ kind: 'chat' }),
      t2
    );

    insertMsg.run(
      'msg_seed_duet',
      SEED_CONV_IDS.DUET_ROOM,
      'system',
      null,
      'Sistema',
      'Bem-vindo à Duet Room! Converse com Muse e Grok Ops juntos ou mencione @Muse ou @Grok para direcionar sua mensagem.',
      JSON.stringify({ kind: 'chat' }),
      t3
    );

    const insertTrace = db.prepare(`
      INSERT INTO traces (id, correlation_id, bot_id, conversation_id, from_node, to_node, action, level, summary, latency_ms, details_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertTrace.run(
      'trace_seed_init',
      'corr_seed',
      null,
      null,
      'handler',
      'eventbox',
      'system.seeded',
      'info',
      'Ambiente demo inicializado com Muse, Grok Ops e Duet Room.',
      null,
      JSON.stringify({ bots: 2, conversations: 3 }),
      t3
    );
  });
}
