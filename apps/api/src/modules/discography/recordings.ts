import { type Db, schema } from '@classic/database';
import { and, asc, eq } from 'drizzle-orm';
import type { DbOrTx, Tx } from '../../lib/db.ts';
import { notFound, unprocessable } from '../../lib/errors.ts';
import {
  assertMusicRefs,
  assertSameWork,
  creditColumns,
  listCredits,
  musicByOwner,
} from './common.ts';
import type {
  CreditIn,
  MusicRef,
  RecordingCreate,
  RecordingDetail,
  RecordingPatch,
} from './schemas.ts';

const {
  recordings,
  recordingWorks,
  recordingCredits,
  recordingEffectiveCredits,
  performances,
  agents,
  creditRoles,
  instruments,
  releaseTracks,
  releaseMedia,
  releases,
} = schema;

/** La work della performance, o null se la recording non ne ha. Una performance inesistente è 422. */
export async function performanceWork(tx: DbOrTx, performanceId: string | null | undefined) {
  if (!performanceId) return null;
  const [p] = await tx
    .select({ workId: performances.workId })
    .from(performances)
    .where(eq(performances.id, performanceId));
  if (!p) throw unprocessable(`La performance ${performanceId} non esiste`, { performanceId });
  return p.workId;
}

async function recordingRow(db: DbOrTx, id: string) {
  const [r] = await db.select().from(recordings).where(eq(recordings.id, id));
  if (!r) throw notFound('La recording', id);
  return r;
}

export const recordingMusic = async (db: DbOrTx, ids: string[]) =>
  musicByOwner(db, recordingWorks, recordingWorks.recordingId, ids, {
    isPartial: recordingWorks.isPartial,
  });

export async function getRecording(db: DbOrTx, id: string): Promise<RecordingDetail> {
  const r = await recordingRow(db, id);
  const [music, credits, effective, tracks] = await Promise.all([
    recordingMusic(db, [id]),
    listCredits(db, 'recording', id),
    db
      .select({
        agentId: agents.id,
        agentName: agents.name,
        role: creditRoles.code,
        instrument: instruments.code,
        creditedAs: recordingEffectiveCredits.creditedAs,
        position: recordingEffectiveCredits.position,
        source: recordingEffectiveCredits.source,
      })
      .from(recordingEffectiveCredits)
      .innerJoin(agents, eq(agents.id, recordingEffectiveCredits.agentId))
      .innerJoin(creditRoles, eq(creditRoles.id, recordingEffectiveCredits.creditRoleId))
      .leftJoin(instruments, eq(instruments.id, recordingEffectiveCredits.instrumentId))
      .where(eq(recordingEffectiveCredits.recordingId, id))
      .orderBy(asc(recordingEffectiveCredits.source), asc(recordingEffectiveCredits.position)),
    db
      .select({
        trackId: releaseTracks.id,
        releaseId: releases.id,
        releaseTitle: releases.title,
        medium: releaseMedia.position,
        position: releaseTracks.position,
      })
      .from(releaseTracks)
      .innerJoin(releaseMedia, eq(releaseMedia.id, releaseTracks.releaseMediumId))
      .innerJoin(releases, eq(releases.id, releaseMedia.releaseId))
      .where(eq(releaseTracks.recordingId, id))
      .orderBy(asc(releases.title), asc(releaseMedia.position), asc(releaseTracks.position)),
  ]);
  return {
    id: r.id,
    performanceId: r.performanceId,
    title: r.title,
    durationMs: r.durationMs,
    notes: r.notes,
    origin: r.origin,
    locked: r.locked,
    works: (music.get(id) ?? []) as RecordingDetail['works'],
    credits,
    effectiveCredits: effective,
    tracks,
  };
}

/** Sostituisce il contenuto musicale di una recording. */
export async function replaceRecordingWorks(
  tx: Tx,
  recordingId: string,
  refs: (MusicRef & { isPartial?: boolean | undefined })[],
) {
  await tx.delete(recordingWorks).where(eq(recordingWorks.recordingId, recordingId));
  if (!refs.length) return;
  await tx.insert(recordingWorks).values(
    refs.map((w, i) => ({
      recordingId,
      workId: w.workId,
      workPartId: w.workPartId ?? null,
      isPartial: w.isPartial ?? false,
      position: i + 1,
    })),
  );
}

async function insertCredit(tx: Tx, recordingId: string, c: CreditIn, position: number) {
  // i crediti delle recordings usano l'ambito delle performance (D-19)
  const [row] = await tx
    .insert(recordingCredits)
    .values({ recordingId, ...(await creditColumns(tx, c, 'performance', position)) })
    .returning({ id: recordingCredits.id });
  return row?.id as string;
}

export async function createRecording(db: Db, input: RecordingCreate) {
  return db.transaction(async (tx) => {
    const refs = input.works ?? [];
    await assertMusicRefs(tx, refs);
    assertSameWork(await performanceWork(tx, input.performanceId), refs);
    const [r] = await tx
      .insert(recordings)
      .values({
        performanceId: input.performanceId ?? null,
        title: input.title,
        durationMs: input.durationMs ?? null,
        notes: input.notes ?? null,
        origin: 'MANUAL',
      })
      .returning({ id: recordings.id });
    if (!r) throw new Error('insert recording fallito');
    await replaceRecordingWorks(tx, r.id, refs);
    for (const [i, c] of (input.credits ?? []).entries()) await insertCredit(tx, r.id, c, i + 1);
    return getRecording(tx, r.id);
  });
}

export async function updateRecording(db: Db, id: string, patch: RecordingPatch) {
  return db.transaction(async (tx) => {
    const current = await recordingRow(tx, id);
    const performanceId =
      patch.performanceId !== undefined ? patch.performanceId : current.performanceId;
    if (patch.works) await assertMusicRefs(tx, patch.works);
    const refs =
      patch.works ??
      (await tx
        .select({ workId: recordingWorks.workId })
        .from(recordingWorks)
        .where(eq(recordingWorks.recordingId, id)));
    assertSameWork(await performanceWork(tx, performanceId), refs);
    await tx
      .update(recordings)
      .set({
        ...(patch.performanceId !== undefined ? { performanceId: patch.performanceId } : {}),
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.durationMs !== undefined ? { durationMs: patch.durationMs } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
        locked: true,
        updatedAt: new Date(),
      })
      .where(eq(recordings.id, id));
    if (patch.works) await replaceRecordingWorks(tx, id, patch.works);
    return getRecording(tx, id);
  });
}

/** Una recording usata da tracce non si cancella (FK restrict → 409). */
export async function deleteRecording(db: Db, id: string) {
  const deleted = await db
    .delete(recordings)
    .where(eq(recordings.id, id))
    .returning({ id: recordings.id });
  if (!deleted.length) throw notFound('La recording', id);
}

export async function addRecordingCredit(db: Db, id: string, c: CreditIn) {
  return db.transaction(async (tx) => {
    await recordingRow(tx, id);
    const position = (await tx.$count(recordingCredits, eq(recordingCredits.recordingId, id))) + 1;
    const creditId = await insertCredit(tx, id, c, position);
    const created = (await listCredits(tx, 'recording', id)).find((x) => x.id === creditId);
    if (!created) throw new Error('credito non ritrovato');
    return created;
  });
}

export async function deleteRecordingCredit(db: Db, id: string, creditId: string) {
  const deleted = await db
    .delete(recordingCredits)
    .where(and(eq(recordingCredits.id, creditId), eq(recordingCredits.recordingId, id)))
    .returning({ id: recordingCredits.id });
  if (!deleted.length) throw notFound('Il credito', creditId);
}
