import { sql } from 'drizzle-orm';
import { type AnyPgColumn, check, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { id } from './_helpers.ts';
import { works } from './catalog.ts';
import { labels, recordings, releaseGroups, releases } from './discography.ts';
import { metadata, metadataSources } from './metadata.ts';
import { agents } from './people.ts';

/**
 * Identificativi esterni tipizzati per entità (SPEC §4.7). Un ID esterno identifica una sola
 * entità interna; v1: un solo ID per fonte per entità. Gli ID esterni non sono mai PK.
 */
function identifierTable(table: string, entityColumn: string, target: () => AnyPgColumn) {
  return metadata.table(
    table,
    {
      id: id(),
      entityId: uuid(entityColumn).notNull().references(target, { onDelete: 'cascade' }),
      sourceId: uuid('source_id')
        .notNull()
        .references(() => metadataSources.id, { onDelete: 'restrict' }),
      externalId: text('external_id').notNull(),
      url: text('url'),
      retrievedAt: timestamp('retrieved_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [
      check(`${table}_external_id_not_blank`, sql`btrim(${t.externalId}) <> ''`),
      unique(`${table}_source_external_key`).on(t.sourceId, t.externalId),
      unique(`${table}_entity_source_key`).on(t.entityId, t.sourceId),
    ],
  );
}

export const workIdentifiers = identifierTable('work_identifiers', 'work_id', () => works.id);
export const agentIdentifiers = identifierTable('agent_identifiers', 'agent_id', () => agents.id);
export const recordingIdentifiers = identifierTable(
  'recording_identifiers',
  'recording_id',
  () => recordings.id,
);
export const releaseIdentifiers = identifierTable(
  'release_identifiers',
  'release_id',
  () => releases.id,
);
export const releaseGroupIdentifiers = identifierTable(
  'release_group_identifiers',
  'release_group_id',
  () => releaseGroups.id,
);
export const labelIdentifiers = identifierTable('label_identifiers', 'label_id', () => labels.id);
