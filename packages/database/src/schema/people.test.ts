import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, expectPgError, PG, type TestDatabase } from '../testing.ts';
import { metadataSources } from './metadata.ts';
import { agentAliases, agents, creditRoles, ensembles, persons } from './people.ts';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(() => t.drop());

const newAgent = async (
  agentKind: 'PERSON' | 'ENSEMBLE' | 'ORGANIZATION',
  name = `Agente ${crypto.randomUUID()}`,
) => {
  const [a] = await t.db.insert(agents).values({ agentKind, name, sortName: name }).returning();
  if (!a) throw new Error('insert fallito');
  return a;
};

describe('agents', () => {
  it('applica i default di provenienza', async () => {
    const a = await newAgent('PERSON', 'Giuseppe Verdi');
    expect(a).toMatchObject({ origin: 'MANUAL', sourceId: null, locked: false });
  });

  it('rifiuta un agent_kind sconosciuto', async () => {
    await expectPgError(
      () =>
        t.db.execute(
          sql`insert into people.agents (agent_kind, name, sort_name) values ('ROBOT', 'x', 'x')`,
        ),
      PG.CHECK_VIOLATION,
      'agents_agent_kind_valid',
    );
  });

  it('rifiuta un nome vuoto', async () => {
    await expectPgError(
      () => t.db.insert(agents).values({ agentKind: 'PERSON', name: '   ', sortName: 'x' }),
      PG.CHECK_VIOLATION,
      'agents_name_not_blank',
    );
  });

  it('rifiuta un origin non valido', async () => {
    await expectPgError(
      () =>
        t.db.execute(
          sql`insert into people.agents (agent_kind, name, sort_name, origin) values ('PERSON', 'x', 'x', 'SCRAPED')`,
        ),
      PG.CHECK_VIOLATION,
      'agents_origin_valid',
    );
  });

  it('accetta una fonte esistente e rifiuta una inesistente', async () => {
    const [mb] = await t.db
      .select()
      .from(metadataSources)
      .where(eq(metadataSources.code, 'MUSICBRAINZ'));
    const [a] = await t.db
      .insert(agents)
      .values({
        agentKind: 'PERSON',
        name: 'Importato',
        sortName: 'Importato',
        origin: 'IMPORTED',
        sourceId: mb?.id,
      })
      .returning();
    expect(a?.sourceId).toBe(mb?.id);

    await expectPgError(
      () =>
        t.db.insert(agents).values({
          agentKind: 'PERSON',
          name: 'x',
          sortName: 'x',
          sourceId: crypto.randomUUID(),
        }),
      PG.FOREIGN_KEY_VIOLATION,
    );
  });

  it('non permette di eliminare una fonte usata da un agente', async () => {
    const [src] = await t.db
      .insert(metadataSources)
      .values({ code: 'TEST_SOURCE', name: 'Fonte di prova' })
      .returning();
    await t.db
      .insert(agents)
      .values({ agentKind: 'PERSON', name: 'y', sortName: 'y', sourceId: src?.id });
    await expectPgError(
      () => t.db.delete(metadataSources).where(eq(metadataSources.code, 'TEST_SOURCE')),
      PG.FOREIGN_KEY_VIOLATION,
    );
  });
});

