import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';

describe('app', () => {
  const app = buildApp({ LOG_LEVEL: 'silent' });
  afterAll(() => app.close());

  it('GET /health risponde ok senza autenticazione', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', service: 'classical-library-engine' });
  });
});
