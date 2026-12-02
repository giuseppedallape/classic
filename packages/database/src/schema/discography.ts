import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgSchema,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  id,
  inList,
  partialDate,
  partialDateChecks,
  partialDateRangeCheck,
  provenance,
  provenanceChecks,
  timestamps,
  trigramIndex,
} from './_helpers.ts';
import { dramaticRoles, instruments, workParts, works } from './catalog.ts';
import { metadataSources } from './metadata.ts';
import { agents, creditRoles } from './people.ts';

export const discography = pgSchema('discography');

export const PERFORMANCE_TYPES = ['STUDIO', 'LIVE', 'BROADCAST', 'REHEARSAL', 'UNKNOWN'] as const;
export const RELEASE_STATUSES = ['OFFICIAL', 'PROMOTION', 'BOOTLEG', 'PSEUDO'] as const;
export const MEDIUM_FORMATS = [
  'CD',
  'SACD',
  'LP',
  'CASSETTE',
  'DIGITAL',
  'BLU_RAY_AUDIO',
  'OTHER',
] as const;

const positive = (name: string, col: AnyPgColumn) => check(name, sql`${col} >= 1`);
const nonNegativeOrNull = (name: string, col: AnyPgColumn) =>
  check(name, sql`${col} is null or ${col} >= 0`);

// ---------- esecuzioni (D-05) ----------

/** Interpretazione completa di una work: porta crediti e cast. */
export const performances = discography.table(
  'performances',
  {
    id: id(),
    workId: uuid('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'restrict' }),
    performanceType: text('performance_type', { enum: PERFORMANCE_TYPES })
      .notNull()
      .default('UNKNOWN'),
    ...partialDate('dateBegin'),
    ...partialDate('dateEnd'),
    venue: text('venue'),
    notes: text('notes'),
    ...provenance(() => metadataSources.id),
    ...timestamps(),
  },
  (t) => [
    check('performances_performance_type_valid', inList(t.performanceType, PERFORMANCE_TYPES)),
    ...partialDateChecks('performances', t, 'dateBegin'),
    ...partialDateChecks('performances', t, 'dateEnd'),
    partialDateRangeCheck('performances', t, 'dateBegin', 'dateEnd'),
    ...provenanceChecks('performances', t),
    // Bersaglio della FK composta di performance_cast
    unique('performances_id_work_id_key').on(t.id, t.workId),
    index('performances_work_id_idx').on(t.workId),
  ],
);

export const performanceCredits = discography.table(
  'performance_credits',
  {
    id: id(),
    performanceId: uuid('performance_id')
      .notNull()
      .references(() => performances.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'restrict' }),
    creditRoleId: uuid('credit_role_id')
      .notNull()
      .references(() => creditRoles.id, { onDelete: 'restrict' }),
    instrumentId: uuid('instrument_id').references(() => instruments.id, { onDelete: 'restrict' }),
    creditedAs: text('credited_as'),
    position: integer('position').notNull().default(1),
  },
  (t) => [
    unique('performance_credits_unique_key')
      .on(t.performanceId, t.agentId, t.creditRoleId, t.instrumentId)
      .nullsNotDistinct(),
    index('performance_credits_agent_id_idx').on(t.agentId),
  ],
);

/**
 * Chi canta quale personaggio. Le due FK composte su work_id garantiscono che il personaggio
 * appartenga alla work eseguita (D-11).
 */
export const performanceCast = discography.table(
  'performance_cast',
  {
    id: id(),
    performanceId: uuid('performance_id').notNull(),
    workId: uuid('work_id').notNull(),
    dramaticRoleId: uuid('dramatic_role_id').notNull(),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'restrict' }),
    creditedAs: text('credited_as'),
    position: integer('position').notNull().default(1),
  },
  (t) => [
    foreignKey({
      name: 'performance_cast_performance_fk',
      columns: [t.performanceId, t.workId],
      foreignColumns: [performances.id, performances.workId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'performance_cast_role_same_work_fk',
      columns: [t.dramaticRoleId, t.workId],
      foreignColumns: [dramaticRoles.id, dramaticRoles.workId],
    }).onDelete('restrict'),
    unique('performance_cast_unique_key').on(t.performanceId, t.dramaticRoleId, t.agentId),
    index('performance_cast_agent_id_idx').on(t.agentId),
  ],
);

// ---------- registrazioni (livello traccia) ----------

