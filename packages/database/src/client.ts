import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema/index.ts';

export type Sql = postgres.Sql;
export type Db = PostgresJsDatabase<typeof schema> & { $client: Sql };

export function createSql(url: string, options: postgres.Options<Record<string, never>> = {}): Sql {
  return postgres(url, { max: 10, onnotice: () => {}, ...options });
}

export function createDb(url: string, options: postgres.Options<Record<string, never>> = {}): Db {
  return drizzle(createSql(url, options), { schema }) as Db;
}
