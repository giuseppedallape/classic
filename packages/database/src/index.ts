import postgres from 'postgres';

export type Sql = postgres.Sql;

/** Crea un pool di connessioni. Lo schema Drizzle arriva in M1. */
export function createSql(url: string, options: postgres.Options<Record<string, never>> = {}): Sql {
  return postgres(url, { max: 10, onnotice: () => {}, ...options });
}
