import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, expectPgError, PG, type TestDatabase } from '../testing.ts';
import {
  catalogues,
  dramaticRoles,
  genres,
  instruments,
  voiceTypes,
  workCatalogueNumbers,
  workCredits,
  workParts,
  workPartTypes,
  works,
  workTitles,
} from './catalog.ts';
import { agentAliases, agents, creditRoles } from './people.ts';

let t: TestDatabase;
const partType: Record<string, string> = {};
const catalogue: Record<string, string> = {};

beforeAll(async () => {
  t = await createTestDatabase();
  for (const r of await t.db.select().from(workPartTypes)) partType[r.code] = r.id;
  for (const r of await t.db.select().from(catalogues)) catalogue[r.code] = r.id;
});
afterAll(() => t.drop());

const newWork = async (title = `Opera ${crypto.randomUUID()}`) => {
  const [w] = await t.db.insert(works).values({ title }).returning();
  if (!w) throw new Error('insert fallito');
  return w;
};

const newPart = async (
  workId: string,
  values: { parentId?: string | null; position: number; title?: string; type?: string },
) => {
  const [p] = await t.db
    .insert(workParts)
    .values({
      workId,
      parentId: values.parentId ?? null,
      position: values.position,
      title: values.title ?? `Parte ${values.position}`,
      partTypeId: partType[values.type ?? 'SECTION'] as string,
    })
    .returning();
  if (!p) throw new Error('insert fallito');
  return p;
};

describe('works', () => {
  it('valida date di composizione e intervallo', async () => {
    await t.db.insert(works).values({
      title: 'Sinfonia n. 5',
      composedBeginYear: 1804,
      composedEndYear: 1808,
    });
    await expectPgError(
      () =>
        t.db.insert(works).values({ title: 'x', composedBeginYear: 1808, composedEndYear: 1804 }),
      PG.CHECK_VIOLATION,
      'works_composed_begin_before_composed_end',
    );
    await expectPgError(
      () => t.db.insert(works).values({ title: 'x', composedBeginMonth: 3 }),
      PG.CHECK_VIOLATION,
      'works_composed_begin_date_valid',
    );
  });

  it('rifiuta un titolo vuoto', async () => {
    await expectPgError(
      () => t.db.insert(works).values({ title: '  ' }),
      PG.CHECK_VIOLATION,
      'works_title_not_blank',
    );
  });
});

