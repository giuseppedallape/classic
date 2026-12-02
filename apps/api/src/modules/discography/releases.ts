import { type Db, schema } from '@classic/database';
import { and, asc, eq, exists, gt, inArray, or, sql } from 'drizzle-orm';
import { containsUnaccent, type DbOrTx, type Tx } from '../../lib/db.ts';
import { notFound, unprocessable } from '../../lib/errors.ts';
import { type Cursor, page } from '../../lib/pagination.ts';
import { dateFromColumns, dateToColumns } from '../../lib/schemas.ts';
import {
  assertMusicRefs,
  assertSameWork,
  creditColumns,
  listCredits,
  musicByOwner,
} from './common.ts';
import { performanceWork, recordingMusic } from './recordings.ts';
import type {
  MusicRef,
  ReleaseCreate,
  ReleaseDetail,
  ReleasePatch,
  TrackIn,
  TrackOut,
  TrackPatch,
} from './schemas.ts';

const {
  releases,
  releaseGroups,
  releaseLabels,
  releaseCredits,
  releaseMedia,
  releaseTracks,
  releaseTrackWorks,
  recordings,
  recordingWorks,
  labels,
} = schema;

// colonna qualificata a mano: nella select Drizzle la scriverebbe come "id", che nella subquery
// si legherebbe a library_releases.id
const owned = sql<boolean>`exists (select 1 from library.library_releases l where l.release_id = "discography"."releases"."id")`;

// ---------- lettura ----------

/** Tracce con il loro contenuto musicale, da recording_works o dal mapping diretto. */
async function tracksOf(db: DbOrTx, mediumIds: string[]) {
  if (!mediumIds.length) return [];
  const rows = await db
    .select()
    .from(releaseTracks)
    .where(inArray(releaseTracks.releaseMediumId, mediumIds))
    .orderBy(asc(releaseTracks.position));
  const recIds = rows.flatMap((t) => (t.recordingId ? [t.recordingId] : []));
  const [byRecording, direct] = await Promise.all([
    recordingMusic(db, recIds),
    musicByOwner(
      db,
      releaseTrackWorks,
      releaseTrackWorks.releaseTrackId,
      rows.map((t) => t.id),
    ),
  ]);
  return rows.map((t) => {
    const fromRec = t.recordingId ? (byRecording.get(t.recordingId) ?? []) : [];
    const fromTrack = direct.get(t.id) ?? [];
    const music = (t.recordingId ? fromRec : fromTrack).map(({ isPartial: _, ...m }) => m);
    return {
      mediumId: t.releaseMediumId,
      track: {
        id: t.id,
        position: t.position,
        number: t.number,
        title: t.title,
        durationMs: t.durationMs,
        recordingId: t.recordingId,
        music: music as TrackOut['music'],
        musicSource: t.recordingId ? 'RECORDING' : fromTrack.length ? 'DIRECT' : 'NONE',
      } satisfies TrackOut,
    };
  });
}

export async function getMedia(db: DbOrTx, releaseId: string) {
  const media = await db
    .select({
      id: releaseMedia.id,
      position: releaseMedia.position,
      format: releaseMedia.format,
      title: releaseMedia.title,
    })
    .from(releaseMedia)
    .where(eq(releaseMedia.releaseId, releaseId))
    .orderBy(asc(releaseMedia.position));
  const tracks = await tracksOf(
    db,
    media.map((m) => m.id),
  );
  return media.map((m) => ({
    ...m,
    tracks: tracks.filter((t) => t.mediumId === m.id).map((t) => t.track),
  }));
}

export async function assertRelease(db: DbOrTx, id: string) {
  const [r] = await db.select({ id: releases.id }).from(releases).where(eq(releases.id, id));
  if (!r) throw notFound('La release', id);
}

export async function getRelease(db: DbOrTx, id: string): Promise<ReleaseDetail> {
  const [row] = await db.select({ r: releases, owned }).from(releases).where(eq(releases.id, id));
  if (!row) throw notFound('La release', id);
  const { r } = row;
  const [labelRows, credits, media] = await Promise.all([
    db
      .select({
        id: releaseLabels.id,
        labelId: releaseLabels.labelId,
        labelName: labels.name,
        catalogNumber: releaseLabels.catalogNumber,
      })
      .from(releaseLabels)
      .leftJoin(labels, eq(labels.id, releaseLabels.labelId))
      .where(eq(releaseLabels.releaseId, id))
      .orderBy(asc(releaseLabels.position)),
    listCredits(db, 'release', id),
    getMedia(db, id),
  ]);
  return {
    id: r.id,
    title: r.title,
    displayArtist: r.displayArtist,
    releaseDate: dateFromColumns(r, 'release'),
    owned: row.owned,
    releaseGroupId: r.releaseGroupId,
    country: r.country,
    barcode: r.barcode,
    packaging: r.packaging,
    status: r.status,
    notes: r.notes,
    origin: r.origin,
    locked: r.locked,
    labels: labelRows,
    credits,
    media,
  };
}

