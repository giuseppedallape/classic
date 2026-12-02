import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, pgSchema, text, unique, uuid } from 'drizzle-orm/pg-core';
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

export const people = pgSchema('people');

export const AGENT_KINDS = ['PERSON', 'ENSEMBLE', 'ORGANIZATION'] as const;
export const ENSEMBLE_KINDS = ['ORCHESTRA', 'CHOIR', 'CHAMBER', 'BAND', 'OTHER'] as const;
export const ALIAS_TYPES = ['LEGAL', 'TRANSLITERATION', 'SPELLING', 'SEARCH'] as const;

/** Identità comune di chi riceve crediti (SPEC §4.2). */
export const agents = people.table(
  'agents',
  {
    id: id(),
    agentKind: text('agent_kind', { enum: AGENT_KINDS }).notNull(),
    name: text('name').notNull(),
    sortName: text('sort_name').notNull(),
    disambiguation: text('disambiguation'),
    ...provenance(() => metadataSources.id),
    ...timestamps(),
  },
  (t) => [
    check('agents_agent_kind_valid', inList(t.agentKind, AGENT_KINDS)),
    check('agents_name_not_blank', sql`btrim(${t.name}) <> ''`),
    ...provenanceChecks('agents', t),
    // Bersaglio delle FK composte dei sottotipi (D-17)
    unique('agents_id_agent_kind_key').on(t.id, t.agentKind),
    trigramIndex('agents_name_trgm_idx', t.name),
  ],
);

/** Estensione per persona fisica. agent_kind è fissato a PERSON: la FK composta garantisce il tipo. */
export const persons = people.table(
  'persons',
  {
    agentId: uuid('agent_id').primaryKey(),
    agentKind: text('agent_kind', { enum: ['PERSON'] })
      .notNull()
      .default('PERSON'),
    ...partialDate('birth'),
    ...partialDate('death'),
    biography: text('biography'),
  },
  (t) => [
    check('persons_agent_kind_person', sql`${t.agentKind} = 'PERSON'`),
    foreignKey({
      name: 'persons_agent_fk',
      columns: [t.agentId, t.agentKind],
      foreignColumns: [agents.id, agents.agentKind],
    }).onDelete('cascade'),
    ...partialDateChecks('persons', t, 'birth'),
    ...partialDateChecks('persons', t, 'death'),
    partialDateRangeCheck('persons', t, 'birth', 'death'),
  ],
);

/** Estensione per orchestre, cori, ensemble. */
export const ensembles = people.table(
  'ensembles',
  {
    agentId: uuid('agent_id').primaryKey(),
    agentKind: text('agent_kind', { enum: ['ENSEMBLE'] })
      .notNull()
      .default('ENSEMBLE'),
    ensembleKind: text('ensemble_kind', { enum: ENSEMBLE_KINDS }).notNull(),
    ...partialDate('founded'),
    ...partialDate('disbanded'),
    biography: text('biography'),
  },
  (t) => [
    check('ensembles_agent_kind_ensemble', sql`${t.agentKind} = 'ENSEMBLE'`),
    check('ensembles_ensemble_kind_valid', inList(t.ensembleKind, ENSEMBLE_KINDS)),
    foreignKey({
      name: 'ensembles_agent_fk',
      columns: [t.agentId, t.agentKind],
      foreignColumns: [agents.id, agents.agentKind],
    }).onDelete('cascade'),
    ...partialDateChecks('ensembles', t, 'founded'),
    ...partialDateChecks('ensembles', t, 'disbanded'),
    partialDateRangeCheck('ensembles', t, 'founded', 'disbanded'),
  ],
);

/** Varianti di nome (Čajkovskij / Tchaikovsky). */
export const agentAliases = people.table(
  'agent_aliases',
  {
    id: id(),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    alias: text('alias').notNull(),
    sortName: text('sort_name'),
    locale: text('locale'),
    aliasType: text('alias_type', { enum: ALIAS_TYPES }).notNull(),
  },
  (t) => [
    check('agent_aliases_alias_type_valid', inList(t.aliasType, ALIAS_TYPES)),
    check('agent_aliases_alias_not_blank', sql`btrim(${t.alias}) <> ''`),
    unique('agent_aliases_agent_alias_locale_key')
      .on(t.agentId, t.alias, t.locale)
      .nullsNotDistinct(),
    trigramIndex('agent_aliases_alias_trgm_idx', t.alias),
  ],
);

/**
 * Ruoli dei crediti. Dove può comparire ogni ruolo è dato da tre flag (D-19): un produttore vale
 * per esecuzioni e pubblicazioni ma non per le composizioni, cosa che un singolo `context` non
 * sapeva esprimere.
 */
export const creditRoles = people.table(
  'credit_roles',
  {
    ...vocabulary(),
    appliesToWork: boolean('applies_to_work').notNull().default(false),
    appliesToPerformance: boolean('applies_to_performance').notNull().default(false),
    appliesToRelease: boolean('applies_to_release').notNull().default(false),
  },
  (t) => [
    ...vocabularyChecks('credit_roles', t),
    check(
      'credit_roles_applies_somewhere',
      sql`${t.appliesToWork} or ${t.appliesToPerformance} or ${t.appliesToRelease}`,
    ),
  ],
);