describe('work_parts: gerarchia (§4.1.1)', () => {
  it('rappresenta opera → atto → scena → aria a profondità arbitraria', async () => {
    const w = await newWork('La traviata');
    const act = await newPart(w.id, { position: 2, title: 'Atto secondo', type: 'ACT' });
    const scene = await newPart(w.id, {
      parentId: act.id,
      position: 1,
      title: 'Scena prima',
      type: 'SCENE',
    });
    const aria = await newPart(w.id, {
      parentId: scene.id,
      position: 4,
      title: 'Di Provenza il mar, il suol',
      type: 'ARIA',
    });
    const rows = await t.db.execute<{ depth: number }>(sql`
      with recursive up(id, parent_id, depth) as (
        select id, parent_id, 0 from catalog.work_parts where id = ${aria.id}
        union all
        select p.id, p.parent_id, up.depth + 1 from catalog.work_parts p join up on p.id = up.parent_id
      ) select max(depth)::int as depth from up`);
    expect(rows[0]?.depth).toBe(2);
  });

  it('impedisce un padre appartenente a un’altra work', async () => {
    const a = await newWork();
    const b = await newWork();
    const parentInA = await newPart(a.id, { position: 1 });
    await expectPgError(
      () => newPart(b.id, { parentId: parentInA.id, position: 1 }),
      PG.FOREIGN_KEY_VIOLATION,
      'work_parts_parent_same_work_fk',
    );
  });

  it('impedisce che una parte sia padre di se stessa', async () => {
    const w = await newWork();
    const p = await newPart(w.id, { position: 1 });
    await expectPgError(
      () => t.db.update(workParts).set({ parentId: p.id }).where(eq(workParts.id, p.id)),
      PG.CHECK_VIOLATION,
      'work_parts_no_cycle',
    );
  });

  it('impedisce un ciclo indiretto (nonno sotto il nipote)', async () => {
    const w = await newWork();
    const a = await newPart(w.id, { position: 1 });
    const b = await newPart(w.id, { parentId: a.id, position: 1 });
    const c = await newPart(w.id, { parentId: b.id, position: 1 });
    await expectPgError(
      () => t.db.update(workParts).set({ parentId: c.id }).where(eq(workParts.id, a.id)),
      PG.CHECK_VIOLATION,
      'work_parts_no_cycle',
    );
  });

  it('permette di spostare un sottoalbero sotto un altro ramo', async () => {
    const w = await newWork();
    const a = await newPart(w.id, { position: 1 });
    const b = await newPart(w.id, { position: 2 });
    const a1 = await newPart(w.id, { parentId: a.id, position: 1 });
    await t.db.update(workParts).set({ parentId: b.id }).where(eq(workParts.id, a1.id));
  });

  it('rifiuta due fratelli nella stessa posizione, anche tra le radici', async () => {
    const w = await newWork();
    const root = await newPart(w.id, { position: 1 });
    await expectPgError(
      () => newPart(w.id, { position: 1 }),
      PG.UNIQUE_VIOLATION,
      'work_parts_sibling_position_key',
    );
    await newPart(w.id, { parentId: root.id, position: 1 });
    await expectPgError(
      () => newPart(w.id, { parentId: root.id, position: 1 }),
      PG.UNIQUE_VIOLATION,
      'work_parts_sibling_position_key',
    );
  });

  it('permette di scambiare due fratelli in transazione con il vincolo differito', async () => {
    const w = await newWork();
    const first = await newPart(w.id, { position: 1, title: 'I' });
    const second = await newPart(w.id, { position: 2, title: 'II' });
    await t.db.transaction(async (tx) => {
      await tx.execute(sql`set constraints catalog.work_parts_sibling_position_key deferred`);
      await tx.update(workParts).set({ position: 2 }).where(eq(workParts.id, first.id));
      await tx.update(workParts).set({ position: 1 }).where(eq(workParts.id, second.id));
    });
    const [moved] = await t.db.select().from(workParts).where(eq(workParts.id, first.id));
    expect(moved?.position).toBe(2);
  });

  it('senza differire il vincolo lo scambio fallisce subito', async () => {
    const w = await newWork();
    const first = await newPart(w.id, { position: 1 });
    await newPart(w.id, { position: 2 });
    await expectPgError(
      () => t.db.update(workParts).set({ position: 2 }).where(eq(workParts.id, first.id)),
      PG.UNIQUE_VIOLATION,
    );
  });

  it('eliminare una parte elimina il suo sottoalbero; eliminare la work elimina tutto', async () => {
    const w = await newWork();
    const act = await newPart(w.id, { position: 1 });
    const scene = await newPart(w.id, { parentId: act.id, position: 1 });
    await newPart(w.id, { parentId: scene.id, position: 1 });
    const other = await newPart(w.id, { position: 2 });
    await t.db.delete(workParts).where(eq(workParts.id, act.id));
    expect(await t.db.$count(workParts, eq(workParts.workId, w.id))).toBe(1);
    await t.db.delete(works).where(eq(works.id, w.id));
    expect(await t.db.$count(workParts, eq(workParts.id, other.id))).toBe(0);
  });

  it('richiede almeno titolo o numero e una posizione positiva', async () => {
    const w = await newWork();
    await expectPgError(
      () =>
        t.db
          .insert(workParts)
          .values({ workId: w.id, position: 1, partTypeId: partType.MOVEMENT as string }),
      PG.CHECK_VIOLATION,
      'work_parts_title_or_number',
    );
    await t.db
      .insert(workParts)
      .values({ workId: w.id, position: 1, number: 'I', partTypeId: partType.MOVEMENT as string });
    await expectPgError(
      () => newPart(w.id, { position: 0 }),
      PG.CHECK_VIOLATION,
      'work_parts_position_positive',
    );
  });
});

describe('gerarchie di generi e strumenti', () => {
  it('impediscono i cicli con lo stesso trigger', async () => {
    const [keyboards] = await t.db
      .select()
      .from(instruments)
      .where(eq(instruments.code, 'KEYBOARDS'));
    const [piano] = await t.db.select().from(instruments).where(eq(instruments.code, 'PIANO'));
    await expectPgError(
      () =>
        t.db
          .update(instruments)
          .set({ parentId: piano?.id })
          .where(eq(instruments.id, keyboards?.id as string)),
      PG.CHECK_VIOLATION,
      'instruments_no_cycle',
    );
    const [classical] = await t.db.select().from(genres).where(eq(genres.code, 'CLASSICAL'));
    const [opera] = await t.db.select().from(genres).where(eq(genres.code, 'OPERA'));
    await expectPgError(
      () =>
        t.db
          .update(genres)
          .set({ parentId: opera?.id })
          .where(eq(genres.id, classical?.id as string)),
      PG.CHECK_VIOLATION,
      'genres_no_cycle',
    );
  });
});