describe('coerenza dei sottotipi (D-17)', () => {
  it('una persona può avere la scheda persona', async () => {
    const a = await newAgent('PERSON');
    await t.db.insert(persons).values({ agentId: a.id, birthYear: 1813, deathYear: 1901 });
  });

  it('un ensemble non può avere la scheda persona', async () => {
    const a = await newAgent('ENSEMBLE');
    await expectPgError(
      () => t.db.insert(persons).values({ agentId: a.id }),
      PG.FOREIGN_KEY_VIOLATION,
      'persons_agent_fk',
    );
  });

  it('una persona non può avere la scheda ensemble', async () => {
    const a = await newAgent('PERSON');
    await expectPgError(
      () => t.db.insert(ensembles).values({ agentId: a.id, ensembleKind: 'ORCHESTRA' }),
      PG.FOREIGN_KEY_VIOLATION,
      'ensembles_agent_fk',
    );
  });

  it('un’organizzazione non può avere né scheda persona né scheda ensemble', async () => {
    const a = await newAgent('ORGANIZATION');
    await expectPgError(
      () => t.db.insert(persons).values({ agentId: a.id }),
      PG.FOREIGN_KEY_VIOLATION,
    );
    await expectPgError(
      () => t.db.insert(ensembles).values({ agentId: a.id, ensembleKind: 'CHOIR' }),
      PG.FOREIGN_KEY_VIOLATION,
    );
  });

  it('non si può forzare agent_kind nella scheda persona', async () => {
    const a = await newAgent('ENSEMBLE');
    await expectPgError(
      () =>
        t.db.execute(
          sql`insert into people.persons (agent_id, agent_kind) values (${a.id}, 'ENSEMBLE')`,
        ),
      PG.CHECK_VIOLATION,
      'persons_agent_kind_person',
    );
  });

  it('non si può cambiare il tipo di un agente che ha la scheda', async () => {
    const a = await newAgent('PERSON');
    await t.db.insert(persons).values({ agentId: a.id });
    await expectPgError(
      () => t.db.update(agents).set({ agentKind: 'ENSEMBLE' }).where(eq(agents.id, a.id)),
      PG.FOREIGN_KEY_VIOLATION,
      'persons_agent_fk',
    );
  });

  it('eliminare l’agente elimina scheda e alias', async () => {
    const a = await newAgent('ENSEMBLE');
    await t.db
      .insert(ensembles)
      .values({ agentId: a.id, ensembleKind: 'ORCHESTRA', foundedYear: 1842 });
    await t.db
      .insert(agentAliases)
      .values({ agentId: a.id, alias: 'Wiener Phil', aliasType: 'SEARCH' });
    await t.db.delete(agents).where(eq(agents.id, a.id));
    expect(await t.db.$count(ensembles, eq(ensembles.agentId, a.id))).toBe(0);
    expect(await t.db.$count(agentAliases, eq(agentAliases.agentId, a.id))).toBe(0);
  });

  it('rifiuta un ensemble_kind sconosciuto', async () => {
    const a = await newAgent('ENSEMBLE');
    await expectPgError(
      () =>
        t.db.execute(
          sql`insert into people.ensembles (agent_id, ensemble_kind) values (${a.id}, 'CIRCUS')`,
        ),
      PG.CHECK_VIOLATION,
      'ensembles_ensemble_kind_valid',
    );
  });
});

