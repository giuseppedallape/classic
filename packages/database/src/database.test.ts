import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from './testing.ts';

describe('database di test', () => {
  let t: TestDatabase;
  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(() => t.drop());

  it('è un PostgreSQL >= 15 (richiesto da UNIQUE NULLS NOT DISTINCT)', async () => {
    const [row] = await t.db.execute<{ v: number }>(
      sql`select current_setting('server_version_num')::int as v`,
    );
    expect(row?.v).toBeGreaterThanOrEqual(150000);
  });

  it('contiene gli schemi creati dalle migrazioni', async () => {
    const rows = await t.db.execute<{ nspname: string }>(
      sql`select nspname from pg_namespace where nspname in ('metadata', 'people') order by 1`,
    );
    expect(rows.map((r) => r.nspname)).toEqual(['metadata', 'people']);
  });
});
