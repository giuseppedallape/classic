import { createTestDatabase, type TestDatabase } from '@classic/database/testing';
import { type App, buildApp } from './app.ts';

export const TEST_TOKEN = 't'.repeat(48);

export interface TestApi {
  app: App;
  t: TestDatabase;
  /** Richiesta autenticata; restituisce stato e corpo già decodificato. */
  // biome-ignore lint/suspicious/noExplicitAny: corpo JSON letto liberamente nei test
  call: <T = any>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    body?: unknown,
  ) => Promise<{ status: number; body: T; headers: Record<string, unknown> }>;
  close: () => Promise<void>;
}

/** App Fastify su un database di test clonato dal template; da usare in beforeAll. */
export async function createTestApi(): Promise<TestApi> {
  const t = await createTestDatabase();
  // TEST_LOG_LEVEL=error pnpm test … mostra i log dell'app (es. lo stack di un 500)
  const level = (process.env.TEST_LOG_LEVEL ?? 'silent') as 'silent';
  const app = await buildApp({ LOG_LEVEL: level, API_TOKEN: TEST_TOKEN }, t.db);
  await app.ready();
  return {
    app,
    t,
    call: async <T>(
      method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      url: string,
      body?: unknown,
    ) => {
      const res = await app.inject({
        method,
        url,
        headers: { authorization: `Bearer ${TEST_TOKEN}` },
        ...(body !== undefined ? { payload: body as object } : {}),
      });
      return {
        status: res.statusCode,
        body: (res.body ? res.json() : undefined) as T,
        headers: res.headers,
      };
    },
    close: async () => {
      await app.close();
      await t.drop();
    },
  };
}
