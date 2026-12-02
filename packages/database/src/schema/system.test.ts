import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, expectPgError, PG, type TestDatabase } from '../testing.ts';
import { works } from './catalog.ts';
import { agentIdentifiers, workIdentifiers } from './identifiers.ts';
import { metadataSources } from './metadata.ts';
import { agents } from './people.ts';
import { importItems, jobs } from './system.ts';

let t: TestDatabase;
const source: Record<string, string> = {};

beforeAll(async () => {
  t = await createTestDatabase();
  for (const s of await t.db.select().from(metadataSources)) source[s.code] = s.id;
});
afterAll(() => t.drop());

const one = <T>(rows: T[]): T => {
  const [r] = rows;
  if (!r) throw new Error('nessuna riga');
  return r;
};

const newJob = async (values: Partial<typeof jobs.$inferInsert> = {}) =>
  one(
    await t.db
      .insert(jobs)
      .values({ jobType: 'RELEASE_IMPORT', ...values })
      .returning(),
  );

describe('identificativi esterni (SPEC §4.7)', () => {
  it('un ID esterno identifica una sola entità; un ID per fonte per entità', async () => {
    const w1 = one(await t.db.insert(works).values({ title: 'Sinfonia n. 5' }).returning());
    const w2 = one(await t.db.insert(works).values({ title: 'Sinfonia n. 7' }).returning());
    const mb = source.MUSICBRAINZ as string;
    await t.db.insert(workIdentifiers).values({
      entityId: w1.id,
      sourceId: mb,
      externalId: 'fa4e0000-0000-4000-8000-000000000005',
    });
    await t.db
      .insert(workIdentifiers)
      .values({ entityId: w1.id, sourceId: source.WIKIDATA as string, externalId: 'Q192782' });
    await expectPgError(
      () =>
        t.db.insert(workIdentifiers).values({
          entityId: w2.id,
          sourceId: mb,
          externalId: 'fa4e0000-0000-4000-8000-000000000005',
        }),
      PG.UNIQUE_VIOLATION,
      'work_identifiers_source_external_key',
    );
    await expectPgError(
      () =>
        t.db.insert(workIdentifiers).values({
          entityId: w1.id,
          sourceId: mb,
          externalId: 'fa4e0000-0000-4000-8000-000000000007',
        }),
      PG.UNIQUE_VIOLATION,
      'work_identifiers_entity_source_key',
    );
  });

  it('lo stesso ID esterno può esistere per tipi di entità diversi', async () => {
    const w = one(await t.db.insert(works).values({ title: 'x' }).returning());
    const a = one(
      await t.db
        .insert(agents)
        .values({ agentKind: 'PERSON', name: 'y', sortName: 'y' })
        .returning(),
    );
    await t.db
      .insert(workIdentifiers)
      .values({ entityId: w.id, sourceId: source.INTERNAL as string, externalId: 'stesso' });
    await t.db
      .insert(agentIdentifiers)
      .values({ entityId: a.id, sourceId: source.INTERNAL as string, externalId: 'stesso' });
  });

  it('eliminare l’entità elimina i suoi identificativi', async () => {
    const a = one(
      await t.db
        .insert(agents)
        .values({ agentKind: 'PERSON', name: 'z', sortName: 'z' })
        .returning(),
    );
    await t.db
      .insert(agentIdentifiers)
      .values({ entityId: a.id, sourceId: source.WIKIDATA as string, externalId: 'Q255' });
    await t.db.delete(agents).where(eq(agents.id, a.id));
    expect(await t.db.$count(agentIdentifiers, eq(agentIdentifiers.entityId, a.id))).toBe(0);
  });
});