export const recordings = discography.table(
  'recordings',
  {
    id: id(),
    performanceId: uuid('performance_id').references(() => performances.id, {
      onDelete: 'restrict',
    }),
    title: text('title').notNull(),
    durationMs: integer('duration_ms'),
    notes: text('notes'),
    ...provenance(() => metadataSources.id),
    ...timestamps(),
  },
  (t) => [
    check('recordings_title_not_blank', sql`btrim(${t.title}) <> ''`),
    nonNegativeOrNull('recordings_duration_non_negative', t.durationMs),
    ...provenanceChecks('recordings', t),
    index('recordings_performance_id_idx').on(t.performanceId),
    trigramIndex('recordings_title_trgm_idx', t.title),
  ],
);

/** Cosa contiene una recording: works e/o parti, N:M (D-07). */
export const recordingWorks = discography.table(
  'recording_works',
  {
    id: id(),
    recordingId: uuid('recording_id')
      .notNull()
      .references(() => recordings.id, { onDelete: 'cascade' }),
    workId: uuid('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'restrict' }),
    workPartId: uuid('work_part_id'),
    position: integer('position').notNull().default(1),
    isPartial: boolean('is_partial').notNull().default(false),
  },
  (t) => [
    foreignKey({
      name: 'recording_works_part_same_work_fk',
      columns: [t.workPartId, t.workId],
      foreignColumns: [workParts.id, workParts.workId],
    }).onDelete('restrict'),
    unique('recording_works_unique_key')
      .on(t.recordingId, t.workId, t.workPartId)
      .nullsNotDistinct(),
    index('recording_works_work_id_idx').on(t.workId),
    index('recording_works_work_part_id_idx').on(t.workPartId),
  ],
);

export const recordingCredits = discography.table(
  'recording_credits',
  {
    id: id(),
    recordingId: uuid('recording_id')
      .notNull()
      .references(() => recordings.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'restrict' }),
    creditRoleId: uuid('credit_role_id')
      .notNull()
      .references(() => creditRoles.id, { onDelete: 'restrict' }),
    instrumentId: uuid('instrument_id').references(() => instruments.id, { onDelete: 'restrict' }),
    creditedAs: text('credited_as'),
    position: integer('position').notNull().default(1),
  },
  (t) => [
    unique('recording_credits_unique_key')
      .on(t.recordingId, t.agentId, t.creditRoleId, t.instrumentId)
      .nullsNotDistinct(),
    index('recording_credits_agent_id_idx').on(t.agentId),
  ],
);

/**
 * Crediti effettivi di una recording = crediti della performance ∪ crediti propri (SPEC §4.3).
 * Creata nella migrazione custom; qui solo dichiarata per le query tipizzate.
 */
export const recordingEffectiveCredits = discography
  .view('recording_effective_credits', {
    recordingId: uuid('recording_id').notNull(),
    agentId: uuid('agent_id').notNull(),
    creditRoleId: uuid('credit_role_id').notNull(),
    instrumentId: uuid('instrument_id'),
    creditedAs: text('credited_as'),
    position: integer('position').notNull(),
    source: text('source', { enum: ['PERFORMANCE', 'RECORDING'] }).notNull(),
  })
  .existing();

// ---------- pubblicazioni ----------

export const labels = discography.table(
  'labels',
  {
    id: id(),
    name: text('name').notNull(),
    sortName: text('sort_name').notNull(),
    ...provenance(() => metadataSources.id),
    ...timestamps(),
  },
  (t) => [
    check('labels_name_not_blank', sql`btrim(${t.name}) <> ''`),
    ...provenanceChecks('labels', t),
    trigramIndex('labels_name_trgm_idx', t.name),
  ],
);

export const releaseGroups = discography.table(
  'release_groups',
  {
    id: id(),
    title: text('title').notNull(),
    displayArtist: text('display_artist'),
    ...provenance(() => metadataSources.id),
    ...timestamps(),
  },
  (t) => [
    check('release_groups_title_not_blank', sql`btrim(${t.title}) <> ''`),
    ...provenanceChecks('release_groups', t),
  ],
);

