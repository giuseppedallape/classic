import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.ts';

const valid = {
  DATABASE_URL: 'postgres://classic:classic@localhost:5432/classic',
  API_TOKEN: 'x'.repeat(32),
};

describe('loadConfig', () => {
  it('accetta una configurazione minima e applica i default', () => {
    expect(loadConfig(valid)).toEqual({
      ...valid,
      HOST: '0.0.0.0',
      PORT: 3000,
      LOG_LEVEL: 'info',
    });
  });

  it('converte PORT in numero', () => {
    expect(loadConfig({ ...valid, PORT: '8080' }).PORT).toBe(8080);
  });

  it('rifiuta un ambiente senza API_TOKEN', () => {
    const { API_TOKEN: _, ...env } = valid;
    expect(() => loadConfig(env)).toThrow(ConfigError);
  });

  it('rifiuta un token corto senza mostrarne il valore', () => {
    const secret = 'troppo-corto-segreto';
    const fn = () => loadConfig({ ...valid, API_TOKEN: secret });
    expect(fn).toThrow(/API_TOKEN/);
    expect(fn).not.toThrow(new RegExp(secret));
  });

  it('rifiuta un DATABASE_URL che non è postgres', () => {
    expect(() => loadConfig({ ...valid, DATABASE_URL: 'mysql://localhost/x' })).toThrow(
      /DATABASE_URL/,
    );
  });
});
