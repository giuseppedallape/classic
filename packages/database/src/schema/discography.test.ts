import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, expectPgError, PG, type TestDatabase } from '../testing.ts';
import { dramaticRoles, workParts, workPartTypes, works } from './catalog.ts';
import {
  labels,
  performanceCast,
  performanceCredits,
  performances,
  recordingCredits,
  recordingEffectiveCredits,
  recordings,
  recordingWorks,
  releaseLabels,
  releaseMedia,
  releases,
  releaseTracks,
  releaseTrackWorks,
} from './discography.ts';
import { agents, creditRoles } from './people.ts';

let t: TestDatabase;
const role: Record<string, string> = {};
const partType: Record<string, string> = {};

beforeAll(async () => {
  t = await createTestDatabase();
  for (const r of await t.db.select().from(creditRoles)) role[r.code] = r.id;
  for (const r of await t.db.select().from(workPartTypes)) partType[r.code] = r.id;
});
afterAll(() => t.drop());

const one = <T>(rows: T[]): T => {
  const [r] = rows;
  if (!r) throw new Error('nessuna riga');
  return r;
};

const agent = async (name: string, kind: 'PERSON' | 'ENSEMBLE' = 'PERSON') =>
  one(await t.db.insert(agents).values({ agentKind: kind, name, sortName: name }).returning());

/** Una Traviata ridotta: atto I con recitativo e aria, due personaggi. */
async function traviata() {
  const work = one(await t.db.insert(works).values({ title: 'La traviata' }).returning());
  const part = async (
    title: string,
    position: number,
    type: string,
    parentId: string | null = null,
  ) =>
    one(
      await t.db
        .insert(workParts)
        .values({
          workId: work.id,
          parentId,
          title,
          position,
          partTypeId: partType[type] as string,
        })
        .returning(),
    );
  const act1 = await part('Atto primo', 1, 'ACT');
  const scena = await part('È strano!', 1, 'RECITATIVE', act1.id);
  const aria = await part("Ah, fors'è lui", 2, 'ARIA', act1.id);
  const violetta = one(
    await t.db
      .insert(dramaticRoles)
      .values({ workId: work.id, name: 'Violetta Valéry' })
      .returning(),
  );
  const alfredo = one(
    await t.db
      .insert(dramaticRoles)
      .values({ workId: work.id, name: 'Alfredo Germont' })
      .returning(),
  );
  return { work, act1, scena, aria, violetta, alfredo };
}

describe('performances e cast (D-05, D-11)', () => {
  it('registra una performance con direttore, orchestra e cast', async () => {
    const tr = await traviata();
    const p = one(
      await t.db
        .insert(performances)
        .values({
          workId: tr.work.id,
          performanceType: 'LIVE',
          dateBeginYear: 2004,
          dateBeginMonth: 1,
          dateBeginDay: 23,
        })
        .returning(),
    );
    const conductor = await agent('Benedetta Quarenghi');
    const orchestra = await agent('Orchestra del Teatro Comunale di Valdoria', 'ENSEMBLE');
    const soprano = await agent('Mirella Santangeli');
    await t.db.insert(performanceCredits).values([
      { performanceId: p.id, agentId: conductor.id, creditRoleId: role.CONDUCTOR as string },
      { performanceId: p.id, agentId: orchestra.id, creditRoleId: role.ORCHESTRA as string },
    ]);
    await t.db.insert(performanceCast).values({
      performanceId: p.id,
      workId: tr.work.id,
      dramaticRoleId: tr.violetta.id,
      agentId: soprano.id,
    });
    expect(await t.db.$count(performanceCast, eq(performanceCast.performanceId, p.id))).toBe(1);
  });

  it('rifiuta nel cast un personaggio di un’altra opera', async () => {
    const tr = await traviata();
    const other = await traviata();
    const p = one(await t.db.insert(performances).values({ workId: tr.work.id }).returning());
    const singer = await agent('Tenore');
    // work_id coerente con la performance, ma personaggio dell'altra work
    await expectPgError(
      () =>
        t.db.insert(performanceCast).values({
          performanceId: p.id,
          workId: tr.work.id,
          dramaticRoleId: other.alfredo.id,
          agentId: singer.id,
        }),
      PG.FOREIGN_KEY_VIOLATION,
      'performance_cast_role_same_work_fk',
    );
    // personaggio coerente con work_id, ma work_id diverso da quello della performance
    await expectPgError(
      () =>
        t.db.insert(performanceCast).values({
          performanceId: p.id,
          workId: other.work.id,
          dramaticRoleId: other.alfredo.id,
          agentId: singer.id,
        }),
      PG.FOREIGN_KEY_VIOLATION,
      'performance_cast_performance_fk',
    );
  });

  it('non permette di eliminare una work che ha esecuzioni', async () => {
    const tr = await traviata();
    await t.db.insert(performances).values({ workId: tr.work.id });
    await expectPgError(
      () => t.db.delete(works).where(eq(works.id, tr.work.id)),
      PG.FOREIGN_KEY_VIOLATION,
    );
  });

  it('valida tipo e date della performance', async () => {
    const tr = await traviata();
    await expectPgError(
      () =>
        t.db
          .insert(performances)
          .values({ workId: tr.work.id, dateBeginYear: 2005, dateEndYear: 2004 }),
      PG.CHECK_VIOLATION,
      'performances_date_begin_before_date_end',
    );
  });
});

