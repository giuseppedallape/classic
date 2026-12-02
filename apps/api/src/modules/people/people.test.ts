import { schema } from '@classic/database';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApi, type TestApi } from '../../test-helpers.ts';

let api: TestApi;
beforeAll(async () => {
  api = await createTestApi();
});
afterAll(() => api.close());

const createPerson = async (name: string, extra: object = {}) => {
  const res = await api.call('POST', '/api/v1/agents', { agentKind: 'PERSON', name, ...extra });
  expect(res.status).toBe(201);
  return res.body;
};

describe('agents', () => {
  it('crea una persona con date parziali; origin MANUAL, non locked', async () => {
    const p = await createPerson('Ludwig van Beethoven', {
      sortName: 'Beethoven, Ludwig van',
      birth: { year: 1770, month: 12, circa: true },
      death: { year: 1827, month: 3, day: 26 },
    });
    expect(p).toMatchObject({
      agentKind: 'PERSON',
      sortName: 'Beethoven, Ludwig van',
      birth: { year: 1770, month: 12, circa: true },
      death: { year: 1827, month: 3, day: 26 },
      ensembleKind: null,
      origin: 'MANUAL',
      locked: false,
      aliases: [],
    });
    const got = await api.call('GET', `/api/v1/agents/${p.id}`);
    expect(got.body).toEqual(p);
  });

  it('crea un ensemble col suo tipo', async () => {
    const res = await api.call('POST', '/api/v1/agents', {
      agentKind: 'ENSEMBLE',
      name: 'Coro di Valdoria',
      ensembleKind: 'CHOIR',
      founded: { year: 1950 },
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ ensembleKind: 'CHOIR', founded: { year: 1950 }, birth: null });
  });

  it('un ensemble senza tipo è un errore di validazione', async () => {
    const res = await api.call('POST', '/api/v1/agents', { agentKind: 'ENSEMBLE', name: 'X' });
    expect(res.status).toBe(400);
  });

  it('la morte prima della nascita viola il vincolo del database (422)', async () => {
    const res = await api.call('POST', '/api/v1/agents', {
      agentKind: 'PERSON',
      name: 'Al contrario',
      birth: { year: 1900 },
      death: { year: 1850 },
    });
    expect(res.status).toBe(422);
    expect(res.body.constraint).toBe('persons_birth_before_death');
  });

  it('il giorno senza mese è rifiutato dalla validazione', async () => {
    const res = await api.call('POST', '/api/v1/agents', {
      agentKind: 'PERSON',
      name: 'Y',
      birth: { year: 1900, day: 3 },
    });
    expect(res.status).toBe(400);
  });

  it('PATCH aggiorna, imposta locked e rifiuta campi di un altro sottotipo', async () => {
    const p = await createPerson('Clara Wieck');
    const res = await api.call('PATCH', `/api/v1/agents/${p.id}`, {
      name: 'Clara Schumann',
      sortName: 'Schumann, Clara',
      birth: { year: 1819, month: 9, day: 13 },
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Clara Schumann', locked: true, birth: { year: 1819 } });

    const wrong = await api.call('PATCH', `/api/v1/agents/${p.id}`, { ensembleKind: 'CHOIR' });
    expect(wrong.status).toBe(422);
    expect(wrong.body.fields).toEqual(['ensembleKind']);

    const cleared = await api.call('PATCH', `/api/v1/agents/${p.id}`, { birth: null });
    expect(cleared.body.birth).toBeNull();

    const unknown = await api.call('PATCH', `/api/v1/agents/${p.id}`, { agentKind: 'ENSEMBLE' });
    expect(unknown.status).toBe(400);
  });

  it('alias: aggiunta, doppione rifiutato, rimozione', async () => {
    const p = await createPerson('Pëtr Il’ič Čajkovskij');
    const add = (alias: string, locale: string | null) =>
      api.call('POST', `/api/v1/agents/${p.id}/aliases`, {
        alias,
        locale,
        aliasType: 'TRANSLITERATION',
      });
    const a = await add('Pyotr Ilyich Tchaikovsky', 'en');
    expect(a.status).toBe(201);
    expect((await add('Pyotr Ilyich Tchaikovsky', 'en')).status).toBe(409);
    expect((await add('Pjotr Iljitsch Tschaikowski', 'de')).status).toBe(201);
    expect((await api.call('GET', `/api/v1/agents/${p.id}`)).body.aliases).toHaveLength(2);
    expect((await api.call('DELETE', `/api/v1/agents/${p.id}/aliases/${a.body.id}`)).status).toBe(
      204,
    );
    expect((await api.call('DELETE', `/api/v1/agents/${p.id}/aliases/${a.body.id}`)).status).toBe(
      404,
    );
  });

  it('elenco: filtro senza accenti su nome e alias, paginazione a cursore', async () => {
    const found = await api.call('GET', '/api/v1/agents?q=tschaikowski');
    expect(found.body.items.map((x: { name: string }) => x.name)).toEqual([
      'Pëtr Il’ič Čajkovskij',
    ]);
    expect((await api.call('GET', '/api/v1/agents?q=CAJKOVSKIJ')).body.items).toHaveLength(1);

    for (const n of ['Anna 1', 'Anna 2', 'Anna 3', 'Anna 4', 'Anna 5']) await createPerson(n);
    const names: string[] = [];
    let cursor: string | null = null;
    do {
      const url: string = `/api/v1/agents?q=anna&kind=PERSON&limit=2${cursor ? `&cursor=${cursor}` : ''}`;
      const res = await api.call<{ items: { name: string }[]; nextCursor: string | null }>(
        'GET',
        url,
      );
      names.push(...res.body.items.map((x) => x.name));
      cursor = res.body.nextCursor;
    } while (cursor);
    expect(names).toEqual(['Anna 1', 'Anna 2', 'Anna 3', 'Anna 4', 'Anna 5']);
    expect((await api.call('GET', '/api/v1/agents?cursor=rotto')).status).toBe(400);
  });

  it('creare un compositore collega i suoi cataloghi (D-20)', async () => {
    const bach = await createPerson('Johann Sebastian Bach');
    const [bwv] = await api.t.db
      .select({ agentId: schema.catalogues.agentId })
      .from(schema.catalogues)
      .where(eq(schema.catalogues.code, 'BWV'));
    expect(bwv?.agentId).toBe(bach.id);
  });

  it('crediti di un agente; cancellazione bloccata finché ne ha', async () => {
    const verdi = await createPerson('Giuseppe Verdi');
    const work = await api.call('POST', '/api/v1/works', { title: 'Rigoletto', workType: 'OPERA' });
    await api.call('POST', `/api/v1/works/${work.body.id}/credits`, {
      agentId: verdi.id,
      role: 'COMPOSER',
    });
    const credits = await api.call('GET', `/api/v1/agents/${verdi.id}/credits`);
    expect(credits.body.items).toEqual([
      { workId: work.body.id, workTitle: 'Rigoletto', role: 'COMPOSER', creditedAs: null },
    ]);
    const del = await api.call('DELETE', `/api/v1/agents/${verdi.id}`);
    expect(del.status).toBe(409);
    expect(del.body.type).toBe('urn:classic:problem:reference-conflict');

    const nobody = await createPerson('Nessuno');
    expect((await api.call('DELETE', `/api/v1/agents/${nobody.id}`)).status).toBe(204);
    expect((await api.call('GET', `/api/v1/agents/${nobody.id}`)).status).toBe(404);
  });
});