describe('date parziali (D-12)', () => {
  const insertPerson = async (dates: Partial<typeof persons.$inferInsert>) => {
    const a = await newAgent('PERSON');
    return t.db.insert(persons).values({ agentId: a.id, ...dates });
  };

  it.each([
    ['solo anno', { birthYear: 1685 }],
    ['anno circa', { birthYear: 1685, birthCirca: true }],
    ['anno e mese', { birthYear: 1756, birthMonth: 1 }],
    ['data completa', { birthYear: 1756, birthMonth: 1, birthDay: 27 }],
    ['29 febbraio bisestile', { birthYear: 2000, birthMonth: 2, birthDay: 29 }],
    ['29 febbraio 1904', { birthYear: 1904, birthMonth: 2, birthDay: 29 }],
    ['31 dicembre', { birthYear: 1900, birthMonth: 12, birthDay: 31 }],
    ['nascita e morte stesso anno', { birthYear: 1791, deathYear: 1791 }],
    [
      'morte con solo anno, nascita completa',
      { birthYear: 1791, birthMonth: 12, birthDay: 5, deathYear: 1791 },
    ],
  ])('accetta: %s', async (_, dates) => {
    await insertPerson(dates);
  });

  it.each([
    ['mese senza anno', { birthMonth: 5 }, 'persons_birth_date_valid'],
    ['giorno senza mese', { birthYear: 1800, birthDay: 5 }, 'persons_birth_date_valid'],
    ['mese 13', { birthYear: 1800, birthMonth: 13 }, 'persons_birth_date_valid'],
    ['mese 0', { birthYear: 1800, birthMonth: 0 }, 'persons_birth_date_valid'],
    ['31 aprile', { birthYear: 1800, birthMonth: 4, birthDay: 31 }, 'persons_birth_date_valid'],
    [
      '29 febbraio 1900 (non bisestile)',
      { birthYear: 1900, birthMonth: 2, birthDay: 29 },
      'persons_birth_date_valid',
    ],
    ['30 febbraio', { birthYear: 2000, birthMonth: 2, birthDay: 30 }, 'persons_birth_date_valid'],
    ['anno 0', { birthYear: 0 }, 'persons_birth_date_valid'],
    ['giorno 0', { deathYear: 1800, deathMonth: 1, deathDay: 0 }, 'persons_death_date_valid'],
    [
      'morte prima della nascita',
      { birthYear: 1900, deathYear: 1850 },
      'persons_birth_before_death',
    ],
    [
      'morte prima della nascita nello stesso anno',
      { birthYear: 1900, birthMonth: 6, birthDay: 2, deathYear: 1900, deathMonth: 6, deathDay: 1 },
      'persons_birth_before_death',
    ],
  ])('rifiuta: %s', async (_, dates, constraint) => {
    await expectPgError(() => insertPerson(dates), PG.CHECK_VIOLATION, constraint);
  });

  it('valida anche le date degli ensemble', async () => {
    const a = await newAgent('ENSEMBLE');
    await expectPgError(
      () =>
        t.db.insert(ensembles).values({
          agentId: a.id,
          ensembleKind: 'CHOIR',
          foundedYear: 1990,
          disbandedYear: 1980,
        }),
      PG.CHECK_VIOLATION,
      'ensembles_founded_before_disbanded',
    );
  });
});

describe('agent_aliases', () => {
  it('rifiuta lo stesso alias due volte per lo stesso agente e la stessa lingua', async () => {
    const a = await newAgent('PERSON', 'Pëtr Il’ič Čajkovskij');
    await t.db
      .insert(agentAliases)
      .values({ agentId: a.id, alias: 'Tchaikovsky', locale: 'en', aliasType: 'TRANSLITERATION' });
    await t.db
      .insert(agentAliases)
      .values({ agentId: a.id, alias: 'Tchaikovsky', locale: 'fr', aliasType: 'TRANSLITERATION' });
    await expectPgError(
      () =>
        t.db
          .insert(agentAliases)
          .values({ agentId: a.id, alias: 'Tchaikovsky', locale: 'en', aliasType: 'SPELLING' }),
      PG.UNIQUE_VIOLATION,
      'agent_aliases_agent_alias_locale_key',
    );
  });

  it('considera uguali due alias senza lingua (NULLS NOT DISTINCT)', async () => {
    const a = await newAgent('PERSON');
    await t.db.insert(agentAliases).values({ agentId: a.id, alias: 'Alias', aliasType: 'SEARCH' });
    await expectPgError(
      () =>
        t.db.insert(agentAliases).values({ agentId: a.id, alias: 'Alias', aliasType: 'SEARCH' }),
      PG.UNIQUE_VIOLATION,
    );
  });

  it('rifiuta un alias per un agente inesistente', async () => {
    await expectPgError(
      () =>
        t.db
          .insert(agentAliases)
          .values({ agentId: crypto.randomUUID(), alias: 'x', aliasType: 'SEARCH' }),
      PG.FOREIGN_KEY_VIOLATION,
    );
  });
});

describe('credit_roles (D-19)', () => {
  it('rifiuta un ruolo che non vale da nessuna parte', async () => {
    await expectPgError(
      () => t.db.insert(creditRoles).values({ code: 'NOWHERE', name: 'Da nessuna parte' }),
      PG.CHECK_VIOLATION,
      'credit_roles_applies_somewhere',
    );
  });

  it('rifiuta un codice in formato non valido', async () => {
    await expectPgError(
      () =>
        t.db.insert(creditRoles).values({ code: 'compositore', name: 'x', appliesToWork: true }),
      PG.CHECK_VIOLATION,
      'credit_roles_code_format',
    );
  });
});
