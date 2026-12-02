import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, expectPgError, PG, type TestDatabase } from '../testing.ts';
import { workParts, workPartTypes, works } from './catalog.ts';
import {
  recordings,
  recordingWorks,
  releaseMedia,
  releases,
  releaseTracks,
  releaseTrackWorks,
} from './discography.ts';
import {
  fileAnalysis,
  fileTrackLinks,
  libraryReleases,
  mediaFiles,
  ownedWorkReleases,
  ownedWorks,
} from './library.ts';
import { fileLocations, storageLocations } from './storage.ts';

let t: TestDatabase;
let movementType: string;

beforeAll(async () => {
  t = await createTestDatabase();
  const [m] = await t.db.select().from(workPartTypes).where(eq(workPartTypes.code, 'MOVEMENT'));
  movementType = m?.id as string;
});
afterAll(() => t.drop());

const one = <T>(rows: T[]): T => {
  const [r] = rows;
  if (!r) throw new Error('nessuna riga');
  return r;
};
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

const newWork = async (title: string) => {
  const w = one(await t.db.insert(works).values({ title }).returning());
  const p = one(
    await t.db
      .insert(workParts)
      .values({ workId: w.id, position: 1, number: 'I', partTypeId: movementType })
      .returning(),
  );
  return { w, p };
};

/** Release con un CD e `n` tracce vuote. */
const newRelease = async (title: string, n: number) => {
  const r = one(await t.db.insert(releases).values({ title }).returning());
  const cd = one(
    await t.db
      .insert(releaseMedia)
      .values({ releaseId: r.id, position: 1, format: 'CD' })
      .returning(),
  );
  const tracks = await t.db
    .insert(releaseTracks)
    .values(Array.from({ length: n }, (_, i) => ({ releaseMediumId: cd.id, position: i + 1 })))
    .returning();
  return { r, cd, tracks };
};

const newFile = async (name: string, extra: Partial<typeof mediaFiles.$inferInsert> = {}) =>
  one(
    await t.db
      .insert(mediaFiles)
      .values({ sha256: sha(name), sizeBytes: 1000, originalFilename: name, ...extra })
      .returning(),
  );

describe('catalogo personale: owned_works (D-06)', () => {
  it('contiene esattamente le works raggiungibili dalle release possedute, per entrambe le vie', async () => {
    const viaRecording = await newWork('Sinfonia n. 5');
    const viaDirect = await newWork('Sinfonia n. 7');
    const notOwned = await newWork('Sinfonia n. 9');

    const owned = await newRelease('Sinfonie 5 & 7', 2);
    const rec = one(
      await t.db.insert(recordings).values({ title: 'I. Allegro con brio' }).returning(),
    );
    await t.db
      .insert(recordingWorks)
      .values({ recordingId: rec.id, workId: viaRecording.w.id, workPartId: viaRecording.p.id });
    await t.db
      .update(releaseTracks)
      .set({ recordingId: rec.id })
      .where(eq(releaseTracks.id, owned.tracks[0]?.id as string));
    await t.db
      .insert(releaseTrackWorks)
      .values({ releaseTrackId: owned.tracks[1]?.id as string, workId: viaDirect.w.id });

    const other = await newRelease('Sinfonia n. 9 (non posseduta)', 1);
    await t.db
      .insert(releaseTrackWorks)
      .values({ releaseTrackId: other.tracks[0]?.id as string, workId: notOwned.w.id });

    const before = (await t.db.select().from(ownedWorks)).map((r) => r.workId);
    expect(before).not.toContain(viaRecording.w.id);

    await t.db.insert(libraryReleases).values({ releaseId: owned.r.id, ownershipType: 'PHYSICAL' });
    const after = (await t.db.select().from(ownedWorks)).map((r) => r.workId);
    expect(after).toContain(viaRecording.w.id);
    expect(after).toContain(viaDirect.w.id);
    expect(after).not.toContain(notOwned.w.id);

    const pairs = await t.db
      .select()
      .from(ownedWorkReleases)
      .where(eq(ownedWorkReleases.releaseId, owned.r.id));
    expect(pairs).toHaveLength(2);

    // togliere la release dalla libreria toglie le works dal catalogo personale, non dal database
    await t.db.delete(libraryReleases).where(eq(libraryReleases.releaseId, owned.r.id));
    expect((await t.db.select().from(ownedWorks)).map((r) => r.workId)).not.toContain(
      viaRecording.w.id,
    );
    expect(await t.db.$count(works, eq(works.id, viaRecording.w.id))).toBe(1);
  });

  it('una release si possiede una volta sola e non si cancella finché è posseduta', async () => {
    const { r } = await newRelease('Posseduta', 1);
    await t.db.insert(libraryReleases).values({ releaseId: r.id, ownershipType: 'RIP' });
    await expectPgError(
      () => t.db.insert(libraryReleases).values({ releaseId: r.id, ownershipType: 'PHYSICAL' }),
      PG.UNIQUE_VIOLATION,
      'library_releases_release_id_key',
    );
    await expectPgError(
      () => t.db.delete(releases).where(eq(releases.id, r.id)),
      PG.FOREIGN_KEY_VIOLATION,
    );
  });
});

