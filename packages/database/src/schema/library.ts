import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  date,
  index,
  integer,
  jsonb,
  pgSchema,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, inList, timestamps } from './_helpers.ts';
import { releases, releaseTracks } from './discography.ts';

export const library = pgSchema('library');

export const OWNERSHIP_TYPES = ['PHYSICAL', 'DIGITAL_PURCHASE', 'RIP', 'OTHER'] as const;
export const IMPORT_STATUSES = [
  'DISCOVERED',
  'ANALYZED',
  'UNMATCHED',
  'PROPOSED',
  'LINKED',
  'ERROR',
] as const;

/** Ancora del possesso (SPEC §4.5): una riga per release posseduta. */
export const libraryReleases = library.table(
  'library_releases',
  {
    id: id(),
    // restrict: una release posseduta non si cancella finché non la si toglie dalla libreria
    releaseId: uuid('release_id')
      .notNull()
      .unique('library_releases_release_id_key')
      .references(() => releases.id, { onDelete: 'restrict' }),
    ownershipType: text('ownership_type', { enum: OWNERSHIP_TYPES }).notNull(),
    acquiredOn: date('acquired_on'),
    notes: text('notes'),
    ...timestamps(),
  },
  (t) => [check('library_releases_ownership_type_valid', inList(t.ownershipType, OWNERSHIP_TYPES))],
);

const SHA256 = '^[0-9a-f]{64}$';

/** Identità logica di un file audio (D-18): stessi byte = stesso media_file. */
export const mediaFiles = library.table(
  'media_files',
  {
    id: id(),
    sha256: text('sha256').notNull().unique('media_files_sha256_key'),
    audioHash: text('audio_hash'),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    originalFilename: text('original_filename'),
    container: text('container'),
    codec: text('codec'),
    durationMs: integer('duration_ms'),
    bitrate: integer('bitrate'),
    sampleRate: integer('sample_rate'),
    bitDepth: smallint('bit_depth'),
    channels: smallint('channels'),
    embeddedTags: jsonb('embedded_tags').$type<Record<string, string[]>>().notNull().default({}),
    importStatus: text('import_status', { enum: IMPORT_STATUSES }).notNull().default('DISCOVERED'),
    /** Motivo dello stato, es. perché l'analisi è finita in ERROR. */
    statusReason: text('status_reason'),
    ...timestamps(),
  },
  (t) => [
    check('media_files_sha256_format', sql`${t.sha256} ~ ${sql.raw(`'${SHA256}'`)}`),
    check(
      'media_files_audio_hash_format',
      sql`${t.audioHash} is null or ${t.audioHash} ~ ${sql.raw(`'${SHA256}'`)}`,
    ),
    check('media_files_import_status_valid', inList(t.importStatus, IMPORT_STATUSES)),
    check('media_files_size_non_negative', sql`${t.sizeBytes} >= 0`),
    check(
      'media_files_technical_values_valid',
      sql`(${t.durationMs} is null or ${t.durationMs} >= 0)
        and (${t.bitrate} is null or ${t.bitrate} >= 0)
        and (${t.sampleRate} is null or ${t.sampleRate} > 0)
        and (${t.bitDepth} is null or ${t.bitDepth} > 0)
        and (${t.channels} is null or ${t.channels} > 0)`,
    ),
    index('media_files_audio_hash_idx').on(t.audioHash),
    index('media_files_import_status_idx').on(t.importStatus),
  ],
);

/**
 * File ↔ traccia (D-07). Senza offset il file è l'intera traccia; con offset è un segmento di un
 * file continuo (cue sheet). end_ms null = fino alla fine del file.
 */
export const fileTrackLinks = library.table(
  'file_track_links',
  {
    id: id(),
    mediaFileId: uuid('media_file_id')
      .notNull()
      .references(() => mediaFiles.id, { onDelete: 'cascade' }),
    // restrict: un collegamento confermato non sparisce in silenzio se cambia il catalogo
    releaseTrackId: uuid('release_track_id')
      .notNull()
      .references(() => releaseTracks.id, { onDelete: 'restrict' }),
    startMs: integer('start_ms'),
    endMs: integer('end_ms'),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'file_track_links_offsets_valid',
      // "is not null" esplicito: con start_ms NULL il confronto varrebbe NULL e il CHECK passerebbe
      sql`(${t.startMs} is null and ${t.endMs} is null)
        or (${t.startMs} is not null and ${t.startMs} >= 0
            and (${t.endMs} is null or ${t.endMs} > ${t.startMs}))`,
    ),
    unique('file_track_links_file_track_key').on(t.mediaFileId, t.releaseTrackId),
    index('file_track_links_release_track_id_idx').on(t.releaseTrackId),
  ],
);

/** Risultati di analisi versionati per analizzatore. */
export const fileAnalysis = library.table(
  'file_analysis',
  {
    id: id(),
    mediaFileId: uuid('media_file_id')
      .notNull()
      .references(() => mediaFiles.id, { onDelete: 'cascade' }),
    analyzer: text('analyzer').notNull(),
    analyzerVersion: text('analyzer_version').notNull(),
    result: jsonb('result').$type<Record<string, unknown>>().notNull(),
    analyzedAt: timestamp('analyzed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('file_analysis_file_analyzer_version_key').on(
      t.mediaFileId,
      t.analyzer,
      t.analyzerVersion,
    ),
  ],
);

/** Le works raggiungibili da ogni release posseduta (SPEC §4.5.1). Migrazione custom. */
export const ownedWorkReleases = library
  .view('owned_work_releases', {
    workId: uuid('work_id').notNull(),
    releaseId: uuid('release_id').notNull(),
  })
  .existing();

/** Il catalogo personale (D-06): works raggiungibili dalle release possedute. */
export const ownedWorks = library
  .view('owned_works', { workId: uuid('work_id').notNull() })
  .existing();
