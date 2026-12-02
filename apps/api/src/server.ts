import { createDb } from '@classic/database';
import { buildApp } from './app.ts';
import { ConfigError, loadConfig } from './config.ts';

let config: ReturnType<typeof loadConfig>;
try {
  config = loadConfig();
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}

const db = createDb(config.DATABASE_URL);
const app = await buildApp(config, db);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    app.log.info({ signal }, 'arresto in corso');
    await app.close();
    await db.$client.end();
    process.exit(0);
  });
}

await app.listen({ host: config.HOST, port: config.PORT });
