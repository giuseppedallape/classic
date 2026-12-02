import { pgSchema, text } from 'drizzle-orm/pg-core';
import { vocabulary, vocabularyChecks } from './_helpers.ts';

export const metadata = pgSchema('metadata');

/** Registro delle fonti: MUSICBRAINZ, WIKIDATA, OPEN_OPUS, MANUAL, INTERNAL (SPEC §4.7). */
export const metadataSources = metadata.table(
  'metadata_sources',
  {
    ...vocabulary(),
    baseUrl: text('base_url'),
  },
  (t) => [...vocabularyChecks('metadata_sources', t)],
);
