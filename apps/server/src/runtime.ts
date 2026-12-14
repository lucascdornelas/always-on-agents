import type { ArchitectureSnapshot } from '@always-on/shared';
import { openDatabase, type AppDatabase } from './db/connection.js';
import { initSchema } from './db/schema.js';
import { seedIfEmpty } from './db/seed.js';
import { createRuntimeControls, type RuntimeControls } from './controls/state.js';
import { createTelemetryBus, type TelemetryBus } from './telemetry/bus.js';
import { listBots, listConversations, listAllMessages } from './bots/repository.js';
import { listEventbox } from './eventbox/repository.js';
import { listOutbox } from './outbox/repository.js';
import { listMemories } from './memory/repository.js';
import { listTimers } from './timers/repository.js';
import { listAllPermissions, listCredentialsSummary } from './permissions/service.js';
import { createHandlerService, type HandlerService } from './handler/handler.js';
import { createToolSenderService, type ToolSenderService } from './tool-sender/toolSender.js';
import { createAgentRunner, type AgentRunner } from './agent/agent.js';
import { createWorkerLoop, type WorkerLoop } from './worker/worker.js';
import { createOutboxDispatcher, type OutboxDispatcher } from './outbox/dispatcher.js';
import { createBackgroundJobScheduler, type BackgroundJobScheduler } from './background-job/scheduler.js';

export interface AppRuntime {
  db: AppDatabase;
  controls: RuntimeControls;
  telemetry: TelemetryBus;
  handler: HandlerService;
  toolSender: ToolSenderService;
  agent: AgentRunner;
  worker: WorkerLoop;
  outboxDispatcher: OutboxDispatcher;
  scheduler: BackgroundJobScheduler;
  getSnapshot(): ArchitectureSnapshot;
  startLoops(): void;
  stopLoops(): void;
  close(): void;
}

export function createAppRuntime(options?: { dbPath?: string }): AppRuntime {
  const dbPath = options?.dbPath ?? process.env.DB_PATH ?? './data/always-on.db';
  const db = openDatabase(dbPath);
  initSchema(db);
  seedIfEmpty(db);

  const controls = createRuntimeControls();
  const telemetry = createTelemetryBus();
  const handler = createHandlerService(db, telemetry, controls);
  const toolSender = createToolSenderService(db, telemetry, controls);
  const agent = createAgentRunner(db, toolSender, telemetry, controls);
  const worker = createWorkerLoop(db, agent, telemetry, controls);
  const outboxDispatcher = createOutboxDispatcher(db, handler, telemetry, controls);
  const scheduler = createBackgroundJobScheduler(db, handler, telemetry, controls);

  function getSnapshot(): ArchitectureSnapshot {
    return {
      bots: listBots(db),
      conversations: listConversations(db),
      messages: listAllMessages(db, 300),
      eventbox: listEventbox(db, 100),
      outbox: listOutbox(db, 100),
      memories: listMemories(db),
      timers: listTimers(db, 100),
      permissions: listAllPermissions(db),
      credentials: listCredentialsSummary(db),
      traces: telemetry.listTraces(db, 120),
      controls: controls.getControls(),
      llmStatus: controls.getLLMStatus(),
      serverTime: new Date().toISOString(),
    };
  }

  return {
    db,
    controls,
    telemetry,
    handler,
    toolSender,
    agent,
    worker,
    outboxDispatcher,
    scheduler,
    getSnapshot,
    startLoops() {
      worker.start();
      outboxDispatcher.start();
      scheduler.start();
    },
    stopLoops() {
      worker.stop();
      outboxDispatcher.stop();
      scheduler.stop();
    },
    close() {
      worker.stop();
      outboxDispatcher.stop();
      scheduler.stop();
      db.close();
    },
  };
}
