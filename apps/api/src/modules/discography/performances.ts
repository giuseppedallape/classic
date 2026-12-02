import { type Db, schema } from '@classic/database';
import { and, asc, eq, gt } from 'drizzle-orm';
import { assertAgentRef } from '../../lib/credits.ts';
import type { DbOrTx, Tx } from '../../lib/db.ts';
import { notFound, unprocessable } from '../../lib/errors.ts';
import { type Cursor, page } from '../../lib/pagination.ts';
import { dateFromColumns, dateToColumns } from '../../lib/schemas.ts';
import { creditColumns, listCredits } from './common.ts';
import type {
  CastIn,
  CreditIn,
  PerformanceCreate,
  PerformanceDetail,
  PerformancePatch,
} from './schemas.ts';

const {
  performances,
  performanceCredits,
  performanceCast,
  dramaticRoles,
  agents,
  works,
  recordings,
} = schema;

async function summaryRow(db: DbOrTx, id: string) {
  const [row] = await db
    .select({ p: performances, workTitle: works.title })
    .from(performances)
    .innerJoin(works, eq(works.id, performances.workId))
    .where(eq(performances.id, id));
  if (!row) throw notFound('La performance', id);
  return row;
}

const toSummary = ({ p, workTitle }: Awaited<ReturnType<typeof summaryRow>>) => ({
  id: p.id,
  workId: p.workId,
  workTitle,
  performanceType: p.performanceType,
  dateBegin: dateFromColumns(p, 'dateBegin'),
  venue: p.venue,
});

export async function listCast(db: DbOrTx, performanceId: string) {
  return db
    .select({
      id: performanceCast.id,
      dramaticRoleId: dramaticRoles.id,
      roleName: dramaticRoles.name,
      agentId: agents.id,
      agentName: agents.name,
      creditedAs: performanceCast.creditedAs,
      position: performanceCast.position,
    })
    .from(performanceCast)
    .innerJoin(dramaticRoles, eq(dramaticRoles.id, performanceCast.dramaticRoleId))
    .innerJoin(agents, eq(agents.id, performanceCast.agentId))
    .where(eq(performanceCast.performanceId, performanceId))
    .orderBy(asc(dramaticRoles.position), asc(performanceCast.position));
}

export async function getPerformance(db: DbOrTx, id: string): Promise<PerformanceDetail> {
  const row = await summaryRow(db, id);
  const [credits, cast, recs] = await Promise.all([
    listCredits(db, 'performance', id),
    listCast(db, id),
    db
      .select({ id: recordings.id, title: recordings.title, durationMs: recordings.durationMs })
      .from(recordings)
      .where(eq(recordings.performanceId, id))
      .orderBy(asc(recordings.title)),
  ]);
  return {
    ...toSummary(row),
    dateEnd: dateFromColumns(row.p, 'dateEnd'),
    notes: row.p.notes,
    origin: row.p.origin,
    locked: row.p.locked,
    credits,
    cast,
    recordings: recs,
  };
}

export async function listPerformances(
  db: Db,
  opts: { workId?: string | undefined; limit: number; cursor?: Cursor | undefined },
) {
  const rows = await db
    .select({ p: performances, workTitle: works.title })
    .from(performances)
    .innerJoin(works, eq(works.id, performances.workId))
    .where(
      and(
        opts.workId ? eq(performances.workId, opts.workId) : undefined,
        opts.cursor ? gt(performances.id, opts.cursor.id) : undefined,
      ),
    )
    .orderBy(asc(performances.id))
    .limit(opts.limit + 1);
  const result = page(rows, opts.limit, (r) => ({ key: '', id: r.p.id }));
  return { items: result.items.map(toSummary), nextCursor: result.nextCursor };
}

async function insertCredit(tx: Tx, performanceId: string, c: CreditIn, position: number) {
  const [row] = await tx
    .insert(performanceCredits)
    .values({ performanceId, ...(await creditColumns(tx, c, 'performance', position)) })
    .returning({ id: performanceCredits.id });
  return row?.id as string;
}

