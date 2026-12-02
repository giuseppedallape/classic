import { loadFakeLibrary } from '@classic/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApi, type TestApi } from '../../test-helpers.ts';

let api: TestApi;
beforeAll(async () => {
  api = await createTestApi();
  await loadFakeLibrary(api.t.db);
});
afterAll(() => api.close());

interface Hit {
  label: string;
  matched: string;
  score: number;
}
const search = async (q: string) =>
  (
    await api.call<{ works: Hit[]; agents: Hit[]; releases: Hit[] }>(
      'GET',
      `/api/v1/search?q=${encodeURIComponent(q)}`,
    )
  ).body;

describe('GET /search', () => {
  it.each([
    ['traviata', 'La traviata'],
    ['flauto magico', 'Die Zauberflöte'], // titolo alternativo
    ['zauberflote', 'Die Zauberflöte'], // senza umlaut
    ['Chiaro di luna', 'Sonata per pianoforte n. 14 in do diesis minore "Quasi una fantasia"'], // titolo popolare
    ['goldberg', 'Aria mit verschiedenen Veränderungen (Variazioni Goldberg)'],
  ])('works: "%s" trova "%s" come primo risultato', async (q, label) => {
    expect((await search(q)).works[0]?.label).toBe(label);
  });

  it('tollera un refuso', async () => {
    expect((await search('travitaa')).works[0]?.label).toBe('La traviata');
  });

  it('agenti: senza accenti, con refusi', async () => {
    expect((await search('Tomas Ilarregui')).agents[0]?.label).toBe('Tomás Ilarregui');
    expect((await search('Beethovn')).agents[0]?.label).toBe('Ludwig van Beethoven');
  });

  it('release per titolo o artista', async () => {
    const { releases } = await search('traviata');
    expect(releases.map((r) => r.label)).toContain('La traviata (Live)');
    expect((await search('Valdoria')).releases.length).toBeGreaterThan(0);
  });

  it('una work trovata per più nomi compare una volta sola, col nome migliore', async () => {
    const { works } = await search('flauto magico');
    expect(works.filter((w) => w.label === 'Die Zauberflöte')).toHaveLength(1);
    expect(works[0]?.matched.toLowerCase()).toContain('flauto magico');
    expect(works[0]?.score).toBeGreaterThan(0.5);
  });

  it('nessun risultato per testo estraneo; q troppo corto è 400', async () => {
    expect(await search('xyzqwk')).toEqual({ works: [], agents: [], releases: [] });
    expect((await api.call('GET', '/api/v1/search?q=a')).status).toBe(400);
  });
});