describe('jobs', () => {
  it('un job RUNNING deve essere bloccato da un worker', async () => {
    await expectPgError(
      () => newJob({ status: 'RUNNING' }),
      PG.CHECK_VIOLATION,
      'jobs_running_is_locked',
    );
    await newJob({ status: 'RUNNING', lockedAt: new Date() });
  });

  it('i tentativi non superano il massimo', async () => {
    await expectPgError(
      () => newJob({ attempts: 4, maxAttempts: 3 }),
      PG.CHECK_VIOLATION,
      'jobs_attempts_valid',
    );
  });

  it('SKIP LOCKED: due worker in parallelo non prendono mai lo stesso job', async () => {
    const queue = await t.db
      .insert(jobs)
      .values(
        Array.from({ length: 10 }, () => ({
          jobType: 'FILE_SCAN' as const,
          params: { test: 'skip-locked' },
        })),
      )
      .returning();
    const ids = new Set(queue.map((j) => j.id));

    const claim = () =>
      t.db.transaction(async (tx) => {
        const rows = await tx.execute<{ id: string }>(sql`
          select id from system.jobs
          where status = 'PENDING' and run_after <= now() and params->>'test' = 'skip-locked'
          order by run_after
          limit 3
          for update skip locked`);
        // tiene il lock per un attimo, così i worker si sovrappongono davvero
        await tx.execute(sql`select pg_sleep(0.05)`);
        for (const r of rows) {
          await tx
            .update(jobs)
            .set({ status: 'RUNNING', lockedAt: new Date(), attempts: sql`${jobs.attempts} + 1` })
            .where(eq(jobs.id, r.id));
        }
        return rows.map((r) => r.id);
      });

    const [a, b] = await Promise.all([claim(), claim()]);
    const claimed = [...(a ?? []), ...(b ?? [])];
    expect(new Set(claimed).size).toBe(claimed.length);
    expect(claimed.length).toBe(6);
    for (const id of claimed) expect(ids.has(id)).toBe(true);
  });
});

describe('import_items', () => {
  it('forma un albero dentro lo stesso job', async () => {
    const job = await newJob();
    const release = one(
      await t.db
        .insert(importItems)
        .values({ jobId: job.id, entityType: 'RELEASE', proposedPayload: { title: 'x' } })
        .returning(),
    );
    await t.db.insert(importItems).values({
      jobId: job.id,
      parentItemId: release.id,
      entityType: 'RELEASE_MEDIUM',
      proposedPayload: { position: 1 },
    });
    const other = await newJob();
    await expectPgError(
      () =>
        t.db.insert(importItems).values({
          jobId: other.id,
          parentItemId: release.id,
          entityType: 'RELEASE_TRACK',
          proposedPayload: {},
        }),
      PG.FOREIGN_KEY_VIOLATION,
      'import_items_parent_same_job_fk',
    );
  });

  it('impedisce i cicli nell’albero', async () => {
    const job = await newJob();
    const a = one(
      await t.db
        .insert(importItems)
        .values({ jobId: job.id, entityType: 'RELEASE', proposedPayload: {} })
        .returning(),
    );
    const b = one(
      await t.db
        .insert(importItems)
        .values({
          jobId: job.id,
          parentItemId: a.id,
          entityType: 'RELEASE_MEDIUM',
          proposedPayload: {},
        })
        .returning(),
    );
    await expectPgError(
      () => t.db.update(importItems).set({ parentItemId: b.id }).where(eq(importItems.id, a.id)),
      PG.CHECK_VIOLATION,
      'import_items_no_cycle',
    );
  });

  it('una decisione ha la sua data; un item applicato ha la sua entità', async () => {
    const job = await newJob();
    const base = { jobId: job.id, entityType: 'WORK' as const, proposedPayload: {} };
    await expectPgError(
      () => t.db.insert(importItems).values({ ...base, status: 'ACCEPTED' }),
      PG.CHECK_VIOLATION,
      'import_items_decided_has_timestamp',
    );
    await expectPgError(
      () => t.db.insert(importItems).values({ ...base, status: 'APPLIED', decidedAt: new Date() }),
      PG.CHECK_VIOLATION,
      'import_items_applied_has_entity',
    );
    await t.db.insert(importItems).values({
      ...base,
      status: 'APPLIED',
      decidedAt: new Date(),
      appliedEntityId: crypto.randomUUID(),
    });
  });

  it('il punteggio è tra 0 e 1 e conserva tre decimali', async () => {
    const job = await newJob();
    const item = one(
      await t.db
        .insert(importItems)
        .values({ jobId: job.id, entityType: 'AGENT', proposedPayload: {}, matchScore: 0.875 })
        .returning(),
    );
    expect(item.matchScore).toBe(0.875);
    await expectPgError(
      () =>
        t.db
          .insert(importItems)
          .values({ jobId: job.id, entityType: 'AGENT', proposedPayload: {}, matchScore: 1.5 }),
      PG.CHECK_VIOLATION,
      'import_items_match_score_range',
    );
  });

  it('eliminare il job elimina i suoi item', async () => {
    const job = await newJob();
    await t.db
      .insert(importItems)
      .values({ jobId: job.id, entityType: 'LABEL', proposedPayload: {} });
    await t.db.delete(jobs).where(eq(jobs.id, job.id));
    expect(await t.db.$count(importItems, eq(importItems.jobId, job.id))).toBe(0);
  });
});
