import { serve } from '@hono/node-server';
import { createAppRuntime } from './runtime.js';
import { createApiApp } from './api/routes.js';

const port = Number(process.env.PORT ?? 3001);
const runtime = createAppRuntime({
  dbPath: process.env.DB_PATH ?? './data/always-on.db',
});

const app = createApiApp(runtime);
runtime.startLoops();

const server = serve(
  {
    fetch: app.fetch,
    port,
  },
  (info) => {
    console.log(`[always-on/server] ouvindo em http://localhost:${info.port}`);
  }
);

function shutdown() {
  server.close();
  runtime.close();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
