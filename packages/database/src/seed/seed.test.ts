import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { creditRoles, metadataSources } from '../schema/index.ts';
import { createTestDatabase, type TestDatabase } from '../testing.ts';
import { CREDIT_ROLES, METADATA_SOURCES } from './data.ts';
import { seedDatabase } from './index.ts';

describe('seed', () => {
  let t: TestDatabase;
  beforeAll(async () => {
    // il template ha già ricevuto un seed: questo database parte popolato
    t = await createTestDatabase();
  });
  afterAll(() => t.drop());

  it('popola tutte le voci attese', async () => {
    expect(await t.db.$count(metadataSources)).toBe(METADATA_SOURCES.length);
    expect(await t.db.$count(creditRoles)).toBe(CREDIT_ROLES.length);
  });

  it('è idempotente: rieseguito due volte non duplica nulla e non cambia gli id', async () => {
    const before = await t.db.select().from(creditRoles).orderBy(creditRoles.code);
    const first = await seedDatabase(t.db);
    const second = await seedDatabase(t.db);
    expect(first).toEqual(second);
    expect(second).toEqual({
      metadata_sources: METADATA_SOURCES.length,
      credit_roles: CREDIT_ROLES.length,
    });
    const after = await t.db.select().from(creditRoles).orderBy(creditRoles.code);
    expect(after).toEqual(before);
  });

  it('riallinea nome e flag di una voce modificata', async () => {
    await t.db
      .update(creditRoles)
      .set({ name: 'Nome sbagliato', appliesToRelease: true })
      .where(eq(creditRoles.code, 'COMPOSER'));
    await seedDatabase(t.db);
    const [composer] = await t.db
      .select()
      .from(creditRoles)
      .where(eq(creditRoles.code, 'COMPOSER'));
    expect(composer).toMatchObject({
      name: 'Compositore',
      appliesToWork: true,
      appliesToPerformance: false,
      appliesToRelease: false,
    });
  });

  it('non tocca le voci aggiunte dall’utente', async () => {
    await t.db
      .insert(creditRoles)
      .values({ code: 'CONTINUO', name: 'Basso continuo', appliesToPerformance: true });
    await seedDatabase(t.db);
    expect(await t.db.$count(creditRoles, eq(creditRoles.code, 'CONTINUO'))).toBe(1);
  });
});
