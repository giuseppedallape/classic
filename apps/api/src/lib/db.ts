import type { Db } from '@classic/database';
import { eq } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import { unprocessable } from './errors.ts';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type DbOrTx = Db | Tx;

type VocabularyTable = PgTable & { id: AnyPgColumn; code: AnyPgColumn };

/** Codice di vocabolario → id; un codice sconosciuto è un errore del client (422). */
export async function resolveCode(
  db: DbOrTx,
  table: VocabularyTable,
  code: string,
  what: string,
): Promise<string> {
  const [row] = (await db
    .select({ id: table.id })
    .from(table as never)
    .where(eq(table.code, code))) as { id: string }[];
  if (!row) throw unprocessable(`${what} sconosciuto: ${code}`, { code });
  return row.id;
}

/** Come resolveCode, ma `null` passa e `undefined` resta "non toccare". */
export async function resolveOptionalCode(
  db: DbOrTx,
  table: VocabularyTable,
  code: string | null | undefined,
  what: string,
): Promise<string | null | undefined> {
  if (code === undefined || code === null) return code;
  return resolveCode(db, table, code, what);
}

/** Filtro "contiene" senza accenti né maiuscole: usa gli indici trigram su f_unaccent(lower(col)). */
export { containsUnaccent } from './search-sql.ts';