describe('media_files (D-18)', () => {
  it('un file senza corrispondenza è valido e si collega in seguito a una traccia', async () => {
    const f = await newFile('01.flac');
    expect(f.importStatus).toBe('DISCOVERED');
    await t.db.update(mediaFiles).set({ importStatus: 'UNMATCHED' }).where(eq(mediaFiles.id, f.id));
    const { tracks } = await newRelease('Le quattro stagioni', 1);
    await t.db
      .insert(fileTrackLinks)
      .values({ mediaFileId: f.id, releaseTrackId: tracks[0]?.id as string });
    await t.db.update(mediaFiles).set({ importStatus: 'LINKED' }).where(eq(mediaFiles.id, f.id));
  });

  it('stessi byte = stesso media_file', async () => {
    await newFile('copia.flac');
    await expectPgError(() => newFile('copia.flac'), PG.UNIQUE_VIOLATION, 'media_files_sha256_key');
  });

  it('stesso audio con tag diversi: due file, stesso audio_hash ammesso', async () => {
    const audio = sha('stesso audio');
    await newFile('originale.flac', { audioHash: audio });
    await newFile('ritaggato.flac', { audioHash: audio });
    expect(await t.db.$count(mediaFiles, eq(mediaFiles.audioHash, audio))).toBe(2);
  });

  it('valida hash, stato e valori tecnici', async () => {
    await expectPgError(
      () => t.db.insert(mediaFiles).values({ sha256: 'ABC', sizeBytes: 1 }),
      PG.CHECK_VIOLATION,
      'media_files_sha256_format',
    );
    await expectPgError(
      () => newFile('x', { importStatus: 'BROKEN' as 'ERROR' }),
      PG.CHECK_VIOLATION,
      'media_files_import_status_valid',
    );
    await expectPgError(
      () => newFile('y', { sampleRate: 0 }),
      PG.CHECK_VIOLATION,
      'media_files_technical_values_valid',
    );
  });

  it('un file continuo si collega a più tracce con gli offset del cue sheet', async () => {
    const f = await newFile('Goldberg.flac', { durationMs: 4_071_000 });
    const { tracks } = await newRelease('Goldberg-Variationen', 3);
    await t.db.insert(fileTrackLinks).values([
      { mediaFileId: f.id, releaseTrackId: tracks[0]?.id as string, startMs: 0, endMs: 228_000 },
      {
        mediaFileId: f.id,
        releaseTrackId: tracks[1]?.id as string,
        startMs: 228_000,
        endMs: 340_000,
      },
      { mediaFileId: f.id, releaseTrackId: tracks[2]?.id as string, startMs: 340_000 },
    ]);
    const z = await newFile('z.flac');
    await expectPgError(
      () =>
        t.db.insert(fileTrackLinks).values({
          mediaFileId: z.id,
          releaseTrackId: tracks[0]?.id as string,
          startMs: 500,
          endMs: 100,
        }),
      PG.CHECK_VIOLATION,
      'file_track_links_offsets_valid',
    );
    await expectPgError(
      () =>
        t.db.insert(fileTrackLinks).values({
          mediaFileId: f.id,
          releaseTrackId: tracks[0]?.id as string,
          startMs: 1,
          endMs: 2,
        }),
      PG.UNIQUE_VIOLATION,
      'file_track_links_file_track_key',
    );
  });

  it('solo fine senza inizio non è un offset valido', async () => {
    const f = await newFile('solo-fine.flac');
    const { tracks } = await newRelease('x', 1);
    await expectPgError(
      () =>
        t.db
          .insert(fileTrackLinks)
          .values({ mediaFileId: f.id, releaseTrackId: tracks[0]?.id as string, endMs: 100 }),
      PG.CHECK_VIOLATION,
      'file_track_links_offsets_valid',
    );
  });

  it('un collegamento confermato impedisce di cancellare la traccia', async () => {
    const f = await newFile('collegato.flac');
    const { r, tracks } = await newRelease('Con file collegati', 1);
    await t.db
      .insert(fileTrackLinks)
      .values({ mediaFileId: f.id, releaseTrackId: tracks[0]?.id as string });
    await expectPgError(
      () => t.db.delete(releases).where(eq(releases.id, r.id)),
      PG.FOREIGN_KEY_VIOLATION,
    );
  });

  it('analisi versionate per analizzatore', async () => {
    const f = await newFile('analizzato.flac');
    await t.db.insert(fileAnalysis).values([
      { mediaFileId: f.id, analyzer: 'ffprobe', analyzerVersion: '7.1', result: { ok: true } },
      { mediaFileId: f.id, analyzer: 'ffprobe', analyzerVersion: '9.0', result: { ok: true } },
    ]);
    await expectPgError(
      () =>
        t.db
          .insert(fileAnalysis)
          .values({ mediaFileId: f.id, analyzer: 'ffprobe', analyzerVersion: '9.0', result: {} }),
      PG.UNIQUE_VIOLATION,
      'file_analysis_file_analyzer_version_key',
    );
  });
});

