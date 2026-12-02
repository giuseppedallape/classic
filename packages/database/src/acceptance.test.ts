// Criteri di accettazione del database (SPEC §9) verificati sull'intera libreria finta.
// I vincoli singoli sono provati nei test di ogni schema; qui si guarda il modello nel suo insieme.

import { readFileSync } from 'node:fs';
import { and, eq, inArray, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type FakeLibraryIds,
  type FakeLibraryManifest,
  loadFakeLibrary,
  readFakeLibraryManifest,
} from './fixtures/fake-library.ts';
import { MIGRATIONS_FOLDER, migrateDatabase } from './migrate.ts';
import {
  agents,
  catalogues,
  creditRoles,
  dramaticRoles,
  ensembles,
  ownedWorks,
  performanceCast,
  performanceCredits,
  performances,
  persons,
  recordings,
  recordingWorks,
  releaseLabels,
  releaseMedia,
  releaseTracks,
  releaseTrackWorks,
  voiceTypes,
  workCatalogueNumbers,
  workCredits,
  workParts,
  works,
  workTitles,
} from './schema/index.ts';
import { SEED_SIZES, seedDatabase } from './seed/index.ts';
import { createTestDatabase, type TestDatabase } from './testing.ts';

let t: TestDatabase;
let manifest: FakeLibraryManifest;
let ids: FakeLibraryIds;

beforeAll(async () => {
  t = await createTestDatabase();
  manifest = readFakeLibraryManifest();
  ids = await loadFakeLibrary(t.db, manifest);
});
afterAll(() => t.drop());

const work = (key: string) => {
  const w = ids.works.get(key);
  if (!w) throw new Error(`work non caricata: ${key}`);
  return w;
};

