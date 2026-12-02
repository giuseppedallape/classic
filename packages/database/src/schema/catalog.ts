import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  smallint,
  text,
  unique,
  uniqueIndex,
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
  vocabulary,
  vocabularyChecks,
} from './_helpers.ts';
import { metadataSources } from './metadata.ts';
import { agents, creditRoles } from './people.ts';

export const catalog = pgSchema('catalog');

// ---------- vocabolari ----------

export const workTypes = catalog.table('work_types', vocabulary(), (t) => [
  ...vocabularyChecks('work_types', t),
]);

export const workPartTypes = catalog.table('work_part_types', vocabulary(), (t) => [
  ...vocabularyChecks('work_part_types', t),
]);

export const musicalKeys = catalog.table('musical_keys', vocabulary(), (t) => [
  ...vocabularyChecks('musical_keys', t),
]);

export const musicalPeriods = catalog.table(
  'musical_periods',
  {
    ...vocabulary(),
    beginYear: smallint('begin_year'),
    endYear: smallint('end_year'),
  },
  (t) => [
    ...vocabularyChecks('musical_periods', t),
    check(
      'musical_periods_years_valid',
      sql`${t.beginYear} is null or ${t.endYear} is null or ${t.beginYear} <= ${t.endYear}`,
    ),
  ],
);

export const voiceTypes = catalog.table('voice_types', vocabulary(), (t) => [
  ...vocabularyChecks('voice_types', t),
]);

/** Gerarchia dei generi (trigger anti-ciclo nella migrazione custom). */
export const genres = catalog.table(
  'genres',
  {
    ...vocabulary(),
    parentId: uuid('parent_id').references((): AnyPgColumn => genres.id, { onDelete: 'restrict' }),
  },
  (t) => [...vocabularyChecks('genres', t)],
);

/** Gerarchia degli strumenti: famiglia → strumento (trigger anti-ciclo nella migrazione custom). */
export const instruments = catalog.table(
  'instruments',
  {
    ...vocabulary(),
    parentId: uuid('parent_id').references((): AnyPgColumn => instruments.id, {
      onDelete: 'restrict',
    }),
  },
  (t) => [...vocabularyChecks('instruments', t)],
);

// ---------- works ----------

