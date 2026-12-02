// Criteri di accettazione 6–12 (SPEC §9) percorsi interamente via API: criterio di chiusura di M3.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApi, type TestApi } from '../../test-helpers.ts';

let api: TestApi;
beforeAll(async () => {
  api = await createTestApi();
});
afterAll(() => api.close());

const created = async (method: 'POST', url: string, body: object) => {
  const res = await api.call(method, url, body);
  if (res.status !== 201) throw new Error(`${url}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
};
const agent = async (name: string, kind: 'PERSON' | 'ENSEMBLE' = 'PERSON', ensembleKind?: string) =>
  (
    await created('POST', '/api/v1/agents', {
      agentKind: kind,
      name,
      ...(ensembleKind ? { ensembleKind } : {}),
    })
  ).id as string;

const KEYS = [
  'traviata',
  'rigoletto',
  'atto1',
  'brindisi',
  'scena',
  'aria',
  'caroNome',
  'violetta',
  'alfredo',
  'gilda',
  'verdi',
  'quarenghi',
  'orchestra',
  'coro',
  'santangeli',
  'ilarregui',
  'producer',
  'performance',
  'recScena',
  'recBrindisi',
  'release',
  'remaster',
  'trackBrindisi',
  'trackPreludio',
] as const;
/** Id creati dai test, in ordine di esecuzione (ogni test usa quelli dei precedenti). */
const ids = {} as Record<(typeof KEYS)[number], string>;

describe('M3 — dalla work alla libreria personale', () => {
  beforeAll(async () => {
    // due opere: La traviata con alcune parti e personaggi, Rigoletto per i casi di incoerenza
    ids.traviata = (
      await created('POST', '/api/v1/works', { title: 'La traviata', workType: 'OPERA' })
    ).id;
    ids.rigoletto = (
      await created('POST', '/api/v1/works', { title: 'Rigoletto', workType: 'OPERA' })
    ).id;
    const part = async (
      key: (typeof KEYS)[number],
      workId: string,
      partType: string,
      title: string,
      parentId?: string,
    ) => {
      ids[key] = (
        await created('POST', `/api/v1/works/${workId}/parts`, { partType, title, parentId })
      ).id;
    };
    await part('atto1', ids.traviata, 'ACT', 'Atto primo');
    await part('brindisi', ids.traviata, 'NUMBER', "Libiamo ne' lieti calici", ids.atto1);
    await part('scena', ids.traviata, 'RECITATIVE', 'È strano!', ids.atto1);
    await part('aria', ids.traviata, 'ARIA', "Ah, fors'è lui", ids.atto1);
    await part('caroNome', ids.rigoletto, 'ARIA', 'Caro nome');
    const role = async (
      key: (typeof KEYS)[number],
      workId: string,
      name: string,
      voiceType: string,
    ) => {
      ids[key] = (await created('POST', `/api/v1/works/${workId}/roles`, { name, voiceType })).id;
    };
    await role('violetta', ids.traviata, 'Violetta Valéry', 'SOPRANO');
    await role('alfredo', ids.traviata, 'Alfredo Germont', 'TENOR');
    await role('gilda', ids.rigoletto, 'Gilda', 'SOPRANO');

    ids.verdi = await agent('Giuseppe Verdi');
    await created('POST', `/api/v1/works/${ids.traviata}/credits`, {
      agentId: ids.verdi,
      role: 'COMPOSER',
    });
    await created('POST', `/api/v1/works/${ids.rigoletto}/credits`, {
      agentId: ids.verdi,
      role: 'COMPOSER',
    });
    ids.quarenghi = await agent('Benedetta Quarenghi');
    ids.orchestra = await agent(
      'Orchestra del Teatro Comunale di Valdoria',
      'ENSEMBLE',
      'ORCHESTRA',
    );
    ids.coro = await agent('Coro del Teatro Comunale di Valdoria', 'ENSEMBLE', 'CHOIR');
    ids.santangeli = await agent('Mirella Santangeli');
    ids.ilarregui = await agent('Tomás Ilarregui');
    ids.producer = await agent('Elio Marchetti');
  });

  it('7. performance con direttore, orchestra, coro e cast', async () => {
    const p = await created('POST', '/api/v1/performances', {
      workId: ids.traviata,
      performanceType: 'LIVE',
      dateBegin: { year: 2004, month: 1, day: 23 },
      venue: 'Teatro Comunale di Valdoria',
      credits: [
        { agentId: ids.quarenghi, role: 'CONDUCTOR' },
        { agentId: ids.orchestra, role: 'ORCHESTRA' },
        { agentId: ids.coro, role: 'CHOIR' },
      ],
      cast: [
        { dramaticRoleId: ids.violetta, agentId: ids.santangeli },
        { dramaticRoleId: ids.alfredo, agentId: ids.ilarregui },
      ],
    });
    ids.performance = p.id;
    expect(p).toMatchObject({
      workTitle: 'La traviata',
      performanceType: 'LIVE',
      dateBegin: { year: 2004, month: 1, day: 23 },
    });
    expect(p.credits.map((c: { role: string }) => c.role)).toEqual([
      'CONDUCTOR',
      'ORCHESTRA',
      'CHOIR',
    ]);
    expect(
      p.cast.map((c: { roleName: string; agentName: string }) => [c.roleName, c.agentName]),
    ).toEqual([
      ['Violetta Valéry', 'Mirella Santangeli'],
      ['Alfredo Germont', 'Tomás Ilarregui'],
    ]);
  });

  it('7b. impossibile assegnare al cast un personaggio di un’altra opera', async () => {
    const res = await api.call('POST', `/api/v1/performances/${ids.performance}/cast`, {
      dramaticRoleId: ids.gilda,
      agentId: ids.santangeli,
    });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('ROLE_OF_ANOTHER_WORK');
    // anche in creazione, e la performance non viene creata
    const before = (await api.call('GET', `/api/v1/performances?workId=${ids.traviata}`)).body.items
      .length;
    const bad = await api.call('POST', '/api/v1/performances', {
      workId: ids.traviata,
      cast: [{ dramaticRoleId: ids.gilda, agentId: ids.santangeli }],
    });
    expect(bad.status).toBe(422);
    expect(
      (await api.call('GET', `/api/v1/performances?workId=${ids.traviata}`)).body.items,
    ).toHaveLength(before);
  });

  it('7c. un ruolo da composizione non è un credito di esecuzione (D-19)', async () => {
    const res = await api.call('POST', `/api/v1/performances/${ids.performance}/credits`, {
      agentId: ids.verdi,
      role: 'LIBRETTIST',
    });
    expect(res.status).toBe(422);
  });

  it('8. recording collegata alla performance che copre recitativo + aria', async () => {
    const rec = await created('POST', '/api/v1/recordings', {
      performanceId: ids.performance,
      title: "Atto I: È strano! … Ah, fors'è lui",
      durationMs: 540_000,
      works: [
        { workId: ids.traviata, workPartId: ids.scena },
        { workId: ids.traviata, workPartId: ids.aria },
      ],
      credits: [{ agentId: ids.producer, role: 'PRODUCER' }],
    });
    ids.recScena = rec.id;
    expect(rec.works.map((w: { partTitle: string }) => w.partTitle)).toEqual([
      'È strano!',
      "Ah, fors'è lui",
    ]);
    // crediti effettivi = quelli della performance più quelli propri
    expect(
      rec.effectiveCredits
        .map((c: { role: string; source: string }) => `${c.source}:${c.role}`)
        .sort(),
    ).toEqual([
      'PERFORMANCE:CHOIR',
      'PERFORMANCE:CONDUCTOR',
      'PERFORMANCE:ORCHESTRA',
      'RECORDING:PRODUCER',
    ]);
  });

  it('8b. una recording di una performance contiene solo la work eseguita', async () => {
    const res = await api.call('POST', '/api/v1/recordings', {
      performanceId: ids.performance,
      title: 'Caro nome',
      works: [{ workId: ids.rigoletto, workPartId: ids.caroNome }],
    });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('RECORDING_WORK_MISMATCH');
    const wrongPart = await api.call('POST', '/api/v1/recordings', {
      title: 'x',
      works: [{ workId: ids.traviata, workPartId: ids.caroNome }],
    });
    expect(wrongPart.status).toBe(422);
  });

  it('9. release con due supporti, tracce ordinate, due etichette con numeri diversi', async () => {
    const l1 = await created('POST', '/api/v1/labels', { name: 'Edizioni del Palco' });
    const l2 = await created('POST', '/api/v1/labels', { name: 'Valdoria Classics' });
    const r = await created('POST', '/api/v1/releases', {
      title: 'La traviata (Live)',
      displayArtist: 'Giuseppe Verdi; Benedetta Quarenghi',
      releaseDate: { year: 2005 },
      country: 'IT',
      labels: [
        { labelId: l1.id, catalogNumber: 'EDP 2004-2' },
        { labelId: l2.id, catalogNumber: 'VC 0117' },
      ],
      credits: [{ agentId: ids.producer, role: 'PRODUCER' }],
      media: [
        {
          format: 'CD',
          tracks: [
            { title: 'Preludio' },
            {
              title: "Libiamo ne' lieti calici",
              durationMs: 180_000,
              works: [{ workId: ids.traviata, workPartId: ids.brindisi }],
            },
            { title: "È strano! … Ah, fors'è lui", recordingId: ids.recScena },
          ],
        },
        { format: 'CD', tracks: [{ title: 'Atto secondo' }, { number: '2a', title: 'Coda' }] },
      ],
    });
    ids.release = r.id;
    expect(
      r.labels.map((l: { labelName: string; catalogNumber: string }) => [
        l.labelName,
        l.catalogNumber,
      ]),
    ).toEqual([
      ['Edizioni del Palco', 'EDP 2004-2'],
      ['Valdoria Classics', 'VC 0117'],
    ]);
    expect(
      r.media.map((m: { position: number; tracks: unknown[] }) => [m.position, m.tracks.length]),
    ).toEqual([
      [1, 3],
      [2, 2],
    ]);
    const disc1 = r.media[0].tracks;
    expect(disc1.map((t: { position: number; number: string }) => [t.position, t.number])).toEqual([
      [1, '1'],
      [2, '2'],
      [3, '3'],
    ]);
    expect(r.media[1].tracks[1].number).toBe('2a');
    expect(disc1.map((t: { musicSource: string }) => t.musicSource)).toEqual([
      'NONE',
      'DIRECT',
      'RECORDING',
    ]);
    expect(disc1[2].music).toHaveLength(2);
    ids.trackBrindisi = disc1[1].id;
    ids.trackPreludio = disc1[0].id;
    expect(r.owned).toBe(false);
  });

  it('9b. la release è tutta o niente: un errore su una traccia annulla tutto', async () => {
    const before = (await api.call('GET', '/api/v1/releases?q=Fallita')).body.items.length;
    const res = await api.call('POST', '/api/v1/releases', {
      title: 'Fallita',
      media: [
        {
          format: 'CD',
          tracks: [{ title: 'ok' }, { title: 'ko', recordingId: crypto.randomUUID() }],
        },
      ],
    });
    expect(res.status).toBe(422);
    expect((await api.call('GET', '/api/v1/releases?q=Fallita')).body.items).toHaveLength(before);
    const both = await api.call('POST', '/api/v1/releases', {
      title: 'Doppia fonte',
      media: [
        {
          format: 'CD',
          tracks: [{ recordingId: ids.recScena, works: [{ workId: ids.traviata }] }],
        },
      ],
    });
    expect(both.status).toBe(400);
  });

  it('10. collegare una recording a una traccia con mapping diretto sposta il mapping (D-07)', async () => {
    const rec = await created('POST', '/api/v1/recordings', {
      performanceId: ids.performance,
      title: "Libiamo ne' lieti calici",
    });
    ids.recBrindisi = rec.id;
    expect(rec.works).toEqual([]);
    const res = await api.call(
      'PATCH',
      `/api/v1/releases/${ids.release}/tracks/${ids.trackBrindisi}`,
      {
        recordingId: rec.id,
      },
    );
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ recordingId: rec.id, musicSource: 'RECORDING' });
    expect(res.body.music.map((m: { partTitle: string }) => m.partTitle)).toEqual([
      "Libiamo ne' lieti calici",
    ]);
    const after = (await api.call('GET', `/api/v1/recordings/${rec.id}`)).body;
    expect(after.works.map((w: { workPartId: string }) => w.workPartId)).toEqual([ids.brindisi]);
    expect(after.tracks).toHaveLength(1);
    // ora il contenuto si modifica sulla recording, non sulla traccia
    const direct = await api.call(
      'PATCH',
      `/api/v1/releases/${ids.release}/tracks/${ids.trackBrindisi}`,
      {
        works: [{ workId: ids.traviata }],
      },
    );
    expect(direct.status).toBe(422);
    expect(direct.body.code).toBe('TRACK_HAS_RECORDING');
  });

  it('10b. il collegamento rispetta la coerenza con la performance e non lascia tracce', async () => {
    const mapped = await api.call(
      'PATCH',
      `/api/v1/releases/${ids.release}/tracks/${ids.trackPreludio}`,
      {
        works: [{ workId: ids.rigoletto }],
      },
    );
    expect(mapped.body).toMatchObject({ musicSource: 'DIRECT' });
    const res = await api.call(
      'PATCH',
      `/api/v1/releases/${ids.release}/tracks/${ids.trackPreludio}`,
      {
        recordingId: ids.recBrindisi,
      },
    );
    expect(res.status).toBe(422);
    const media = (await api.call('GET', `/api/v1/releases/${ids.release}/media`)).body.items;
    expect(media[0].tracks[0]).toMatchObject({ recordingId: null, musicSource: 'DIRECT' });
    // ripristina: il preludio torna senza contenuto
    await api.call('PATCH', `/api/v1/releases/${ids.release}/tracks/${ids.trackPreludio}`, {
      works: [],
    });
  });

  it('10c. scollegare la recording copia il contenuto nel mapping diretto', async () => {
    const res = await api.call(
      'PATCH',
      `/api/v1/releases/${ids.release}/tracks/${ids.trackBrindisi}`,
      {
        recordingId: null,
      },
    );
    expect(res.body).toMatchObject({ recordingId: null, musicSource: 'DIRECT' });
    expect(res.body.music.map((m: { workPartId: string }) => m.workPartId)).toEqual([ids.brindisi]);
    await api.call('PATCH', `/api/v1/releases/${ids.release}/tracks/${ids.trackBrindisi}`, {
      recordingId: ids.recBrindisi,
    });
  });

  it('11. la stessa recording riusata da una ristampa rimasterizzata', async () => {
    const remaster = await created('POST', '/api/v1/releases', {
      title: 'La traviata (Live, remastered)',
      releaseDate: { year: 2015 },
      media: [
        {
          format: 'DIGITAL',
          tracks: [{ title: "Ah, fors'è lui (remastered)", recordingId: ids.recScena }],
        },
      ],
    });
    ids.remaster = remaster.id;
    const rec = (await api.call('GET', `/api/v1/recordings/${ids.recScena}`)).body;
    expect(rec.tracks.map((t: { releaseId: string }) => t.releaseId).sort()).toEqual(
      [ids.release, ids.remaster].sort(),
    );
  });

  it('12. possesso: owned_works restituisce esattamente le works raggiungibili', async () => {
    expect((await api.call('GET', '/api/v1/library/works')).body.items).toEqual([]);
    const own = await api.call('POST', '/api/v1/library/releases', {
      releaseId: ids.release,
      ownershipType: 'PHYSICAL',
      acquiredOn: '2006-03-01',
    });
    expect(own.status).toBe(201);
    expect(own.body).toMatchObject({
      title: 'La traviata (Live)',
      ownershipType: 'PHYSICAL',
      acquiredOn: '2006-03-01',
    });
    expect(
      (
        await api.call('POST', '/api/v1/library/releases', {
          releaseId: ids.release,
          ownershipType: 'RIP',
        })
      ).status,
    ).toBe(409);

    const owned = (await api.call('GET', '/api/v1/library/works')).body.items;
    expect(owned.map((w: { id: string }) => w.id)).toEqual([ids.traviata]);
    expect(owned[0].composers).toEqual([{ id: ids.verdi, name: 'Giuseppe Verdi' }]);
    // /works di default coincide con il catalogo personale
    expect(
      (await api.call('GET', '/api/v1/works')).body.items.map((w: { id: string }) => w.id),
    ).toEqual([ids.traviata]);
    expect(
      (await api.call('GET', '/api/v1/releases?owned=true')).body.items.map(
        (r: { id: string }) => r.id,
      ),
    ).toEqual([ids.release]);
    expect((await api.call('GET', `/api/v1/releases/${ids.release}`)).body.owned).toBe(true);
  });

  it('una release posseduta non si cancella; togliendola dalla libreria il catalogo resta', async () => {
    const del = await api.call('DELETE', `/api/v1/releases/${ids.release}`);
    expect(del.status).toBe(409);
    expect(del.body.constraint).toBe('library_releases_release_id_releases_id_fk');
    const p = await api.call('PATCH', `/api/v1/library/releases/${ids.release}`, {
      ownershipType: 'RIP',
    });
    expect(p.body.ownershipType).toBe('RIP');
    expect((await api.call('DELETE', `/api/v1/library/releases/${ids.release}`)).status).toBe(204);
    expect((await api.call('GET', '/api/v1/library/works')).body.items).toEqual([]);
    expect((await api.call('GET', `/api/v1/works/${ids.traviata}`)).status).toBe(200);
    await created('POST', '/api/v1/library/releases', {
      releaseId: ids.release,
      ownershipType: 'PHYSICAL',
    });
  });

  it('orfani: elencati per tipo, mai cancellati', async () => {
    const res = await api.call('GET', '/api/v1/maintenance/orphans');
    expect(res.status).toBe(200);
    const labelsOf = (type: string) => res.body[type].items.map((x: { label: string }) => x.label);
    expect(labelsOf('works')).toEqual(['Rigoletto']);
    expect(labelsOf('releases')).toEqual(['La traviata (Live, remastered)']);
    expect(res.body.recordings.total).toBe(0);
    expect(res.body.performances.total).toBe(0);
    // Verdi è raggiungibile (compositore della Traviata), il direttore pure; il produttore è sulla release
    expect(labelsOf('agents')).toEqual([]);
    const only = await api.call('GET', '/api/v1/maintenance/orphans?types=works&limit=1');
    expect(Object.keys(only.body)).toEqual(['works']);
    expect((await api.call('GET', '/api/v1/maintenance/orphans?types=boh')).status).toBe(400);
  });

  it('cancellazioni bloccate da riferimenti: performance con recordings, recording su tracce', async () => {
    expect((await api.call('DELETE', `/api/v1/performances/${ids.performance}`)).status).toBe(409);
    expect((await api.call('DELETE', `/api/v1/recordings/${ids.recScena}`)).status).toBe(409);
    expect((await api.call('DELETE', `/api/v1/works/${ids.traviata}`)).status).toBe(409);
  });

  it('ogni update via API imposta locked', async () => {
    for (const [url, body] of [
      [`/api/v1/releases/${ids.release}`, { barcode: '8000000000017' }],
      [`/api/v1/performances/${ids.performance}`, { notes: 'Prima della nuova produzione' }],
      [`/api/v1/recordings/${ids.recScena}`, { durationMs: 541_000 }],
    ] as const) {
      const res = await api.call('PATCH', url, body);
      expect(res.status).toBe(200);
      expect(res.body.locked).toBe(true);
    }
    // cambiare performance a una recording ricontrolla la coerenza
    const other = await created('POST', '/api/v1/performances', { workId: ids.rigoletto });
    const res = await api.call('PATCH', `/api/v1/recordings/${ids.recScena}`, {
      performanceId: other.id,
    });
    expect(res.status).toBe(422);
  });
});
