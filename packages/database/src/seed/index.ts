import { eq, getTableColumns, sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import type { Db } from '../client.ts';
import {
  catalogues,
  creditRoles,
  genres,
  instruments,
  metadataSources,
  musicalKeys,
  musicalPeriods,
  voiceTypes,
  workPartTypes,
  workTypes,
} from '../schema/index.ts';
import {
  CATALOGUES,
  CREDIT_ROLES,
  GENRES,
  INSTRUMENTS,
  METADATA_SOURCES,
  MUSICAL_KEYS,
  MUSICAL_PERIODS,
  VOICE_TYPES,
  WORK_PART_TYPES,
  WORK_TYPES,
} from './data.ts';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type VocabularyTable = PgTable & { code: unknown };

/**
 * Upsert per codice: le voci del seed vengono create o riallineate; quelle aggiunte
 * dall'utente non vengono toccate. Tutte le righe devono avere le stesse chiavi.
 */
async function upsertVocabulary(
  tx: Tx,
  table: VocabularyTable,
  rows: readonly Record<string, unknown>[],
): Promise<void> {
  const first = rows[0];
  if (!first) return;
  const columns = getTableColumns(table);
  const set = Object.fromEntries(
    Object.keys(first)
      .filter((k) => k !== 'code')
      .map((k) => {
        const col = columns[k];
        if (!col) throw new Error(`colonna sconosciuta nel seed: ${k}`);
        return [k, sql.raw(`excluded."${col.name}"`)];
      }),
  );
  await tx
    .insert(table)
    .values(rows as never)
    .onConflictDoUpdate({ target: columns.code as never, set });
}

/** Vocabolari gerarchici: prima le voci, poi i collegamenti al padre per codice. */
async function upsertTree(
  tx: Tx,
  table: typeof genres | typeof instruments,
  rows: readonly { code: string; parent: string | null }[],
): Promise<void> {
  await upsertVocabulary(
    tx,
    table,
    rows.map(({ parent: _, ...r }) => r),
  );
  const ids = new Map(
    (await tx.select({ id: table.id, code: table.code }).from(table)).map((r) => [r.code, r.id]),
  );
  for (const r of rows) {
    const parentId = r.parent === null ? null : ids.get(r.parent);
    if (parentId === undefined) throw new Error(`padre sconosciuto nel seed: ${r.parent}`);
    await tx.update(table).set({ parentId }).where(eq(table.code, r.code));
  }
}

const SEEDS = [
  ['metadata_sources', metadataSources, METADATA_SOURCES],
  ['credit_roles', creditRoles, CREDIT_ROLES],
  ['work_types', workTypes, WORK_TYPES],
  ['work_part_types', workPartTypes, WORK_PART_TYPES],
  ['musical_keys', musicalKeys, MUSICAL_KEYS],
  ['musical_periods', musicalPeriods, MUSICAL_PERIODS],
  ['voice_types', voiceTypes, VOICE_TYPES],
  ['catalogues', catalogues, CATALOGUES],
] as const;

const TREES = [
  ['genres', genres, GENRES],
  ['instruments', instruments, INSTRUMENTS],
] as const;

/**
 * Popola i vocabolari di sistema. Idempotente, in un'unica transazione.
 * Restituisce il numero di voci per tabella.
 */
export async function seedDatabase(db: Db): Promise<Record<string, number>> {
  return db.transaction(async (tx) => {
    const counts: Record<string, number> = {};
    for (const [name, table, rows] of SEEDS) {
      await upsertVocabulary(tx, table, rows);
      counts[name] = await tx.$count(table);
    }
    for (const [name, table, rows] of TREES) {
      await upsertTree(tx, table, rows);
      counts[name] = await tx.$count(table);
    }
    return counts;
  });
}

/** Numero di voci previste dal seed, per tabella (usato dai test). */
export const SEED_SIZES: Record<string, number> = Object.fromEntries(
  [...SEEDS, ...TREES].map(([name, , rows]) => [name, rows.length]),
);