describe('work_titles (D-13)', () => {
  it('ammette più titoli e lingue, un solo principale per lingua', async () => {
    const w = await newWork('Die Zauberflöte');
    await t.db.insert(workTitles).values([
      {
        workId: w.id,
        title: 'Die Zauberflöte',
        locale: 'de',
        titleType: 'ORIGINAL',
        isPrimary: true,
      },
      {
        workId: w.id,
        title: 'Il flauto magico',
        locale: 'it',
        titleType: 'TRANSLATION',
        isPrimary: true,
      },
      {
        workId: w.id,
        title: 'The Magic Flute',
        locale: 'en',
        titleType: 'TRANSLATION',
        isPrimary: true,
      },
    ]);
    await expectPgError(
      () =>
        t.db.insert(workTitles).values({
          workId: w.id,
          title: 'Flauto magico',
          locale: 'it',
          titleType: 'POPULAR',
          isPrimary: true,
        }),
      PG.UNIQUE_VIOLATION,
      'work_titles_one_primary_per_locale',
    );
    await t.db
      .insert(workTitles)
      .values({ workId: w.id, title: 'Flauto magico', locale: 'it', titleType: 'POPULAR' });
  });

  it('considera "senza lingua" come una lingua per l’unicità del principale', async () => {
    const w = await newWork();
    await t.db
      .insert(workTitles)
      .values({ workId: w.id, title: 'A', titleType: 'SEARCH', isPrimary: true });
    await expectPgError(
      () =>
        t.db
          .insert(workTitles)
          .values({ workId: w.id, title: 'B', titleType: 'SEARCH', isPrimary: true }),
      PG.UNIQUE_VIOLATION,
      'work_titles_one_primary_per_locale',
    );
  });

  it('rifiuta lo stesso titolo due volte nella stessa lingua', async () => {
    const w = await newWork();
    await t.db
      .insert(workTitles)
      .values({ workId: w.id, title: 'Chiaro di luna', locale: 'it', titleType: 'POPULAR' });
    await expectPgError(
      () =>
        t.db
          .insert(workTitles)
          .values({ workId: w.id, title: 'Chiaro di luna', locale: 'it', titleType: 'SEARCH' }),
      PG.UNIQUE_VIOLATION,
      'work_titles_work_title_locale_key',
    );
  });
});

describe('numeri di catalogo (D-02, D-03)', () => {
  it('ammette lo stesso numero d’opus per works diverse', async () => {
    const chopin = await newWork('Notturno in do diesis minore');
    const beethoven = await newWork('Sonata per pianoforte n. 14');
    await t.db.insert(workCatalogueNumbers).values([
      {
        workId: chopin.id,
        catalogueId: catalogue.OP as string,
        number: '27 No. 1',
        numberSort: '0027.0001',
      },
      {
        workId: beethoven.id,
        catalogueId: catalogue.OP as string,
        number: '27 No. 2',
        numberSort: '0027.0002',
      },
      // stesso numero esatto su un'altra work: ammesso
      {
        workId: chopin.id,
        catalogueId: catalogue.OP as string,
        number: '27 No. 2',
        numberSort: '0027.0002',
        qualifier: 'set',
      },
    ]);
  });

  it('rifiuta lo stesso numero due volte sulla stessa work, e più di un numero principale', async () => {
    const w = await newWork('Suite per violoncello n. 1');
    await t.db.insert(workCatalogueNumbers).values({
      workId: w.id,
      catalogueId: catalogue.BWV as string,
      number: '1007',
      numberSort: '1007',
      isPrimary: true,
    });
    await expectPgError(
      () =>
        t.db.insert(workCatalogueNumbers).values({
          workId: w.id,
          catalogueId: catalogue.BWV as string,
          number: '1007',
          numberSort: '1007',
        }),
      PG.UNIQUE_VIOLATION,
      'work_catalogue_numbers_work_number_key',
    );
    await expectPgError(
      () =>
        t.db.insert(workCatalogueNumbers).values({
          workId: w.id,
          catalogueId: catalogue.OP as string,
          number: '1',
          numberSort: '0001',
          isPrimary: true,
        }),
      PG.UNIQUE_VIOLATION,
      'work_catalogue_numbers_one_primary_per_work',
    );
  });

  it('un catalogo generico non può avere un compositore (D-20)', async () => {
    await expectPgError(
      () =>
        t.db.insert(catalogues).values({
          code: 'GENERICO',
          name: 'Catalogo generico',
          isComposerSpecific: false,
          composerName: 'Qualcuno',
        }),
      PG.CHECK_VIOLATION,
      'catalogues_composer_consistent',
    );
  });

  it('il seed marca BWV come legato a Bach e Op. come generico', async () => {
    const rows = await t.db
      .select()
      .from(catalogues)
      .where(sql`${catalogues.code} in ('BWV', 'OP')`);
    expect(rows.map((r) => [r.code, r.isComposerSpecific, r.composerName]).sort()).toEqual([
      ['BWV', true, 'Johann Sebastian Bach'],
      ['OP', false, null],
    ]);
  });
});