describe('recordings e mapping verso le parti (D-07)', () => {
  it('una traccia "recitativo + aria" mappa due parti della stessa work', async () => {
    const tr = await traviata();
    const p = one(await t.db.insert(performances).values({ workId: tr.work.id }).returning());
    const rec = one(
      await t.db
        .insert(recordings)
        .values({ performanceId: p.id, title: "È strano! … Ah, fors'è lui", durationMs: 400_000 })
        .returning(),
    );
    await t.db.insert(recordingWorks).values([
      { recordingId: rec.id, workId: tr.work.id, workPartId: tr.scena.id, position: 1 },
      { recordingId: rec.id, workId: tr.work.id, workPartId: tr.aria.id, position: 2 },
    ]);
    expect(await t.db.$count(recordingWorks, eq(recordingWorks.recordingId, rec.id))).toBe(2);
  });

  it('rifiuta una parte che non appartiene alla work indicata', async () => {
    const a = await traviata();
    const b = await traviata();
    const rec = one(await t.db.insert(recordings).values({ title: 'x' }).returning());
    await expectPgError(
      () =>
        t.db
          .insert(recordingWorks)
          .values({ recordingId: rec.id, workId: a.work.id, workPartId: b.aria.id }),
      PG.FOREIGN_KEY_VIOLATION,
      'recording_works_part_same_work_fk',
    );
  });

  it('rifiuta lo stesso mapping due volte, anche per la work intera (NULLS NOT DISTINCT)', async () => {
    const tr = await traviata();
    const rec = one(await t.db.insert(recordings).values({ title: 'Opera completa' }).returning());
    await t.db.insert(recordingWorks).values({ recordingId: rec.id, workId: tr.work.id });
    await expectPgError(
      () => t.db.insert(recordingWorks).values({ recordingId: rec.id, workId: tr.work.id }),
      PG.UNIQUE_VIOLATION,
      'recording_works_unique_key',
    );
  });

  it('rifiuta una durata negativa', async () => {
    await expectPgError(
      () => t.db.insert(recordings).values({ title: 'x', durationMs: -1 }),
      PG.CHECK_VIOLATION,
      'recordings_duration_non_negative',
    );
  });
});

