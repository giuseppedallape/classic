import { schema } from '@classic/database';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { assertAgentRef, type CreditScope, resolveCreditRole } from '../../lib/credits.ts';
import { type DbOrTx, resolveOptionalCode } from '../../lib/db.ts';
import { unprocessable } from '../../lib/errors.ts';
import type { CreditIn, MusicRef } from './schemas.ts';

const { works, workParts, agents, creditRoles, instruments } = schema;

/** Credito in ingresso → colonne, con ruolo valido nel contesto (D-19). */
export async function creditColumns(tx: DbOrTx, c: CreditIn, scope: CreditScope, position: number) {
  const [creditRoleId, instrumentId] = await Promise.all([
    resolveCreditRole(tx, c.role, scope),
    resolveOptionalCode(tx, instruments, c.instrument, 'Strumento'),
    assertAgentRef(tx, c.agentId),
  ]);
  return {
    agentId: c.agentId,
    creditRoleId,
    instrumentId: instrumentId ?? null,
    creditedAs: c.creditedAs ?? null,
    position,
  };
}

const CREDIT_TABLES = {
  performance: { table: schema.performanceCredits, owner: schema.performanceCredits.performanceId },
  recording: { table: schema.recordingCredits, owner: schema.recordingCredits.recordingId },
  release: { table: schema.releaseCredits, owner: schema.releaseCredits.releaseId },
} as const;

/** Crediti di una performance, recording o release, con nomi e codici. */
export async function listCredits(db: DbOrTx, kind: keyof typeof CREDIT_TABLES, ownerId: string) {
  const { table, owner } = CREDIT_TABLES[kind];
  const instrumentId = 'instrumentId' in table ? table.instrumentId : null;
  const rows = await db
    .select({
      id: table.id,
      agentId: agents.id,
      agentName: agents.name,
      role: creditRoles.code,
      instrument: instrumentId ? instruments.code : sql<null>`null`,
      creditedAs: table.creditedAs,
      position: table.position,
    })
    .from(table)
    .innerJoin(agents, eq(agents.id, table.agentId))
    .innerJoin(creditRoles, eq(creditRoles.id, table.creditRoleId))
    .leftJoin(instruments, instrumentId ? eq(instruments.id, instrumentId) : sql`false`)
    .where(eq(owner, ownerId))
    .orderBy(asc(table.position), asc(agents.sortName));
  return rows.map((r) => ({ ...r, instrument: r.instrument ?? null }));
}

/** Ogni riferimento indica una work esistente e, se c'è, una sua parte. */
export async function assertMusicRefs(tx: DbOrTx, refs: MusicRef[]) {
  if (!refs.length) return;
  const workIds = [...new Set(refs.map((r) => r.workId))];
  const found = await tx.select({ id: works.id }).from(works).where(inArray(works.id, workIds));
  const missing = workIds.filter((id) => !found.some((f) => f.id === id));
  if (missing.length)
    throw unprocessable(`Works inesistenti: ${missing.join(', ')}`, { workIds: missing });
  const partIds = refs.flatMap((r) => (r.workPartId ? [r.workPartId] : []));
  if (!partIds.length) return;
  const parts = await tx
    .select({ id: workParts.id, workId: workParts.workId })
    .from(workParts)
    .where(inArray(workParts.id, partIds));
  for (const r of refs) {
    if (!r.workPartId) continue;
    const p = parts.find((x) => x.id === r.workPartId);
    if (!p || p.workId !== r.workId) {
      throw unprocessable(`La parte ${r.workPartId} non appartiene alla work ${r.workId}`, {
        workPartId: r.workPartId,
        workId: r.workId,
      });
    }
  }
}

/** Coerenza performance (SPEC §4.3): una recording di una performance contiene solo la sua work. */
export function assertSameWork(performanceWorkId: string | null, refs: { workId: string }[]) {
  if (!performanceWorkId) return;
  const other = refs.filter((r) => r.workId !== performanceWorkId);
  if (other.length) {
    throw unprocessable(
      'Una recording legata a una performance può contenere solo la work eseguita',
      {
        code: 'RECORDING_WORK_MISMATCH',
        performanceWorkId,
        workIds: [...new Set(other.map((r) => r.workId))],
      },
    );
  }
}

type MusicTable = {
  workId: AnyPgColumn;
  workPartId: AnyPgColumn;
  position: AnyPgColumn;
};

/** Contenuto musicale di più owner (recordings o tracce), raggruppato per owner. */
export async function musicByOwner(
  db: DbOrTx,
  table: MusicTable,
  ownerColumn: AnyPgColumn,
  ownerIds: string[],
  extra: Record<string, AnyPgColumn> = {},
) {
  const result = new Map<string, Record<string, unknown>[]>();
  if (!ownerIds.length) return result;
  const rows = (await db
    .select({
      owner: ownerColumn,
      workId: works.id,
      workTitle: works.title,
      workPartId: workParts.id,
      partTitle: workParts.title,
      position: table.position,
      ...extra,
    })
    .from(table as never)
    .innerJoin(works, eq(works.id, table.workId))
    .leftJoin(workParts, eq(workParts.id, table.workPartId))
    .where(inArray(ownerColumn, ownerIds))
    .orderBy(asc(table.position))) as Record<string, unknown>[];
  for (const { owner, ...r } of rows) {
    const list = result.get(owner as string) ?? [];
    list.push({ ...r, workPartId: r.workPartId ?? null, partTitle: r.partTitle ?? null });
    result.set(owner as string, list);
  }
  return result;
}
