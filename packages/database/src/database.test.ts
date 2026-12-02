import { afterAll, describe, expect, inject, it } from 'vitest';
import { createSql } from './index.ts';

describe('database di test', () => {
  const sql = createSql(inject('databaseUrl'), { max: 1 });
  afterAll(() => sql.end());

  it('è un PostgreSQL >= 15 (richiesto da UNIQUE NULLS NOT DISTINCT)', async () => {
    const [row] = await sql<
      { v: number }[]
    >`select current_setting('server_version_num')::int as v`;
    expect(row?.v).toBeGreaterThanOrEqual(150000);
  });
});