describe('crediti effettivi', () => {
  it('uniscono performance e recording; il credito della recording prevale', async () => {
    const tr = await traviata();
    const p = one(await t.db.insert(performances).values({ workId: tr.work.id }).returning());
    const conductor = await agent('Direttore');
    const producer = await agent('Produttore');
    await t.db.insert(performanceCredits).values([
      {
        performanceId: p.id,
        agentId: conductor.id,
        creditRoleId: role.CONDUCTOR as string,
        creditedAs: 'come da performance',
      },
      { performanceId: p.id, agentId: producer.id, creditRoleId: role.PRODUCER as string },
    ]);
    const rec = one(
      await t.db.insert(recordings).values({ performanceId: p.id, title: 'Preludio' }).returning(),
    );
    await t.db.insert(recordingCredits).values({
      recordingId: rec.id,
      agentId: conductor.id,
      creditRoleId: role.CONDUCTOR as string,
      creditedAs: 'come da traccia',
    });
    const credits = await t.db
      .select()
      .from(recordingEffectiveCredits)
      .where(eq(recordingEffectiveCredits.recordingId, rec.id));
    expect(credits.map((c) => [c.agentId, c.source, c.creditedAs]).sort()).toEqual(
      [
        [conductor.id, 'RECORDING', 'come da traccia'],
        [producer.id, 'PERFORMANCE', null],
      ].sort(),
    );
  });

  it('una recording senza performance ha solo i propri crediti', async () => {
    const rec = one(await t.db.insert(recordings).values({ title: 'Traccia sciolta' }).returning());
    const singer = await agent('Cantante');
    await t.db
      .insert(recordingCredits)
      .values({ recordingId: rec.id, agentId: singer.id, creditRoleId: role.SOLOIST as string });
    expect(
      await t.db.$count(
        recordingEffectiveCredits,
        eq(recordingEffectiveCredits.recordingId, rec.id),
      ),
    ).toBe(1);
  });
});