export const releases = discography.table(
  'releases',
  {
    id: id(),
    releaseGroupId: uuid('release_group_id').references(() => releaseGroups.id, {
      onDelete: 'restrict',
    }),
    title: text('title').notNull(),
    /** Artista come stampato sulla copertina. */
    displayArtist: text('display_artist'),
    ...partialDate('release'),
    /** ISO 3166-1 alpha-2, oppure XW (mondo) / XE (Europa) come in MusicBrainz. */
    country: text('country'),
    barcode: text('barcode'),
    packaging: text('packaging'),
    status: text('status', { enum: RELEASE_STATUSES }).notNull().default('OFFICIAL'),
    notes: text('notes'),
    ...provenance(() => metadataSources.id),
    ...timestamps(),
  },
  (t) => [
    check('releases_title_not_blank', sql`btrim(${t.title}) <> ''`),
    check('releases_country_format', sql`${t.country} is null or ${t.country} ~ '^[A-Z]{2}$'`),
    check('releases_status_valid', inList(t.status, RELEASE_STATUSES)),
    ...partialDateChecks('releases', t, 'release'),
    ...provenanceChecks('releases', t),
    index('releases_release_group_id_idx').on(t.releaseGroupId),
    index('releases_barcode_idx').on(t.barcode),
    trigramIndex('releases_title_trgm_idx', t.title),
  ],
);

/** Etichette e numeri di catalogo, N:M (D-09). */
export const releaseLabels = discography.table(
  'release_labels',
  {
    id: id(),
    releaseId: uuid('release_id')
      .notNull()
      .references(() => releases.id, { onDelete: 'cascade' }),
    labelId: uuid('label_id').references(() => labels.id, { onDelete: 'restrict' }),
    catalogNumber: text('catalog_number'),
    position: integer('position').notNull().default(1),
  },
  (t) => [
    check(
      'release_labels_label_or_catalog_number',
      sql`${t.labelId} is not null or ${t.catalogNumber} is not null`,
    ),
    unique('release_labels_unique_key')
      .on(t.releaseId, t.labelId, t.catalogNumber)
      .nullsNotDistinct(),
    index('release_labels_label_id_idx').on(t.labelId),
    index('release_labels_catalog_number_idx').on(t.catalogNumber),
  ],
);

export const releaseCredits = discography.table(
  'release_credits',
  {
    id: id(),
    releaseId: uuid('release_id')
      .notNull()
      .references(() => releases.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'restrict' }),
    creditRoleId: uuid('credit_role_id')
      .notNull()
      .references(() => creditRoles.id, { onDelete: 'restrict' }),
    creditedAs: text('credited_as'),
    position: integer('position').notNull().default(1),
  },
  (t) => [
    unique('release_credits_unique_key').on(t.releaseId, t.agentId, t.creditRoleId),
    index('release_credits_agent_id_idx').on(t.agentId),
  ],
);

export const releaseMedia = discography.table(
  'release_media',
  {
    id: id(),
    releaseId: uuid('release_id')
      .notNull()
      .references(() => releases.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    format: text('format', { enum: MEDIUM_FORMATS }).notNull(),
    title: text('title'),
  },
  (t) => [
    check('release_media_format_valid', inList(t.format, MEDIUM_FORMATS)),
    positive('release_media_position_positive', t.position),
    unique('release_media_release_position_key').on(t.releaseId, t.position),
  ],
);

/** Traccia su un supporto; numero e titolo come stampati (D-09). */
export const releaseTracks = discography.table(
  'release_tracks',
  {
    id: id(),
    releaseMediumId: uuid('release_medium_id')
      .notNull()
      .references(() => releaseMedia.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    number: text('number'),
    title: text('title'),
    durationMs: integer('duration_ms'),
    recordingId: uuid('recording_id').references(() => recordings.id, { onDelete: 'restrict' }),
  },
  (t) => [
    positive('release_tracks_position_positive', t.position),
    nonNegativeOrNull('release_tracks_duration_non_negative', t.durationMs),
    unique('release_tracks_medium_position_key').on(t.releaseMediumId, t.position),
    index('release_tracks_recording_id_idx').on(t.recordingId),
  ],
);

/** Mapping diretto traccia → work/parte, solo per tracce senza recording (D-07). */
export const releaseTrackWorks = discography.table(
  'release_track_works',
  {
    id: id(),
    releaseTrackId: uuid('release_track_id')
      .notNull()
      .references(() => releaseTracks.id, { onDelete: 'cascade' }),
    workId: uuid('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'restrict' }),
    workPartId: uuid('work_part_id'),
    position: integer('position').notNull().default(1),
  },
  (t) => [
    foreignKey({
      name: 'release_track_works_part_same_work_fk',
      columns: [t.workPartId, t.workId],
      foreignColumns: [workParts.id, workParts.workId],
    }).onDelete('restrict'),
    unique('release_track_works_unique_key')
      .on(t.releaseTrackId, t.workId, t.workPartId)
      .nullsNotDistinct(),
    index('release_track_works_work_id_idx').on(t.workId),
  ],
);
