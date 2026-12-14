import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_BOT_IDS, SEED_CONV_IDS } from '../db/seed.js';
import { createAppRuntime, type AppRuntime } from '../runtime.js';
import { createApiApp } from '../api/routes.js';
import { setBotPermission } from '../permissions/service.js';

async function drainPipeline(runtime: AppRuntime, cycles = 12): Promise<void> {
  for (let i = 0; i < cycles; i++) {
    const worked = await runtime.worker.processNextOnce();
    const dispatched = await runtime.outboxDispatcher.processOnce();
    if (!worked && !dispatched) {
      break;
    }
  }
}

test('Always On pipeline completo: seeds, idempotência, memória, timers, governança, controles e duet room', async (t) => {
  const runtime = createAppRuntime({ dbPath: ':memory:' });
  const app = createApiApp(runtime);
  t.after(() => {
    runtime.close();
  });

  // 1. Seeds iniciais e segurança de credenciais (sem vazar secret_value)
  const snapRes = await app.request('/api/snapshot');
  assert.equal(snapRes.status, 200);
  const snap = (await snapRes.json()) as ReturnType<AppRuntime['getSnapshot']>;

  assert.equal(snap.bots.length, 2);
  assert.equal(snap.conversations.length, 3);
  assert.ok(snap.credentials.length >= 2);
  for (const cred of snap.credentials) {
    assert.ok(cred.maskedValue.includes('••••'));
    assert.equal('secretValue' in cred, false);
    assert.equal(cred.maskedValue.includes('94f2a1'), false);
  }

  // 2. Idempotência no Handler -> Eventbox (mesma idempotencyKey não duplica evento)
  const idemRes1 = await app.request(`/api/conversations/${SEED_CONV_IDS.MUSE_DM}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      content: 'Olá Muse, tudo pronto?',
      idempotencyKey: 'idem_test_1',
    }),
  });
  assert.equal(idemRes1.status, 201);
  const idemBody1 = (await idemRes1.json()) as { enqueuedCount: number; duplicate: boolean };
  assert.equal(idemBody1.enqueuedCount, 1);
  assert.equal(idemBody1.duplicate, false);

  const idemRes2 = await app.request(`/api/conversations/${SEED_CONV_IDS.MUSE_DM}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      content: 'Olá Muse, tudo pronto?',
      idempotencyKey: 'idem_test_1',
    }),
  });
  assert.equal(idemRes2.status, 201);
  const idemBody2 = (await idemRes2.json()) as { enqueuedCount: number; duplicate: boolean };
  assert.equal(idemBody2.enqueuedCount, 0);
  assert.equal(idemBody2.duplicate, true);

  // 3. Fluxo reativo completo: Eventbox -> Worker -> Agente -> ToolSender -> Outbox -> Message
  await drainPipeline(runtime);
  const afterMsg = runtime.getSnapshot();
  const museMessages = afterMsg.messages.filter((m) => m.conversationId === SEED_CONV_IDS.MUSE_DM);
  assert.ok(museMessages.some((m) => m.senderType === 'bot' && m.content.includes('Eventbox')));

  // 4. Memória de longo prazo: save_memory e recall
  await app.request(`/api/conversations/${SEED_CONV_IDS.MUSE_DM}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'Salve que prefiro deploys às sextas' }),
  });
  await drainPipeline(runtime);
  const afterMem = runtime.getSnapshot();
  assert.ok(
    afterMem.memories.some(
      (m) => m.botId === SEED_BOT_IDS.MUSE && m.content.toLowerCase().includes('deploys às sextas')
    )
  );

  // 5. Proatividade: schedule_timer -> fireTimerNow -> BackgroundJob -> Handler -> Mensagem proativa
  await app.request(`/api/conversations/${SEED_CONV_IDS.MUSE_DM}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'Me lembre em 20s de revisar os slides' }),
  });
  await drainPipeline(runtime);
  const scheduledTimers = runtime
    .getSnapshot()
    .timers.filter((tm) => tm.botId === SEED_BOT_IDS.MUSE && tm.status === 'scheduled');
  assert.equal(scheduledTimers.length, 1);

  const fireRes = await app.request(`/api/timers/${scheduledTimers[0].id}/fire-now`, {
    method: 'POST',
  });
  assert.equal(fireRes.status, 200);
  await drainPipeline(runtime);

  const afterTimer = runtime.getSnapshot();
  assert.ok(
    afterTimer.messages.some(
      (m) => m.conversationId === SEED_CONV_IDS.MUSE_DM && m.content.includes('Lembrete proativo')
    )
  );
  assert.ok(
    afterTimer.traces.some(
      (tr) => tr.fromNode === 'background_job' && tr.toNode === 'handler' && tr.action === 'timer.fired'
    )
  );

  // 6. Governança em Grok Ops: send_webhook bloqueado (Deny) e post_social aguardando aprovação -> aprovado -> entregue
  await app.request(`/api/conversations/${SEED_CONV_IDS.GROK_DM}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'Dispare o webhook de ops' }),
  });
  await drainPipeline(runtime);

  const afterWebhook = runtime.getSnapshot();
  assert.ok(
    afterWebhook.traces.some(
      (tr) => tr.botId === SEED_BOT_IDS.GROK_OPS && tr.action === 'permissions.denied.send_webhook'
    )
  );

  await app.request(`/api/conversations/${SEED_CONV_IDS.GROK_DM}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'Publique no social sobre Always On' }),
  });
  await drainPipeline(runtime);

  const awaiting = runtime
    .getSnapshot()
    .outbox.filter((o) => o.botId === SEED_BOT_IDS.GROK_OPS && o.status === 'awaiting_approval');
  assert.equal(awaiting.length, 1);
  assert.equal(awaiting[0].toolName, 'post_social');

  const approveRes = await app.request(`/api/outbox/${awaiting[0].id}/approve`, {
    method: 'POST',
  });
  assert.equal(approveRes.status, 200);
  await drainPipeline(runtime);

  const afterApprove = runtime.getSnapshot();
  const deliveredPost = afterApprove.outbox.find((o) => o.id === awaiting[0].id);
  assert.equal(deliveredPost?.status, 'delivered');
  assert.ok(
    String(deliveredPost?.deliveryResult?.credentialInjected ?? '').includes('X_OAUTH_TOKEN=x_li••••f2a1')
  );

  // 7. Controles de palestra: pausar Worker acumula Eventbox; simulateOutboxFailure recupera via retry sem novo evento
  await app.request('/api/controls', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ workerPaused: true }),
  });
  await app.request(`/api/conversations/${SEED_CONV_IDS.MUSE_DM}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'Mensagem com worker pausado' }),
  });
  await drainPipeline(runtime);
  const pausedSnap = runtime.getSnapshot();
  assert.ok(pausedSnap.eventbox.some((e) => e.status === 'pending'));

  await app.request('/api/controls', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ workerPaused: false, simulateOutboxFailure: true }),
  });
  await drainPipeline(runtime);

  const failedOutbox = runtime.getSnapshot().outbox.filter((o) => o.status === 'failed');
  assert.ok(failedOutbox.length >= 1);
  const eventboxCountBeforeRetry = runtime.getSnapshot().eventbox.length;

  await app.request('/api/controls', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ simulateOutboxFailure: false }),
  });
  await app.request(`/api/outbox/${failedOutbox[0].id}/retry`, { method: 'POST' });
  await drainPipeline(runtime);

  const afterRetrySnap = runtime.getSnapshot();
  assert.equal(afterRetrySnap.outbox.find((o) => o.id === failedOutbox[0].id)?.status, 'delivered');
  assert.equal(afterRetrySnap.eventbox.length, eventboxCountBeforeRetry);

  // 8. Duet Room: @Muse gera fan-out para 2 bots; Muse responde e Grok Ops faz NO_OP (stay_silent)
  setBotPermission(runtime.db, SEED_BOT_IDS.GROK_OPS, 'stay_silent', 'allow');
  await app.request(`/api/conversations/${SEED_CONV_IDS.DUET_ROOM}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: '@Muse explique como evitamos loops aqui na sala' }),
  });
  await drainPipeline(runtime);

  const duetSnap = runtime.getSnapshot();
  assert.ok(
    duetSnap.traces.some(
      (tr) =>
        tr.conversationId === SEED_CONV_IDS.DUET_ROOM &&
        tr.botId === SEED_BOT_IDS.GROK_OPS &&
        tr.action === 'agent.no_op'
    )
  );
  assert.ok(
    duetSnap.messages.some(
      (m) =>
        m.conversationId === SEED_CONV_IDS.DUET_ROOM &&
        m.senderBotId === SEED_BOT_IDS.MUSE &&
        m.senderType === 'bot'
    )
  );
});

