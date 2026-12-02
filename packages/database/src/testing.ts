import { randomUUID } from 'node:crypto';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { inject } from 'vitest';
import { createDb, createSql, type Db } from './client.ts';
import { migrateDatabase } from './migrate.ts';
import { seedDatabase } from './seed/index.ts';

/** Immagine usata nei test: la stessa di docker-compose.yml. */
export const TEST_POSTGRES_IMAGE = 'postgres:17-alpine';
export const TEMPLATE_DATABASE = 'classic_template';

const withDatabase = (url: string, database: string) => {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
};

export interface TestCluster {
  adminUrl: string;
  stop: () => Promise<void>;
}

/**
 * Avvia un PostgreSQL usa e getta e prepara il database template, migrato e con il seed.
 * I test non usano mai mock del database (SPEC §10).
 */
export async function startTestCluster(): Promise<TestCluster> {
  const container = await new PostgreSqlContainer(TEST_POSTGRES_IMAGE)
    .withDatabase('postgres')
    .withUsername('classic')
    .withPassword('classic')
    .start();
  const adminUrl = container.getConnectionUri();

  const admin = createSql(adminUrl, { max: 1 });
  await admin.unsafe(`create database ${TEMPLATE_DATABASE}`);
  await admin.end();

  const templateUrl = withDatabase(adminUrl, TEMPLATE_DATABASE);
  await migrateDatabase(templateUrl);
  const db = createDb(templateUrl, { max: 1 });
  await seedDatabase(db);
  await db.$client.end(); // il template non deve avere connessioni aperte quando viene clonato

  return { adminUrl, stop: async () => void (await container.stop()) };
}

export interface TestDatabase {
  db: Db;
  url: string;
  /** Chiude le connessioni ed elimina il database. */
  drop: () => Promise<void>;
}

/**
 * Crea un database isolato clonando il template (migrato e con il seed).
 * Da usare in `beforeAll`; ogni file di test ha il suo database.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  const adminUrl = inject('adminUrl');
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const admin = createSql(adminUrl, { max: 1 });
  try {
    await admin.unsafe(`create database ${name} template ${TEMPLATE_DATABASE}`);
  } finally {
    await admin.end();
  }
  const url = withDatabase(adminUrl, name);
  const db = createDb(url, { max: 4 });
  return {
    db,
    url,
    drop: async () => {
      await db.$client.end();
      const a = createSql(adminUrl, { max: 1 });
      await a.unsafe(`drop database if exists ${name} with (force)`);
      await a.end();
    },
  };
}

/** Codice SQLSTATE di un errore Postgres, anche se avvolto da Drizzle. */
export function pgErrorCode(err: unknown): string | undefined {
  let e: unknown = err;
  for (let i = 0; i < 5 && e; i++) {
    if (typeof e === 'object' && e !== null && 'code' in e && typeof e.code === 'string') {
      return e.code;
    }
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}

export const PG = {
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  CHECK_VIOLATION: '23514',
  NOT_NULL_VIOLATION: '23502',
} as const;

/** Verifica che `run` fallisca con il codice SQLSTATE e, se dato, il vincolo indicato. */
export async function expectPgError(
  run: () => Promise<unknown>,
  code: string,
  constraint?: string,
): Promise<void> {
  try {
    await run();
  } catch (err) {
    const actual = pgErrorCode(err);
    if (actual !== code) {
      throw new Error(`atteso SQLSTATE ${code}, ricevuto ${actual ?? 'nessuno'}: ${String(err)}`);
    }
    if (constraint) {
      let e: unknown = err;
      let found: string | undefined;
      for (let i = 0; i < 5 && e; i++) {
        const c = (e as { constraint_name?: string }).constraint_name;
        if (c) found = c;
        e = (e as { cause?: unknown }).cause;
      }
      if (found !== constraint) {
        throw new Error(`atteso il vincolo ${constraint}, violato ${found ?? 'sconosciuto'}`);
      }
    }
    return;
  }
  throw new Error(`atteso un errore ${code}${constraint ? ` (${constraint})` : ''}, nessun errore`);
}