describe('releases, supporti e tracce (D-09)', () => {
  async function release(title = 'La traviata (Live)') {
    const r = one(await t.db.insert(releases).values({ title, country: 'IT' }).returning());
    const cd1 = one(
      await t.db
        .insert(releaseMedia)
        .values({ releaseId: r.id, position: 1, format: 'CD' })
        .returning(),
    );
    const cd2 = one(
      await t.db
        .insert(releaseMedia)
        .values({ releaseId: r.id, position: 2, format: 'CD' })
        .returning(),
    );
    return { r, cd1, cd2 };
  }

  it('due supporti con tracce ordinate; posizioni univoche per supporto', async () => {
    const { cd1, cd2 } = await release();
    await t.db.insert(releaseTracks).values([
      { releaseMediumId: cd1.id, position: 1, number: '1', title: 'Atto I: Preludio' },
      {
        releaseMediumId: cd1.id,
        position: 2,
        number: '2',
        title: "Atto I: Dell'invito trascorsa è già l'ora",
      },
      {
        releaseMediumId: cd2.id,
        position: 1,
        number: '1',
        title: 'Atto II: Avrem lieta di maschere la notte',
      },
    ]);
    await expectPgError(
      () => t.db.insert(releaseTracks).values({ releaseMediumId: cd1.id, position: 2 }),
      PG.UNIQUE_VIOLATION,
      'release_tracks_medium_position_key',
    );
    await expectPgError(
      () =>
        t.db.insert(releaseMedia).values({ releaseId: cd1.releaseId, position: 2, format: 'CD' }),
      PG.UNIQUE_VIOLATION,
      'release_media_release_position_key',
    );
  });

  it('due etichette con numeri di catalogo diversi; almeno uno dei due campi', async () => {
    const { r } = await release('Cofanetto in coedizione');
    const l1 = one(
      await t.db
        .insert(labels)
        .values({ name: 'Fixture Classics', sortName: 'Fixture Classics' })
        .returning(),
    );
    const l2 = one(
      await t.db
        .insert(labels)
        .values({ name: 'Etichetta di Prova', sortName: 'Etichetta di Prova' })
        .returning(),
    );
    await t.db.insert(releaseLabels).values([
      { releaseId: r.id, labelId: l1.id, catalogNumber: 'FXC 40112', position: 1 },
      { releaseId: r.id, labelId: l2.id, catalogNumber: 'EDP 2004-2', position: 2 },
      { releaseId: r.id, catalogNumber: 'SENZA ETICHETTA', position: 3 },
    ]);
    await expectPgError(
      () => t.db.insert(releaseLabels).values({ releaseId: r.id }),
      PG.CHECK_VIOLATION,
      'release_labels_label_or_catalog_number',
    );
  });

  it('traccia senza recording con mapping diretto a una parte', async () => {
    const tr = await traviata();
    const { cd1 } = await release();
    const track = one(
      await t.db
        .insert(releaseTracks)
        .values({ releaseMediumId: cd1.id, position: 5, title: "È strano! … Ah, fors'è lui" })
        .returning(),
    );
    expect(track.recordingId).toBeNull();
    await t.db.insert(releaseTrackWorks).values([
      { releaseTrackId: track.id, workId: tr.work.id, workPartId: tr.scena.id, position: 1 },
      { releaseTrackId: track.id, workId: tr.work.id, workPartId: tr.aria.id, position: 2 },
    ]);
    const other = await traviata();
    await expectPgError(
      () =>
        t.db
          .insert(releaseTrackWorks)
          .values({ releaseTrackId: track.id, workId: tr.work.id, workPartId: other.aria.id }),
      PG.FOREIGN_KEY_VIOLATION,
      'release_track_works_part_same_work_fk',
    );
  });

  it('la stessa recording compare in due release (ristampa rimasterizzata, D-08)', async () => {
    const rec = one(
      await t.db
        .insert(recordings)
        .values({ title: 'Sinfonia n. 5: I. Allegro con brio' })
        .returning(),
    );
    const original = await release('Symphonien Nr. 5 & 7 (1998)');
    const remaster = await release('Symphonien Nr. 5 & 7 (Remastered 2018)');
    await t.db.insert(releaseTracks).values([
      { releaseMediumId: original.cd1.id, position: 1, recordingId: rec.id },
      { releaseMediumId: remaster.cd1.id, position: 1, recordingId: rec.id },
    ]);
    expect(await t.db.$count(releaseTracks, eq(releaseTracks.recordingId, rec.id))).toBe(2);
  });

  it('eliminare una release elimina supporti e tracce ma non le recordings', async () => {
    const rec = one(await t.db.insert(recordings).values({ title: 'Da conservare' }).returning());
    const { r, cd1 } = await release('Da eliminare');
    await t.db
      .insert(releaseTracks)
      .values({ releaseMediumId: cd1.id, position: 1, recordingId: rec.id });
    await t.db.delete(releases).where(eq(releases.id, r.id));
    expect(await t.db.$count(releaseMedia, eq(releaseMedia.releaseId, r.id))).toBe(0);
    expect(await t.db.$count(recordings, eq(recordings.id, rec.id))).toBe(1);
  });

  it('non permette di eliminare una recording usata da una traccia', async () => {
    const rec = one(await t.db.insert(recordings).values({ title: 'Usata' }).returning());
    const { cd1 } = await release();
    await t.db
      .insert(releaseTracks)
      .values({ releaseMediumId: cd1.id, position: 1, recordingId: rec.id });
    await expectPgError(
      () => t.db.delete(recordings).where(eq(recordings.id, rec.id)),
      PG.FOREIGN_KEY_VIOLATION,
    );
  });

  it('valida paese, stato e formato', async () => {
    await expectPgError(
      () => t.db.insert(releases).values({ title: 'x', country: 'Italia' }),
      PG.CHECK_VIOLATION,
      'releases_country_format',
    );
    await expectPgError(
      () => t.db.insert(releases).values({ title: 'x', status: 'LEAKED' as 'OFFICIAL' }),
      PG.CHECK_VIOLATION,
      'releases_status_valid',
    );
    const { r } = await release();
    await expectPgError(
      () =>
        t.db
          .insert(releaseMedia)
          .values({ releaseId: r.id, position: 9, format: 'MINIDISC' as 'CD' }),
      PG.CHECK_VIOLATION,
      'release_media_format_valid',
    );
  });
});