export async function listReleases(
  db: Db,
  opts: {
    q?: string | undefined;
    owned?: boolean | undefined;
    limit: number;
    cursor?: Cursor | undefined;
  },
) {
  const rows = await db
    .select({ r: releases, owned })
    .from(releases)
    .where(
      and(
        opts.q
          ? or(
              containsUnaccent(releases.title, opts.q),
              containsUnaccent(releases.displayArtist, opts.q),
              eq(releases.barcode, opts.q),
              exists(
                db
                  .select({ x: sql`1` })
                  .from(releaseLabels)
                  .where(
                    and(
                      eq(releaseLabels.releaseId, releases.id),
                      eq(releaseLabels.catalogNumber, opts.q),
                    ),
                  ),
              ),
            )
          : undefined,
        opts.owned === undefined ? undefined : opts.owned ? owned : sql`not ${owned}`,
        opts.cursor
          ? or(
              gt(releases.title, opts.cursor.key),
              and(eq(releases.title, opts.cursor.key), gt(releases.id, opts.cursor.id)),
            )
          : undefined,
      ),
    )
    .orderBy(asc(releases.title), asc(releases.id))
    .limit(opts.limit + 1);
  const result = page(rows, opts.limit, ({ r }) => ({ key: r.title, id: r.id }));
  return {
    items: result.items.map(({ r, owned }) => ({
      id: r.id,
      title: r.title,
      displayArtist: r.displayArtist,
      releaseDate: dateFromColumns(r, 'release'),
      owned,
    })),
    nextCursor: result.nextCursor,
  };
}

// ---------- scrittura ----------

async function assertGroup(tx: Tx, id: string | null | undefined) {
  if (!id) return;
  const [g] = await tx
    .select({ id: releaseGroups.id })
    .from(releaseGroups)
    .where(eq(releaseGroups.id, id));
  if (!g) throw unprocessable(`Il release group ${id} non esiste`, { releaseGroupId: id });
}

async function assertRecordingRef(tx: Tx, id: string) {
  const [r] = await tx
    .select({ id: recordings.id, performanceId: recordings.performanceId })
    .from(recordings)
    .where(eq(recordings.id, id));
  if (!r) throw unprocessable(`La recording ${id} non esiste`, { recordingId: id });
  return r;
}

async function insertDirectMapping(tx: Tx, trackId: string, refs: MusicRef[]) {
  if (!refs.length) return;
  await tx.insert(releaseTrackWorks).values(
    refs.map((w, i) => ({
      releaseTrackId: trackId,
      workId: w.workId,
      workPartId: w.workPartId ?? null,
      position: i + 1,
    })),
  );
}

async function insertTrack(tx: Tx, mediumId: string, position: number, t: TrackIn) {
  if (t.recordingId) await assertRecordingRef(tx, t.recordingId);
  if (t.works) await assertMusicRefs(tx, t.works);
  const [row] = await tx
    .insert(releaseTracks)
    .values({
      releaseMediumId: mediumId,
      position,
      number: t.number ?? String(position),
      title: t.title ?? null,
      durationMs: t.durationMs ?? null,
      recordingId: t.recordingId ?? null,
    })
    .returning({ id: releaseTracks.id });
  if (!row) throw new Error('insert traccia fallito');
  await insertDirectMapping(tx, row.id, t.works ?? []);
}

const releaseColumns = (input: ReleasePatch) => ({
  ...(input.title !== undefined ? { title: input.title } : {}),
  ...(input.displayArtist !== undefined ? { displayArtist: input.displayArtist } : {}),
  ...(input.releaseGroupId !== undefined ? { releaseGroupId: input.releaseGroupId } : {}),
  ...dateToColumns('release', input.releaseDate),
  ...(input.country !== undefined ? { country: input.country } : {}),
  ...(input.barcode !== undefined ? { barcode: input.barcode } : {}),
  ...(input.packaging !== undefined ? { packaging: input.packaging } : {}),
  ...(input.status !== undefined ? { status: input.status } : {}),
  ...(input.notes !== undefined ? { notes: input.notes } : {}),
});

/** Release completa in una transazione: o tutto o niente. */
export async function createRelease(db: Db, input: ReleaseCreate) {
  return db.transaction(async (tx) => {
    await assertGroup(tx, input.releaseGroupId);
    const [r] = await tx
      .insert(releases)
      .values({ title: input.title, ...releaseColumns(input), origin: 'MANUAL' })
      .returning({ id: releases.id });
    if (!r) throw new Error('insert release fallito');

    for (const [i, l] of (input.labels ?? []).entries()) {
      if (l.labelId) {
        const [found] = await tx
          .select({ id: labels.id })
          .from(labels)
          .where(eq(labels.id, l.labelId));
        if (!found)
          throw unprocessable(`L'etichetta ${l.labelId} non esiste`, { labelId: l.labelId });
      }
      await tx.insert(releaseLabels).values({
        releaseId: r.id,
        labelId: l.labelId ?? null,
        catalogNumber: l.catalogNumber ?? null,
        position: i + 1,
      });
    }
    for (const [i, c] of (input.credits ?? []).entries()) {
      const { instrumentId: _, ...cols } = await creditColumns(tx, c, 'release', i + 1);
      await tx.insert(releaseCredits).values({ releaseId: r.id, ...cols });
    }
    for (const [mi, m] of input.media.entries()) {
      const [medium] = await tx
        .insert(releaseMedia)
        .values({ releaseId: r.id, position: mi + 1, format: m.format, title: m.title ?? null })
        .returning({ id: releaseMedia.id });
      if (!medium) throw new Error('insert supporto fallito');
      for (const [ti, t] of m.tracks.entries()) await insertTrack(tx, medium.id, ti + 1, t);
    }
    return getRelease(tx, r.id);
  });
}

