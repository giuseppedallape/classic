import { readFakeLibraryManifest } from '@classic/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApi, type TestApi } from '../../test-helpers.ts';

let api: TestApi;
beforeAll(async () => {
  api = await createTestApi();
});
afterAll(() => api.close());

interface ManifestPart {
  key: string;
  type: string;
  title: string;
  children?: ManifestPart[];
}
interface TreeNode {
  id: string;
  title: string | null;
  partType: string;
  position: number;
  children: TreeNode[];
}

const person = async (name: string) =>
  (await api.call('POST', '/api/v1/agents', { agentKind: 'PERSON', name })).body.id as string;
const work = async (body: object) => {
  const res = await api.call('POST', '/api/v1/works', body);
  expect(res.status).toBe(201);
  return res.body.id as string;
};
const tree = async (workId: string): Promise<TreeNode[]> =>
  (await api.call('GET', `/api/v1/works/${workId}/tree`)).body.items;
const titles = (nodes: TreeNode[]) => nodes.map((n) => n.title);

describe('La traviata costruita interamente via API (criterio M2)', () => {
  const tw = readFakeLibraryManifest().works['verdi-traviata'] as unknown as {
    title: string;
    composer: string;
    librettist: string;
    roles: { name: string; voice: string }[];
    parts: ManifestPart[];
  };
  let id: string;
  const partIds = new Map<string, string>();

  it('work, crediti, titoli, genere, organico', async () => {
    id = await work({
      title: tw.title,
      workType: 'OPERA',
      musicalPeriod: 'ROMANTIC',
      composedBegin: { year: 1852 },
      composedEnd: { year: 1853 },
    });
    const verdi = await person(tw.composer);
    const piave = await person(tw.librettist);
    for (const [agentId, role] of [
      [verdi, 'COMPOSER'],
      [piave, 'LIBRETTIST'],
    ]) {
      expect(
        (await api.call('POST', `/api/v1/works/${id}/credits`, { agentId, role })).status,
      ).toBe(201);
    }
    const t1 = await api.call('POST', `/api/v1/works/${id}/titles`, {
      title: 'La traviata',
      locale: 'it',
      titleType: 'ORIGINAL',
      isPrimary: true,
    });
    expect(t1.status).toBe(201);
    await api.call('POST', `/api/v1/works/${id}/titles`, {
      title: 'The Fallen Woman',
      locale: 'en',
      titleType: 'TRANSLATION',
    });
    expect(
      (await api.call('PUT', `/api/v1/works/${id}/genres`, { genres: ['OPERA'] })).body,
    ).toEqual({
      genres: ['OPERA'],
    });
    const org = await api.call('PUT', `/api/v1/works/${id}/instruments`, {
      instruments: [
        { instrument: 'ORCHESTRA' },
        { instrument: 'CHOIR' },
        { instrument: 'VOICE', count: 6, isSolo: true },
      ],
    });
    expect(org.status).toBe(200);
  });

  it('personaggi con registro vocale', async () => {
    for (const r of tw.roles) {
      const res = await api.call('POST', `/api/v1/works/${id}/roles`, {
        name: r.name,
        voiceType: r.voice,
      });
      expect(res.status).toBe(201);
    }
    const roles = (await api.call('GET', `/api/v1/works/${id}/roles`)).body.items;
    expect(roles.map((r: { name: string }) => r.name)).toEqual(tw.roles.map((r) => r.name));
    expect(roles[0]).toMatchObject({ voiceType: 'SOPRANO', position: 1 });
    const dup = await api.call('POST', `/api/v1/works/${id}/roles`, { name: 'Annina' });
    expect(dup.status).toBe(409);
  });

  it('albero: atti, scene e numeri, tre livelli', async () => {
    const build = async (parts: ManifestPart[], parentId: string | null) => {
      for (const p of parts) {
        const res = await api.call('POST', `/api/v1/works/${id}/parts`, {
          parentId,
          partType: p.type,
          title: p.title,
        });
        expect(res.status).toBe(201);
        partIds.set(p.key, res.body.id);
        if (p.children) await build(p.children, res.body.id);
      }
    };
    await build(tw.parts, null);
    const t = await tree(id);
    expect(titles(t)).toEqual(['Atto primo', 'Atto secondo', 'Atto terzo']);
    expect(titles(t[1]?.children ?? [])).toEqual(['Scena prima', 'Scena seconda']);
    expect(t[1]?.children[1]?.children.map((n) => n.partType)).toContain('CHORUS');
    expect(t[0]?.children.map((n) => n.position)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('il dettaglio riassume tutto', async () => {
    const d = (await api.call('GET', `/api/v1/works/${id}`)).body;
    expect(d).toMatchObject({
      title: 'La traviata',
      workType: 'OPERA',
      composedBegin: { year: 1852 },
      locked: false,
      origin: 'MANUAL',
      genres: ['OPERA'],
    });
    expect(d.credits.map((c: { role: string }) => c.role)).toEqual(['COMPOSER', 'LIBRETTIST']);
    expect(d.titles).toHaveLength(2);
  });
});

describe('work_parts: inserimento, spostamento, cancellazione', () => {
  let id: string;
  const part = async (title: string, extra: object = {}) => {
    const res = await api.call('POST', `/api/v1/works/${id}/parts`, {
      partType: 'MOVEMENT',
      title,
      ...extra,
    });
    expect(res.status).toBe(201);
    return res.body.id as string;
  };

  beforeAll(async () => {
    id = await work({ title: 'Suite di prova' });
  });

  it('inserire in una posizione fa scalare i fratelli', async () => {
    await part('A');
    await part('C');
    await part('B', { position: 2 });
    await part('Z', { position: 99 });
    expect(titles(await tree(id))).toEqual(['A', 'B', 'C', 'Z']);
  });

  it('riordino tra fratelli', async () => {
    const z = (await tree(id)).find((n) => n.title === 'Z')?.id;
    const res = await api.call('PATCH', `/api/v1/works/${id}/parts/${z}`, { position: 1 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ position: 1, locked: true });
    const t = await tree(id);
    expect(titles(t)).toEqual(['Z', 'A', 'B', 'C']);
    expect(t.map((n) => n.position)).toEqual([1, 2, 3, 4]);
  });

  it('cambio di padre: compatta i vecchi fratelli e inserisce tra i nuovi', async () => {
    const t = await tree(id);
    const [z, a, b] = t.map((n) => n.id);
    await part('A1', { parentId: a });
    await part('A2', { parentId: a });
    const res = await api.call('PATCH', `/api/v1/works/${id}/parts/${b}`, {
      parentId: a,
      position: 2,
    });
    expect(res.status).toBe(200);
    const after = await tree(id);
    expect(titles(after)).toEqual(['Z', 'A', 'C']);
    expect(after.map((n) => n.position)).toEqual([1, 2, 3]);
    expect(titles(after[1]?.children ?? [])).toEqual(['A1', 'B', 'A2']);

    // torna alla radice, in fondo
    await api.call('PATCH', `/api/v1/works/${id}/parts/${b}`, { parentId: null });
    expect(titles(await tree(id))).toEqual(['Z', 'A', 'C', 'B']);
    void z;
  });

  it('spostare una parte sotto un proprio discendente è rifiutato e non lascia tracce', async () => {
    const t = await tree(id);
    const a = t[1];
    const a1 = a?.children[0]?.id;
    const res = await api.call('PATCH', `/api/v1/works/${id}/parts/${a?.id}`, { parentId: a1 });
    expect(res.status).toBe(422);
    expect(res.body.constraint).toBe('work_parts_no_cycle');
    expect(await tree(id)).toEqual(t);
  });

  it('un padre di un’altra work è rifiutato', async () => {
    const other = await work({ title: 'Altra' });
    const foreign = (
      await api.call('POST', `/api/v1/works/${other}/parts`, { partType: 'MOVEMENT', title: 'X' })
    ).body.id;
    const res = await api.call('POST', `/api/v1/works/${id}/parts`, {
      partType: 'MOVEMENT',
      title: 'Y',
      parentId: foreign,
    });
    expect(res.status).toBe(422);
    // e la parte di un'altra work non si raggiunge da qui
    expect(
      (await api.call('PATCH', `/api/v1/works/${id}/parts/${foreign}`, { title: 'Z' })).status,
    ).toBe(404);
  });

  it('una parte senza titolo né numero viola il vincolo; tipo sconosciuto è 422', async () => {
    const noTitle = await api.call('POST', `/api/v1/works/${id}/parts`, { partType: 'MOVEMENT' });
    expect(noTitle.status).toBe(422);
    expect(noTitle.body.constraint).toBe('work_parts_title_or_number');
    const badType = await api.call('POST', `/api/v1/works/${id}/parts`, {
      partType: 'NULLA',
      title: 'x',
    });
    expect(badType.status).toBe(422);
    expect(badType.body.code).toBe('NULLA');
  });

  it('cancellare una parte elimina il sottoalbero e ricompatta', async () => {
    const t = await tree(id);
    const a = t[1]?.id;
    expect((await api.call('DELETE', `/api/v1/works/${id}/parts/${a}`)).status).toBe(204);
    const after = await tree(id);
    expect(titles(after)).toEqual(['Z', 'C', 'B']);
    expect(after.map((n) => n.position)).toEqual([1, 2, 3]);
    expect(after.flatMap((n) => n.children)).toEqual([]);
  });
});

describe('numeri di catalogo e crediti', () => {
  it('Op. 27 di Chopin e di Beethoven convivono; il doppione per compositore è segnalato', async () => {
    const chopin = await person('Fryderyk Chopin');
    const beethoven = await person('Ludwig van Beethoven (cat.)');
    const n1 = await work({ title: 'Notturno op. 27 n. 1' });
    const n1bis = await work({ title: 'Notturno (doppione)' });
    const sonata = await work({ title: 'Sonata quasi una fantasia' });
    for (const [w, a] of [
      [n1, chopin],
      [n1bis, chopin],
      [sonata, beethoven],
    ]) {
      await api.call('POST', `/api/v1/works/${w}/credits`, { agentId: a, role: 'COMPOSER' });
    }
    const add = (w: string, number: string) =>
      api.call('POST', `/api/v1/works/${w}/catalogue-numbers`, {
        catalogue: 'OP',
        number,
        isPrimary: true,
      });

    const first = await add(n1, '27 No. 1');
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({
      catalogueNumber: { display: 'Op. 27 No. 1', isPrimary: true },
      warnings: [],
    });
    expect((await add(sonata, '27 No. 1')).body.warnings).toEqual([]);
    const dup = await add(n1bis, '27  no.1');
    expect(dup.status).toBe(201);
    expect(dup.body.warnings).toEqual([
      { code: 'DUPLICATE_FOR_COMPOSER', workId: n1, title: 'Notturno op. 27 n. 1' },
    ]);

    // stessa work, stesso numero: vincolo unico
    expect((await add(n1, '27 No. 1')).status).toBe(409);

    const list = await api.call('GET', `/api/v1/works?scope=all&composerId=${chopin}`);
    expect(
      list.body.items
        .map((w: { primaryCatalogueNumber: string }) => w.primaryCatalogueNumber)
        .sort(),
    ).toEqual(['Op. 27  no.1', 'Op. 27 No. 1']);
  });

  it('un nuovo numero primario sostituisce il precedente', async () => {
    const w = await work({ title: 'Messa' });
    await api.call('POST', `/api/v1/works/${w}/catalogue-numbers`, {
      catalogue: 'KV',
      number: '626',
      isPrimary: true,
    });
    await api.call('POST', `/api/v1/works/${w}/catalogue-numbers`, {
      catalogue: 'OP',
      number: '1',
      isPrimary: true,
    });
    const d = (await api.call('GET', `/api/v1/works/${w}`)).body;
    expect(
      d.catalogueNumbers.map((n: { display: string; isPrimary: boolean }) => [
        n.display,
        n.isPrimary,
      ]),
    ).toEqual([
      ['Op. 1', true],
      ['KV 626', false],
    ]);
  });

  it('D-19: un ruolo da esecuzione non può essere un credito della composizione', async () => {
    const w = await work({ title: 'Sinfonia' });
    const a = await person('Direttore qualunque');
    const res = await api.call('POST', `/api/v1/works/${w}/credits`, {
      agentId: a,
      role: 'CONDUCTOR',
    });
    expect(res.status).toBe(422);
    expect(res.body.role).toBe('CONDUCTOR');
    const missing = await api.call('POST', `/api/v1/works/${w}/credits`, {
      agentId: crypto.randomUUID(),
      role: 'COMPOSER',
    });
    expect(missing.status).toBe(422);
    const ok = await api.call('POST', `/api/v1/works/${w}/credits`, {
      agentId: a,
      role: 'ARRANGER',
    });
    expect(ok.status).toBe(201);
    expect(
      (await api.call('POST', `/api/v1/works/${w}/credits`, { agentId: a, role: 'ARRANGER' }))
        .status,
    ).toBe(409);
    expect((await api.call('DELETE', `/api/v1/works/${w}/credits/${ok.body.id}`)).status).toBe(204);
  });
});

describe('works: aggiornamento, elenco, cancellazione', () => {
  it('PATCH imposta locked; un codice sconosciuto è 422', async () => {
    const w = await work({ title: 'Sonata', key: 'C_MAJOR' });
    const res = await api.call('PATCH', `/api/v1/works/${w}`, {
      title: 'Sonata in do',
      key: 'C_MINOR',
    });
    expect(res.body).toMatchObject({ title: 'Sonata in do', key: 'C_MINOR', locked: true });
    expect((await api.call('PATCH', `/api/v1/works/${w}`, { key: 'H_MAJOR' })).status).toBe(422);
    expect((await api.call('PATCH', `/api/v1/works/${w}`, { key: null })).body.key).toBeNull();
    expect(
      (await api.call('PATCH', `/api/v1/works/${crypto.randomUUID()}`, { title: 'x' })).status,
    ).toBe(404);
  });

  it('la ricerca per titolo guarda anche i titoli alternativi, senza accenti', async () => {
    const w = await work({ title: 'Die Zauberflöte' });
    await api.call('POST', `/api/v1/works/${w}/titles`, {
      title: 'Il flauto magico',
      locale: 'it',
      titleType: 'TRANSLATION',
    });
    for (const q of ['zauberflote', 'FLAUTO']) {
      const res = await api.call('GET', `/api/v1/works?scope=all&q=${q}`);
      expect(res.body.items.map((x: { id: string }) => x.id)).toEqual([w]);
    }
    // i caratteri jolly di LIKE sono letterali
    expect((await api.call('GET', '/api/v1/works?scope=all&q=%25')).body.items).toEqual([]);
  });

  it('di default /works mostra solo il catalogo personale (D-06)', async () => {
    const w = await work({ title: 'Mai posseduta' });
    const owned = await api.call('GET', '/api/v1/works?q=posseduta');
    expect(owned.body.items).toEqual([]);
    const all = await api.call('GET', '/api/v1/works?q=posseduta&scope=all');
    expect(all.body.items.map((x: { id: string }) => x.id)).toEqual([w]);
    expect((await api.call('GET', '/api/v1/works?scope=boh')).status).toBe(400);
  });

  it('cancellazione: 204, poi 404', async () => {
    const w = await work({ title: 'Da cancellare' });
    expect((await api.call('DELETE', `/api/v1/works/${w}`)).status).toBe(204);
    expect((await api.call('GET', `/api/v1/works/${w}`)).status).toBe(404);
    expect((await api.call('DELETE', `/api/v1/works/${w}`)).status).toBe(404);
  });
});
