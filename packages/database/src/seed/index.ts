import { sql } from 'drizzle-orm';
import type { Db } from '../client.ts';
import { creditRoles, metadataSources } from '../schema/index.ts';
import { CREDIT_ROLES, METADATA_SOURCES } from './data.ts';

/**
 * Popola i vocabolari di sistema. Idempotente: `INSERT … ON CONFLICT (code) DO UPDATE`,
 * in un'unica transazione. Restituisce il numero di voci per tabella.
 */
export async function seedDatabase(db: Db): Promise<Record<string, number>> {
  return db.transaction(async (tx) => {
    await tx
      .insert(metadataSources)
      .values(METADATA_SOURCES.map((s) => ({ ...s })))
      .onConflictDoUpdate({
        target: metadataSources.code,
        set: { name: sql`excluded.name`, baseUrl: sql`excluded.base_url` },
      });

    await tx
      .insert(creditRoles)
      .values(CREDIT_ROLES)
      .onConflictDoUpdate({
        target: creditRoles.code,
        set: {
          name: sql`excluded.name`,
          description: sql`excluded.description`,
          appliesToWork: sql`excluded.applies_to_work`,
          appliesToPerformance: sql`excluded.applies_to_performance`,
          appliesToRelease: sql`excluded.applies_to_release`,
        },
      });

    return {
      metadata_sources: await tx.$count(metadataSources),
      credit_roles: await tx.$count(creditRoles),
    };
  });
}