describe('storage', () => {
  const location = async (name: string, configuration: Record<string, unknown> = {}) =>
    one(
      await t.db
        .insert(storageLocations)
        .values({ name, storageType: 'LOCAL_FILESYSTEM', configuration })
        .returning(),
    );

  it('più copie dello stesso file, una sola primaria', async () => {
    const f = await newFile('beethoven-5-1.flac');
    const nas = await location('NAS');
    const s3 = one(
      await t.db
        .insert(storageLocations)
        .values({
          name: 'Backup S3',
          storageType: 'S3_COMPATIBLE',
          configuration: { bucket: 'musica', env_prefix: 'S3_BACKUP' },
        })
        .returning(),
    );
    await t.db.insert(fileLocations).values([
      {
        mediaFileId: f.id,
        storageLocationId: nas.id,
        objectKey: 'Beethoven/01.flac',
        isPrimary: true,
      },
      { mediaFileId: f.id, storageLocationId: s3.id, objectKey: 'musica/Beethoven/01.flac' },
    ]);
    await expectPgError(
      () =>
        t.db.insert(fileLocations).values({
          mediaFileId: f.id,
          storageLocationId: s3.id,
          objectKey: 'altra/copia.flac',
          isPrimary: true,
        }),
      PG.UNIQUE_VIOLATION,
      'file_locations_one_primary_per_file',
    );
    const altro = await newFile('altro.flac');
    await expectPgError(
      () =>
        t.db.insert(fileLocations).values({
          mediaFileId: altro.id,
          storageLocationId: nas.id,
          objectKey: 'Beethoven/01.flac',
        }),
      PG.UNIQUE_VIOLATION,
      'file_locations_location_key_key',
    );
  });

  it.each([
    ['path assoluto', '/home/utente/musica/01.flac'],
    ['risalita di cartella', 'Beethoven/../../etc/passwd'],
    ['risalita iniziale', '../fuori.flac'],
    ['vuota', '  '],
  ])('rifiuta un object_key non relativo: %s', async (_, objectKey) => {
    const f = await newFile(`key-${objectKey}`);
    const loc = await location(`loc-${objectKey}`);
    await expectPgError(
      () =>
        t.db
          .insert(fileLocations)
          .values({ mediaFileId: f.id, storageLocationId: loc.id, objectKey }),
      PG.CHECK_VIOLATION,
      'file_locations_object_key_relative',
    );
  });

  it('ammette nomi con due punti che non sono una risalita', async () => {
    const f = await newFile('puntini');
    const loc = await location('loc-puntini');
    await t.db.insert(fileLocations).values({
      mediaFileId: f.id,
      storageLocationId: loc.id,
      objectKey: 'Bach/..Variatio 1...flac',
    });
  });

  it.each([
    { secret_access_key: 'abc' },
    { password: 'x' },
    { AccessKey: 'x' },
    { api_token: 'x' },
    { nested: { credentials: 'x' } },
  ])('rifiuta segreti nella configurazione: %j', async (configuration) => {
    await expectPgError(
      () => location(`segreti-${JSON.stringify(configuration)}`, configuration),
      PG.CHECK_VIOLATION,
      'storage_locations_no_secrets',
    );
  });

  it('eliminare un media_file elimina copie e collegamenti, non le tracce', async () => {
    const f = await newFile('da-eliminare.flac');
    const loc = await location('loc-eliminare');
    const { tracks } = await newRelease('Resta', 1);
    await t.db
      .insert(fileLocations)
      .values({ mediaFileId: f.id, storageLocationId: loc.id, objectKey: 'x.flac' });
    await t.db
      .insert(fileTrackLinks)
      .values({ mediaFileId: f.id, releaseTrackId: tracks[0]?.id as string });
    await t.db.delete(mediaFiles).where(eq(mediaFiles.id, f.id));
    expect(await t.db.$count(fileLocations, eq(fileLocations.mediaFileId, f.id))).toBe(0);
    expect(await t.db.$count(releaseTracks, eq(releaseTracks.id, tracks[0]?.id as string))).toBe(1);
  });

  it('non si elimina un provider che ha ancora copie', async () => {
    const f = await newFile('su-provider.flac');
    const loc = await location('loc-con-copie');
    await t.db
      .insert(fileLocations)
      .values({ mediaFileId: f.id, storageLocationId: loc.id, objectKey: 'y.flac' });
    await expectPgError(
      () => t.db.delete(storageLocations).where(eq(storageLocations.id, loc.id)),
      PG.FOREIGN_KEY_VIOLATION,
    );
  });
});