/** Il personaggio deve appartenere alla work eseguita (D-11): qui un 422 leggibile, nel DB la FK composta. */
async function insertCast(
  tx: Tx,
  performanceId: string,
  workId: string,
  c: CastIn,
  position: number,
) {
  const [role] = await tx
    .select({ workId: dramaticRoles.workId })
    .from(dramaticRoles)
    .where(eq(dramaticRoles.id, c.dramaticRoleId));
  if (!role) throw unprocessable(`Il personaggio ${c.dramaticRoleId} non esiste`);
  if (role.workId !== workId) {
    throw unprocessable('Il personaggio appartiene a un’altra work', {
      code: 'ROLE_OF_ANOTHER_WORK',
      dramaticRoleId: c.dramaticRoleId,
    });
  }
  await assertAgentRef(tx, c.agentId);
  const [row] = await tx
    .insert(performanceCast)
    .values({
      performanceId,
      workId,
      dramaticRoleId: c.dramaticRoleId,
      agentId: c.agentId,
      creditedAs: c.creditedAs ?? null,
      position,
    })
    .returning({ id: performanceCast.id });
  return row?.id as string;
}

export async function createPerformance(db: Db, input: PerformanceCreate) {
  return db.transaction(async (tx) => {
    const [work] = await tx.select({ id: works.id }).from(works).where(eq(works.id, input.workId));
    if (!work) throw unprocessable(`La work ${input.workId} non esiste`, { workId: input.workId });
    const [p] = await tx
      .insert(performances)
      .values({
        workId: input.workId,
        performanceType: input.performanceType ?? 'UNKNOWN',
        ...dateToColumns('dateBegin', input.dateBegin ?? null),
        ...dateToColumns('dateEnd', input.dateEnd ?? null),
        venue: input.venue ?? null,
        notes: input.notes ?? null,
        origin: 'MANUAL',
      })
      .returning({ id: performances.id });
    if (!p) throw new Error('insert performance fallito');
    for (const [i, c] of (input.credits ?? []).entries()) await insertCredit(tx, p.id, c, i + 1);
    for (const [i, c] of (input.cast ?? []).entries())
      await insertCast(tx, p.id, input.workId, c, i + 1);
    return getPerformance(tx, p.id);
  });
}

export async function updatePerformance(db: Db, id: string, patch: PerformancePatch) {
  return db.transaction(async (tx) => {
    await summaryRow(tx, id);
    await tx
      .update(performances)
      .set({
        ...(patch.performanceType !== undefined ? { performanceType: patch.performanceType } : {}),
        ...dateToColumns('dateBegin', patch.dateBegin),
        ...dateToColumns('dateEnd', patch.dateEnd),
        ...(patch.venue !== undefined ? { venue: patch.venue } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
        locked: true,
        updatedAt: new Date(),
      })
      .where(eq(performances.id, id));
    return getPerformance(tx, id);
  });
}

/** Una performance con recordings non si cancella (FK restrict → 409). */
export async function deletePerformance(db: Db, id: string) {
  const deleted = await db
    .delete(performances)
    .where(eq(performances.id, id))
    .returning({ id: performances.id });
  if (!deleted.length) throw notFound('La performance', id);
}

export async function addPerformanceCredit(db: Db, id: string, c: CreditIn) {
  return db.transaction(async (tx) => {
    await summaryRow(tx, id);
    const position =
      (await tx.$count(performanceCredits, eq(performanceCredits.performanceId, id))) + 1;
    const creditId = await insertCredit(tx, id, c, position);
    const created = (await listCredits(tx, 'performance', id)).find((x) => x.id === creditId);
    if (!created) throw new Error('credito non ritrovato');
    return created;
  });
}

export async function deletePerformanceCredit(db: Db, id: string, creditId: string) {
  const deleted = await db
    .delete(performanceCredits)
    .where(and(eq(performanceCredits.id, creditId), eq(performanceCredits.performanceId, id)))
    .returning({ id: performanceCredits.id });
  if (!deleted.length) throw notFound('Il credito', creditId);
}

export async function addCast(db: Db, id: string, c: CastIn) {
  return db.transaction(async (tx) => {
    const { p } = await summaryRow(tx, id);
    const position = (await tx.$count(performanceCast, eq(performanceCast.performanceId, id))) + 1;
    const castId = await insertCast(tx, id, p.workId, c, position);
    const created = (await listCast(tx, id)).find((x) => x.id === castId);
    if (!created) throw new Error('cast non ritrovato');
    return created;
  });
}

export async function deleteCast(db: Db, id: string, castId: string) {
  const deleted = await db
    .delete(performanceCast)
    .where(and(eq(performanceCast.id, castId), eq(performanceCast.performanceId, id)))
    .returning({ id: performanceCast.id });
  if (!deleted.length) throw notFound('La voce del cast', castId);
}