describe('work_credits', () => {
  it('rifiuta un credito duplicato e protegge l’agente accreditato', async () => {
    const w = await newWork('Requiem');
    const [mozart] = await t.db
      .insert(agents)
      .values({
        agentKind: 'PERSON',
        name: 'Wolfgang Amadeus Mozart',
        sortName: 'Mozart, Wolfgang Amadeus',
      })
      .returning();
    const [composer] = await t.db
      .select()
      .from(creditRoles)
      .where(eq(creditRoles.code, 'COMPOSER'));
    const credit = {
      workId: w.id,
      agentId: mozart?.id as string,
      creditRoleId: composer?.id as string,
    };
    await t.db.insert(workCredits).values(credit);
    await expectPgError(
      () => t.db.insert(workCredits).values(credit),
      PG.UNIQUE_VIOLATION,
      'work_credits_work_agent_role_key',
    );
    await expectPgError(
      () => t.db.delete(agents).where(eq(agents.id, mozart?.id as string)),
      PG.FOREIGN_KEY_VIOLATION,
    );
  });
});

describe('dramatic_roles (D-11)', () => {
  it('un nome per personaggio nella stessa work, con registro vocale', async () => {
    const w = await newWork('La traviata');
    const [soprano] = await t.db.select().from(voiceTypes).where(eq(voiceTypes.code, 'SOPRANO'));
    await t.db
      .insert(dramaticRoles)
      .values({ workId: w.id, name: 'Violetta Valéry', voiceTypeId: soprano?.id });
    await expectPgError(
      () => t.db.insert(dramaticRoles).values({ workId: w.id, name: 'Violetta Valéry' }),
      PG.UNIQUE_VIOLATION,
      'dramatic_roles_work_name_key',
    );
    const other = await newWork('La traviata (versione 1853)');
    await t.db.insert(dramaticRoles).values({ workId: other.id, name: 'Violetta Valéry' });
  });
});

describe('ricerca senza accenti e per somiglianza (D-16)', () => {
  it('f_unaccent toglie i diacritici', async () => {
    const [row] = await t.db.execute<{ s: string }>(
      sql`select public.f_unaccent(lower('Pëtr Il’ič Čajkovskij')) as s`,
    );
    // unaccent normalizza anche l'apostrofo tipografico: utile per la ricerca
    expect(row?.s).toBe("petr il'ic cajkovskij");
  });

  it('trova un titolo scritto senza accenti e con un errore di battitura', async () => {
    const w = await newWork('Die Zauberflöte');
    const rows = await t.db
      .select({ id: works.id })
      .from(works)
      .where(
        sql`public.f_unaccent(lower(${works.title})) % public.f_unaccent(lower(${'zauberflote'}))`,
      );
    expect(rows.map((r) => r.id)).toContain(w.id);
  });

  it('trova un agente tramite alias', async () => {
    const [a] = await t.db
      .insert(agents)
      .values({
        agentKind: 'PERSON',
        name: 'Pëtr Il’ič Čajkovskij',
        sortName: 'Čajkovskij, Pëtr Il’ič',
      })
      .returning();
    await t.db.insert(agentAliases).values({
      agentId: a?.id as string,
      alias: 'Pyotr Ilyich Tchaikovsky',
      locale: 'en',
      aliasType: 'TRANSLITERATION',
    });
    const rows = await t.db
      .select({ id: agentAliases.agentId })
      .from(agentAliases)
      .where(
        and(
          sql`public.f_unaccent(lower(${agentAliases.alias})) % public.f_unaccent(lower(${'tchaikovsky'}))`,
          eq(agentAliases.agentId, a?.id as string),
        ),
      );
    expect(rows).toHaveLength(1);
  });

  it('usa l’indice trigram per la ricerca sui titoli', async () => {
    await t.db.execute(sql`set enable_seqscan = off`);
    const plan = await t.db.execute<{ 'QUERY PLAN': string }>(sql`
      explain select id from catalog.works
      where public.f_unaccent(lower(title)) % public.f_unaccent(lower('traviata'))`);
    await t.db.execute(sql`reset enable_seqscan`);
    expect(plan.map((r) => r['QUERY PLAN']).join('\n')).toContain('works_title_trgm_idx');
  });
});
