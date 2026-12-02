import { Validator } from '@seriousme/openapi-schema-validator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApi, type TestApi } from './test-helpers.ts';

let api: TestApi;
beforeAll(async () => {
  api = await createTestApi();
});
afterAll(() => api.close());

describe('app', () => {
  it('GET /health risponde ok senza autenticazione', async () => {
    const res = await api.app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', service: 'classical-library-engine' });
  });

  it.each([
    ['senza header', undefined],
    ['token sbagliato', 'Bearer sbagliato'],
    ['schema sbagliato', `Basic ${'t'.repeat(48)}`],
  ])('rifiuta le richieste %s con 401 problem+json', async (_, authorization) => {
    const res = await api.app.inject({
      method: 'GET',
      url: '/api/v1/agents',
      ...(authorization ? { headers: { authorization } } : {}),
    });
    expect(res.statusCode).toBe(401);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.headers['www-authenticate']).toBe('Bearer');
    expect(res.json()).toMatchObject({ status: 401, type: 'urn:classic:problem:unauthorized' });
  });

  it('una rotta inesistente è un 404 problem+json', async () => {
    const res = await api.call('GET', '/api/v1/nulla');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ status: 404, instance: '/api/v1/nulla' });
  });

  it('un errore di validazione elenca i campi', async () => {
    const res = await api.call('POST', '/api/v1/agents', { agentKind: 'PERSON' });
    expect(res.status).toBe(400);
    expect(res.body.type).toBe('urn:classic:problem:validation');
    expect(res.body.errors).toContainEqual(expect.objectContaining({ in: 'body', path: '/name' }));
  });

  it('un UUID malformato nel path è un 400, non un 500', async () => {
    expect((await api.call('GET', '/api/v1/works/non-un-uuid')).status).toBe(400);
  });

  it('i vocabolari sono consultabili', async () => {
    const list = await api.call('GET', '/api/v1/vocabularies');
    expect(list.body.items).toContain('musical-keys');
    const keys = await api.call('GET', '/api/v1/vocabularies/musical-keys');
    expect(keys.body.items).toHaveLength(30);
    expect((await api.call('GET', '/api/v1/vocabularies/nulla')).status).toBe(404);
  });

  it('documentazione pubblica e OpenAPI valido', async () => {
    const res = await api.app.inject({ method: 'GET', url: '/api/v1/docs/json' });
    expect(res.statusCode).toBe(200);
    const spec = res.json();
    const result = await new Validator().validate(spec);
    expect(result.errors ?? []).toEqual([]);
    expect(result.valid).toBe(true);
    expect(Object.keys(spec.paths)).toEqual(
      expect.arrayContaining([
        '/api/v1/works/{id}/tree',
        '/api/v1/agents/{id}/aliases',
        '/api/v1/search',
      ]),
    );
    expect(spec.paths['/health']).toBeUndefined();
    const ui = await api.app.inject({ method: 'GET', url: '/api/v1/docs' });
    expect(ui.statusCode).toBeLessThan(400);
  });
});