export async function updateRelease(db: Db, id: string, patch: ReleasePatch) {
  return db.transaction(async (tx) => {
    await assertRelease(tx, id);
    await assertGroup(tx, patch.releaseGroupId);
    await tx
      .update(releases)
      .set({ ...releaseColumns(patch), locked: true, updatedAt: new Date() })
      .where(eq(releases.id, id));
    return getRelease(tx, id);
  });
}

/** Una release posseduta, o con file collegati alle tracce, non si cancella (409). */
export async function deleteRelease(db: Db, id: string) {
  const deleted = await db
    .delete(releases)
    .where(eq(releases.id, id))
    .returning({ id: releases.id });
  if (!deleted.length) throw notFound('La release', id);
}

/**
 * Modifica una traccia. Regola D-07: una traccia ha una sola fonte per il contenuto musicale.
 * - collegare una recording sposta il mapping diretto in recording_works (stessa transazione);
 * - scollegarla copia il contenuto della recording nel mapping diretto, così la traccia non lo perde;
 * - `works` sostituisce il mapping diretto ed è ammesso solo senza recording.
 */
export async function updateTrack(
  db: Db,
  releaseId: string,
  trackId: string,
  patch: TrackPatch,
): Promise<TrackOut> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({ t: releaseTracks })
      .from(releaseTracks)
      .innerJoin(releaseMedia, eq(releaseMedia.id, releaseTracks.releaseMediumId))
      .where(and(eq(releaseTracks.id, trackId), eq(releaseMedia.releaseId, releaseId)));
    if (!current) throw notFound('La traccia', trackId);
    const t = current.t;
    const recordingId = patch.recordingId !== undefined ? patch.recordingId : t.recordingId;
    if (patch.works && recordingId) {
      throw unprocessable(
        'La traccia ha una recording: il contenuto si modifica sulla recording (D-07)',
        {
          code: 'TRACK_HAS_RECORDING',
        },
      );
    }

    if (patch.recordingId !== undefined && patch.recordingId !== t.recordingId) {
      const direct = await tx
        .select({ workId: releaseTrackWorks.workId, workPartId: releaseTrackWorks.workPartId })
        .from(releaseTrackWorks)
        .where(eq(releaseTrackWorks.releaseTrackId, trackId))
        .orderBy(asc(releaseTrackWorks.position));

      if (patch.recordingId) {
        const rec = await assertRecordingRef(tx, patch.recordingId);
        if (direct.length) {
          assertSameWork(await performanceWork(tx, rec.performanceId), direct);
          const existing = await tx.$count(recordingWorks, eq(recordingWorks.recordingId, rec.id));
          await tx
            .insert(recordingWorks)
            .values(
              direct.map((d, i) => ({ recordingId: rec.id, ...d, position: existing + i + 1 })),
            )
            .onConflictDoNothing();
          await tx.delete(releaseTrackWorks).where(eq(releaseTrackWorks.releaseTrackId, trackId));
        }
      } else if (t.recordingId && !patch.works) {
        const fromRec = await tx
          .select({ workId: recordingWorks.workId, workPartId: recordingWorks.workPartId })
          .from(recordingWorks)
          .where(eq(recordingWorks.recordingId, t.recordingId))
          .orderBy(asc(recordingWorks.position));
        await insertDirectMapping(tx, trackId, fromRec);
      }
    }

    if (patch.works) {
      await assertMusicRefs(tx, patch.works);
      await tx.delete(releaseTrackWorks).where(eq(releaseTrackWorks.releaseTrackId, trackId));
      await insertDirectMapping(tx, trackId, patch.works);
    }

    const set = {
      ...(patch.recordingId !== undefined ? { recordingId: patch.recordingId } : {}),
      ...(patch.number !== undefined ? { number: patch.number } : {}),
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.durationMs !== undefined ? { durationMs: patch.durationMs } : {}),
    };
    // una PATCH che tocca solo il mapping non ha colonne da aggiornare sulla traccia
    if (Object.keys(set).length)
      await tx.update(releaseTracks).set(set).where(eq(releaseTracks.id, trackId));
    await tx
      .update(releases)
      .set({ locked: true, updatedAt: new Date() })
      .where(eq(releases.id, releaseId));

    const [out] = await tracksOf(tx, [t.releaseMediumId]).then((all) =>
      all.filter((x) => x.track.id === trackId),
    );
    if (!out) throw new Error('traccia non ritrovata');
    return out.track;
  });
}