test('Salas compartilhadas customizadas com novos agentes: criar, fan-out/@menção, editar participantes e excluir', async (t) => {
  const runtime = createAppRuntime({ dbPath: ':memory:' });
  const app = createApiApp(runtime);
  t.after(() => {
    runtime.close();
  });

  // 1. Criar 2 novos agentes (incluindo um com símbolos especiais no nome para validar regex escape)
  const resBot1 = await app.request('/api/bots', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Dots',
      roleTitle: 'Concierge de Viagens',
      persona: 'Especialista em organização de viagens.',
    }),
  });
  assert.equal(resBot1.status, 201);
  const bot1Data = (await resBot1.json()) as { bot: { id: string; name: string } };

  const resBot2 = await app.request('/api/bots', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Bot C++',
      roleTitle: 'Revisor Técnico',
      persona: 'Especialista em arquitetura e código.',
    }),
  });
  assert.equal(resBot2.status, 201);
  const bot2Data = (await resBot2.json()) as { bot: { id: string; name: string } };

  // 2. Criar sala compartilhada escolhendo os 2 novos agentes
  const createRoomRes = await app.request('/api/conversations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Squad Novos Agentes',
      participantBotIds: [bot1Data.bot.id, bot2Data.bot.id],
    }),
  });
  assert.equal(createRoomRes.status, 201);
  const room = (await createRoomRes.json()) as {
    id: string;
    title: string;
    type: string;
    participantBotIds: string[];
  };
  assert.equal(room.type, 'shared_room');
  assert.deepEqual(room.participantBotIds.sort(), [bot1Data.bot.id, bot2Data.bot.id].sort());

  // 3. Enviar mensagem mencionando @Dots -> Dots responde e Bot C++ faz NO_OP sem quebrar regex
  const msgRes = await app.request(`/api/conversations/${room.id}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: '@Dots organize o roteiro da apresentação' }),
  });
  assert.equal(msgRes.status, 201);
  await drainPipeline(runtime);

  const afterMsgSnap = runtime.getSnapshot();
  assert.ok(
    afterMsgSnap.messages.some(
      (m) =>
        m.conversationId === room.id &&
        m.senderBotId === bot1Data.bot.id &&
        m.senderType === 'bot'
    )
  );
  assert.ok(
    afterMsgSnap.traces.some(
      (tr) =>
        tr.conversationId === room.id &&
        tr.botId === bot2Data.bot.id &&
        tr.action === 'agent.no_op'
    )
  );

  // 4. Editar sala adicionando Muse e renomeando
  const patchRes = await app.request(`/api/conversations/${room.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Squad Completo',
      participantBotIds: [bot1Data.bot.id, bot2Data.bot.id, SEED_BOT_IDS.MUSE],
    }),
  });
  assert.equal(patchRes.status, 200);
  const updatedRoom = (await patchRes.json()) as {
    title: string;
    participantBotIds: string[];
  };
  assert.equal(updatedRoom.title, 'Squad Completo');
  assert.equal(updatedRoom.participantBotIds.length, 3);

  // 5. Excluir sala compartilhada
  const delRes = await app.request(`/api/conversations/${room.id}`, {
    method: 'DELETE',
  });
  assert.equal(delRes.status, 200);

  const afterDelSnap = runtime.getSnapshot();
  assert.equal(
    afterDelSnap.conversations.some((c) => c.id === room.id),
    false
  );
});