describe('SPEC §9 — criteri di accettazione', () => {
  it('1. le migrazioni si riapplicano senza effetti e sono tutte registrate', async () => {
    await migrateDatabase(t.url);
    const journal = JSON.parse(readFileSync(`${MIGRATIONS_FOLDER}/meta/_journal.json`, 'utf8')) as {
      entries: unknown[];
    };
    const [row] = await t.db.execute<{ n: number }>(
      sql`select count(*)::int as n from drizzle.__drizzle_migrations`,
    );
    expect(row?.n).toBe(journal.entries.length);
  });

  it('2. il seed resta idempotente anche con i dati caricati', async () => {
    expect(await seedDatabase(t.db)).toEqual(SEED_SIZES);
  });

  it('3. compositore, work, numeri BWV/KV/Op. e crediti multipli', async () => {
    const goldberg = work('bach-goldberg');
    const [bwv] = await t.db
      .select({
        number: workCatalogueNumbers.number,
        code: catalogues.code,
        primary: workCatalogueNumbers.isPrimary,
      })
      .from(workCatalogueNumbers)
      .innerJoin(catalogues, eq(catalogues.id, workCatalogueNumbers.catalogueId))
      .where(eq(workCatalogueNumbers.workId, goldberg.id));
    expect(bwv).toEqual({ number: '988', code: 'BWV', primary: true });

    const traviataCredits = await t.db
      .select({ name: agents.name, role: creditRoles.code })
      .from(workCredits)
      .innerJoin(agents, eq(agents.id, workCredits.agentId))
      .innerJoin(creditRoles, eq(creditRoles.id, workCredits.creditRoleId))
      .where(eq(workCredits.workId, work('verdi-traviata').id))
      .orderBy(workCredits.position);
    expect(traviataCredits).toEqual([
      { name: 'Giuseppe Verdi', role: 'COMPOSER' },
      { name: 'Francesco Maria Piave', role: 'LIBRETTIST' },
    ]);

    // Vivaldi: RV e Op. sulla stessa work
    const vivaldi = await t.db
      .select({ code: catalogues.code })
      .from(workCatalogueNumbers)
      .innerJoin(catalogues, eq(catalogues.id, workCatalogueNumbers.catalogueId))
      .where(eq(workCatalogueNumbers.workId, work('vivaldi-primavera').id));
    expect(vivaldi.map((r) => r.code).sort()).toEqual(['OP', 'RV']);
  });

  it('3b. i cataloghi legati a un compositore vengono collegati al suo agente (D-20)', async () => {
    const rows = await t.db
      .select({ code: catalogues.code, agent: agents.name })
      .from(catalogues)
      .leftJoin(agents, eq(agents.id, catalogues.agentId))
      .where(inArray(catalogues.code, ['BWV', 'KV', 'RV', 'D', 'HWV', 'OP']));
    expect(Object.fromEntries(rows.map((r) => [r.code, r.agent]))).toEqual({
      BWV: 'Johann Sebastian Bach',
      KV: 'Wolfgang Amadeus Mozart',
      RV: 'Antonio Vivaldi',
      D: 'Franz Schubert',
      HWV: null, // Händel non è nella libreria
      OP: null, // generico
    });
  });

  it('4. op. 27 di Chopin e di Beethoven coesistono e si distinguono per compositore', async () => {
    const rows = await t.db
      .select({ number: workCatalogueNumbers.number, composer: agents.name })
      .from(workCatalogueNumbers)
      .innerJoin(catalogues, eq(catalogues.id, workCatalogueNumbers.catalogueId))
      .innerJoin(workCredits, eq(workCredits.workId, workCatalogueNumbers.workId))
      .innerJoin(creditRoles, eq(creditRoles.id, workCredits.creditRoleId))
      .innerJoin(agents, eq(agents.id, workCredits.agentId))
      .where(
        and(
          eq(catalogues.code, 'OP'),
          eq(creditRoles.code, 'COMPOSER'),
          like(workCatalogueNumbers.numberSort, '000027 %'),
        ),
      )
      .orderBy(workCatalogueNumbers.numberSort, agents.name);
    expect(rows).toEqual([
      { number: '27 No. 1', composer: 'Fryderyk Chopin' },
      { number: '27 No. 2', composer: 'Fryderyk Chopin' },
      { number: '27 No. 2', composer: 'Ludwig van Beethoven' },
    ]);
  });

  it('5–6. La traviata: atti, scene, arie e recitativi; personaggi con registro vocale', async () => {
    const tr = work('verdi-traviata');
    const [depth] = await t.db.execute<{ d: number }>(sql`
      with recursive tree(id, depth) as (
        select id, 1 from catalog.work_parts where work_id = ${tr.id} and parent_id is null
        union all
        select p.id, tree.depth + 1 from catalog.work_parts p join tree on p.parent_id = tree.id
      ) select max(depth)::int as d from tree`);
    expect(depth?.d).toBe(3); // atto → scena → numero, nell'atto secondo

    const types = await t.db.execute<{ code: string }>(sql`
      select distinct t.code from catalog.work_parts p
      join catalog.work_part_types t on t.id = p.part_type_id where p.work_id = ${tr.id}`);
    expect(types.map((r) => r.code).sort()).toEqual(
      ['ACT', 'ARIA', 'CHORUS', 'NUMBER', 'RECITATIVE', 'SCENE'].sort(),
    );

    const roles = await t.db
      .select({ name: dramaticRoles.name, voice: voiceTypes.code })
      .from(dramaticRoles)
      .innerJoin(voiceTypes, eq(voiceTypes.id, dramaticRoles.voiceTypeId))
      .where(eq(dramaticRoles.workId, tr.id))
      .orderBy(dramaticRoles.position);
    expect(roles[0]).toEqual({ name: 'Violetta Valéry', voice: 'SOPRANO' });
    expect(roles).toHaveLength(6);
  });

  it('6b. titoli multilingua: "flauto magico" trova Die Zauberflöte', async () => {
    const found = await t.db
      .selectDistinct({ workId: workTitles.workId })
      .from(workTitles)
      .where(
        sql`public.f_unaccent(lower(${workTitles.title})) % public.f_unaccent(lower(${'flauto magico'}))`,
      );
    expect(found.map((r) => r.workId)).toContain(work('mozart-kv620').id);
  });

  it('6c. le Goldberg hanno aria, 30 variazioni e aria da capo', async () => {
    expect(await t.db.$count(workParts, eq(workParts.workId, work('bach-goldberg').id))).toBe(32);
  });

  it('7. performance della Traviata con direttore, orchestra, coro e cast', async () => {
    const tr = work('verdi-traviata');
    const [perf] = await t.db.select().from(performances).where(eq(performances.workId, tr.id));
    expect(perf).toMatchObject({
      performanceType: 'LIVE',
      dateBeginYear: 2004,
      dateBeginMonth: 1,
      dateBeginDay: 23,
      venue: 'Teatro Comunale di Valdoria',
    });
    const credits = await t.db
      .select({ role: creditRoles.code })
      .from(performanceCredits)
      .innerJoin(creditRoles, eq(creditRoles.id, performanceCredits.creditRoleId))
      .where(eq(performanceCredits.performanceId, perf?.id as string));
    expect(credits.map((c) => c.role).sort()).toEqual(['CHOIR', 'CONDUCTOR', 'ORCHESTRA']);

    const cast = await t.db
      .select({ role: dramaticRoles.name, singer: agents.name })
      .from(performanceCast)
      .innerJoin(dramaticRoles, eq(dramaticRoles.id, performanceCast.dramaticRoleId))
      .innerJoin(agents, eq(agents.id, performanceCast.agentId))
      .where(eq(performanceCast.performanceId, perf?.id as string));
    expect(cast).toContainEqual({ role: 'Violetta Valéry', singer: 'Mirella Santangeli' });
    expect(cast).toHaveLength(4);
  });

  it('8. recordings a livello traccia; una traccia copre recitativo + aria', async () => {
    const tr = work('verdi-traviata');
    const [perf] = await t.db.select().from(performances).where(eq(performances.workId, tr.id));
    expect(await t.db.$count(recordings, eq(recordings.performanceId, perf?.id as string))).toBe(
      19,
    );

    const [rec] = await t.db
      .select()
      .from(recordings)
      .where(eq(recordings.title, "Atto I: È strano! … Ah, fors'è lui"));
    const parts = await t.db
      .select({ partId: recordingWorks.workPartId })
      .from(recordingWorks)
      .where(eq(recordingWorks.recordingId, rec?.id as string))
      .orderBy(recordingWorks.position);
    expect(parts.map((p) => p.partId)).toEqual([tr.parts.get('I.scena'), tr.parts.get('I.aria')]);
  });

  it('9. release con più supporti, tracce ordinate, etichetta e numero di catalogo', async () => {
    const releaseId = ids.releases.get('verdi-traviata-live') as string;
    const media = await t.db
      .select({ id: releaseMedia.id, position: releaseMedia.position })
      .from(releaseMedia)
      .where(eq(releaseMedia.releaseId, releaseId))
      .orderBy(releaseMedia.position);
    expect(media.map((m) => m.position)).toEqual([1, 2]);
    const counts = await Promise.all(
      media.map((m) => t.db.$count(releaseTracks, eq(releaseTracks.releaseMediumId, m.id))),
    );
    expect(counts).toEqual([10, 9]);
    const [label] = await t.db
      .select()
      .from(releaseLabels)
      .where(eq(releaseLabels.releaseId, releaseId));
    expect(label?.catalogNumber).toBe('EDP 2004-2');
  });

  it('10. le tracce senza recording sono mappate direttamente alle works (Vivaldi)', async () => {
    const releaseId = ids.releases.get('vivaldi-untagged') as string;
    const rows = await t.db
      .select({ recordingId: releaseTracks.recordingId, workId: releaseTrackWorks.workId })
      .from(releaseTracks)
      .innerJoin(releaseMedia, eq(releaseMedia.id, releaseTracks.releaseMediumId))
      .innerJoin(releaseTrackWorks, eq(releaseTrackWorks.releaseTrackId, releaseTracks.id))
      .where(eq(releaseMedia.releaseId, releaseId));
    expect(rows).toHaveLength(12);
    expect(rows.every((r) => r.recordingId === null)).toBe(true);
    expect(new Set(rows.map((r) => r.workId)).size).toBe(4);
  });

  it('10b. una traccia ha una sola via verso la musica (D-07)', async () => {
    const [row] = await t.db.execute<{ n: number }>(sql`
      select count(*)::int as n from discography.release_tracks tr
      where tr.recording_id is not null
        and exists (select 1 from discography.release_track_works w where w.release_track_id = tr.id)`);
    expect(row?.n).toBe(0);
  });

  it('12. owned_works contiene esattamente le works delle release possedute', async () => {
    const expected = new Set(
      manifest.releases
        .filter((r) => !r.same_release_as && r.catalog?.in_catalog !== false)
        .flatMap((r) => r.discs.flatMap((d) => d.tracks.map((tk) => tk.expect?.work)))
        .filter((k): k is string => Boolean(k))
        .map((k) => work(k).id),
    );
    const owned = new Set((await t.db.select().from(ownedWorks)).map((r) => r.workId));
    expect(owned).toEqual(expected);

    // le works Mozart della compilation esistono ma non sono nel catalogo personale (D-06)
    const mozart = work('mozart-kv525').id;
    expect(owned.has(mozart)).toBe(false);
    expect(await t.db.$count(works, eq(works.id, mozart))).toBe(1);
  });

  it('15. orchestre e cori sono ensemble, mai persone (D-17)', async () => {
    const orchestra = ids.agents.get('Orchestra del Teatro Comunale di Valdoria') as string;
    expect(await t.db.$count(ensembles, eq(ensembles.agentId, orchestra))).toBe(1);
    expect(await t.db.$count(persons, eq(persons.agentId, orchestra))).toBe(0);
    const [choir] = await t.db
      .select()
      .from(ensembles)
      .where(
        eq(ensembles.agentId, ids.agents.get('Coro del Teatro Comunale di Valdoria') as string),
      );
    expect(choir?.ensembleKind).toBe('CHOIR');
  });

  it('il baritono di Germont è lo stesso agente in ruoli diversi', async () => {
    const haldorsen = ids.agents.get('Viktor Haldorsen');
    expect(haldorsen).toBeDefined();
    expect(await t.db.$count(agents, eq(agents.name, 'Viktor Haldorsen'))).toBe(1);
  });
});