/** Composizione canonica (SPEC §4.1). Gli autori stanno in work_credits. */
export const works = catalog.table(
  'works',
  {
    id: id(),
    title: text('title').notNull(),
    workTypeId: uuid('work_type_id').references(() => workTypes.id, { onDelete: 'restrict' }),
    musicalPeriodId: uuid('musical_period_id').references(() => musicalPeriods.id, {
      onDelete: 'restrict',
    }),
    keyId: uuid('key_id').references(() => musicalKeys.id, { onDelete: 'restrict' }),
    ...partialDate('composedBegin'),
    ...partialDate('composedEnd'),
    description: text('description'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    ...provenance(() => metadataSources.id),
    ...timestamps(),
  },
  (t) => [
    check('works_title_not_blank', sql`btrim(${t.title}) <> ''`),
    ...partialDateChecks('works', t, 'composedBegin'),
    ...partialDateChecks('works', t, 'composedEnd'),
    partialDateRangeCheck('works', t, 'composedBegin', 'composedEnd'),
    ...provenanceChecks('works', t),
    trigramIndex('works_title_trgm_idx', t.title),
  ],
);

export const TITLE_TYPES = ['ORIGINAL', 'TRANSLATION', 'POPULAR', 'SEARCH'] as const;

/** Titoli alternativi e localizzati (D-13). Al più un titolo principale per lingua. */
export const workTitles = catalog.table(
  'work_titles',
  {
    id: id(),
    workId: uuid('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    locale: text('locale'),
    titleType: text('title_type', { enum: TITLE_TYPES }).notNull(),
    isPrimary: boolean('is_primary').notNull().default(false),
  },
  (t) => [
    check('work_titles_title_type_valid', inList(t.titleType, TITLE_TYPES)),
    check('work_titles_title_not_blank', sql`btrim(${t.title}) <> ''`),
    unique('work_titles_work_title_locale_key').on(t.workId, t.title, t.locale).nullsNotDistinct(),
    uniqueIndex('work_titles_one_primary_per_locale')
      .on(t.workId, sql`coalesce(${t.locale}, '')`)
      .where(sql`${t.isPrimary}`),
    trigramIndex('work_titles_title_trgm_idx', t.title),
  ],
);

/**
 * Albero delle parti (SPEC §4.1.1). La FK composta tiene il padre nella stessa work; il trigger
 * anti-ciclo e l'unicità DEFERRABLE della posizione tra fratelli sono nella migrazione custom
 * (Drizzle non sa esprimere un vincolo DEFERRABLE).
 */
export const workParts = catalog.table(
  'work_parts',
  {
    id: id(),
    workId: uuid('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id'),
    partTypeId: uuid('part_type_id')
      .notNull()
      .references(() => workPartTypes.id, { onDelete: 'restrict' }),
    title: text('title'),
    number: text('number'),
    position: integer('position').notNull(),
    keyId: uuid('key_id').references(() => musicalKeys.id, { onDelete: 'restrict' }),
    typicalDurationMs: integer('typical_duration_ms'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    ...provenance(() => metadataSources.id),
    ...timestamps(),
  },
  (t) => [
    unique('work_parts_id_work_id_key').on(t.id, t.workId),
    foreignKey({
      name: 'work_parts_parent_same_work_fk',
      columns: [t.parentId, t.workId],
      foreignColumns: [t.id, t.workId],
    }).onDelete('cascade'),
    check('work_parts_title_or_number', sql`${t.title} is not null or ${t.number} is not null`),
    check('work_parts_position_positive', sql`${t.position} >= 1`),
    check(
      'work_parts_duration_non_negative',
      sql`${t.typicalDurationMs} is null or ${t.typicalDurationMs} >= 0`,
    ),
    ...provenanceChecks('work_parts', t),
    index('work_parts_parent_id_idx').on(t.parentId),
    trigramIndex('work_parts_title_trgm_idx', t.title),
  ],
);

/** Compositore, librettista, arrangiatore, … */
export const workCredits = catalog.table(
  'work_credits',
  {
    id: id(),
    workId: uuid('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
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
    unique('work_credits_work_agent_role_key').on(t.workId, t.agentId, t.creditRoleId),
    index('work_credits_agent_id_idx').on(t.agentId),
  ],
);

// ---------- cataloghi (D-02, D-03, D-20) ----------

/**
 * Cataloghi musicologici. Quelli legati a un compositore (BWV, KV, …) hanno
 * `is_composer_specific`; `composer_name` serve a collegare `agent_id` quando il compositore
 * entra nel catalogo (D-20). Op. è generico.
 */
export const catalogues = catalog.table(
  'catalogues',
  {
    ...vocabulary(),
    isComposerSpecific: boolean('is_composer_specific').notNull(),
    composerName: text('composer_name'),
    agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'set null' }),
  },
  (t) => [
    ...vocabularyChecks('catalogues', t),
    check(
      'catalogues_composer_consistent',
      sql`${t.isComposerSpecific} or (${t.composerName} is null and ${t.agentId} is null)`,
    ),
  ],
);

export const workCatalogueNumbers = catalog.table(
  'work_catalogue_numbers',
  {
    id: id(),
    workId: uuid('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
    catalogueId: uuid('catalogue_id')
      .notNull()
      .references(() => catalogues.id, { onDelete: 'restrict' }),
    /** Come si scrive: "1007", "27 No. 2", "XVI:52". */
    number: text('number').notNull(),
    /** Chiave di ordinamento normalizzata, calcolata dal service. */
    numberSort: text('number_sort').notNull(),
    /** Edizione o variante del catalogo, es. "K6". */
    qualifier: text('qualifier'),
    isPrimary: boolean('is_primary').notNull().default(false),
  },
  (t) => [
    check('work_catalogue_numbers_number_not_blank', sql`btrim(${t.number}) <> ''`),
    unique('work_catalogue_numbers_work_number_key')
      .on(t.workId, t.catalogueId, t.number, t.qualifier)
      .nullsNotDistinct(),
    uniqueIndex('work_catalogue_numbers_one_primary_per_work')
      .on(t.workId)
      .where(sql`${t.isPrimary}`),
    // Non unique (D-03): "Op. 27" esiste per molti compositori.
    index('work_catalogue_numbers_lookup_idx').on(t.catalogueId, t.numberSort),
  ],
);

// ---------- classificazione e organico ----------

export const workGenres = catalog.table(
  'work_genres',
  {
    workId: uuid('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
    genreId: uuid('genre_id')
      .notNull()
      .references(() => genres.id, { onDelete: 'restrict' }),
  },
  (t) => [primaryKey({ name: 'work_genres_pkey', columns: [t.workId, t.genreId] })],
);

export const workInstruments = catalog.table(
  'work_instruments',
  {
    workId: uuid('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
    instrumentId: uuid('instrument_id')
      .notNull()
      .references(() => instruments.id, { onDelete: 'restrict' }),
    count: smallint('count'),
    isSolo: boolean('is_solo').notNull().default(false),
  },
  (t) => [
    primaryKey({ name: 'work_instruments_pkey', columns: [t.workId, t.instrumentId, t.isSolo] }),
    check('work_instruments_count_positive', sql`${t.count} is null or ${t.count} >= 1`),
  ],
);

// ---------- personaggi (D-11) ----------

export const dramaticRoles = catalog.table(
  'dramatic_roles',
  {
    id: id(),
    workId: uuid('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    voiceTypeId: uuid('voice_type_id').references(() => voiceTypes.id, { onDelete: 'restrict' }),
    description: text('description'),
    position: integer('position').notNull().default(1),
  },
  (t) => [
    check('dramatic_roles_name_not_blank', sql`btrim(${t.name}) <> ''`),
    // Bersaglio della FK composta di discography.performance_cast
    unique('dramatic_roles_id_work_id_key').on(t.id, t.workId),
    unique('dramatic_roles_work_name_key').on(t.workId, t.name),
  ],
);
