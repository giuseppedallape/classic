import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { creditRoles, genres, instruments, musicalKeys } from '../schema/index.ts';
import { createTestDatabase, type TestDatabase } from '../testing.ts';
import { SEED_SIZES, seedDatabase } from './index.ts';

describe('seed', () => {
  let t: TestDatabase;
  beforeAll(async () => {
    // il template ha già ricevuto un seed: questo database parte popolato
    t = await createTestDatabase();
  });
  afterAll(() => t.drop());

  it('popola tutte le voci attese', async () => {
    // il template ha già ricevuto il seed una volta: rieseguirlo non deve cambiare i conteggi
    expect(await seedDatabase(t.db)).toEqual(SEED_SIZES);
    expect(SEED_SIZES.musical_keys).toBe(30);
  });

  it('è idempotente: rieseguito due volte non duplica nulla e non cambia gli id', async () => {
    const before = await t.db.select().from(creditRoles).orderBy(creditRoles.code);
    const keysBefore = await t.db.select().from(musicalKeys).orderBy(musicalKeys.code);
    expect(await seedDatabase(t.db)).toEqual(SEED_SIZES);
    expect(await seedDatabase(t.db)).toEqual(SEED_SIZES);
    expect(await t.db.select().from(creditRoles).orderBy(creditRoles.code)).toEqual(before);
    expect(await t.db.select().from(musicalKeys).orderBy(musicalKeys.code)).toEqual(keysBefore);
  });

  it('collega le gerarchie per codice', async () => {
    const all = await t.db.select().from(instruments);
    const byId = new Map(all.map((i) => [i.id, i]));
    const piano = all.find((i) => i.code === 'PIANO');
    expect(byId.get(piano?.parentId ?? '')?.code).toBe('KEYBOARDS');
    const opera = (await t.db.select().from(genres)).find((g) => g.code === 'OPERA');
    expect(opera?.parentId).not.toBeNull();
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
