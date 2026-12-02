import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgSchema,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, inList, timestamps } from './_helpers.ts';
import { metadataSources } from './metadata.ts';

export const system = pgSchema('system');

export const JOB_TYPES = ['RELEASE_IMPORT', 'FILE_SCAN', 'FILE_MATCH', 'LOCATION_VERIFY'] as const;
export const JOB_STATUSES = [
  'PENDING',
  'RUNNING',
  'AWAITING_REVIEW',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
] as const;
export const IMPORT_ENTITY_TYPES = [
  'RELEASE_GROUP',
  'RELEASE',
  'RELEASE_MEDIUM',
  'RELEASE_TRACK',
  'LABEL',
  'PERFORMANCE',
  'RECORDING',
  'WORK',
  'WORK_PART',
  'AGENT',
  'FILE_TRACK_LINK',
] as const;
export const IMPORT_ITEM_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'REJECTED',
  'SKIPPED',
  'APPLIED',
] as const;

/**
 * Coda di lavoro su PostgreSQL (D-16): il worker preleva con SELECT … FOR UPDATE SKIP LOCKED
 * le righe PENDING con run_after <= now().
 */
export const jobs = system.table(
  'jobs',
  {
    id: id(),
    jobType: text('job_type', { enum: JOB_TYPES }).notNull(),
    sourceId: uuid('source_id').references(() => metadataSources.id, { onDelete: 'restrict' }),
    status: text('status', { enum: JOB_STATUSES }).notNull().default('PENDING'),
    params: jsonb('params').$type<Record<string, unknown>>().notNull().default({}),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    runAfter: timestamp('run_after', { withTimezone: true }).notNull().defaultNow(),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    error: text('error'),
    ...timestamps(),
  },
  (t) => [
    check('jobs_job_type_valid', inList(t.jobType, JOB_TYPES)),
    check('jobs_status_valid', inList(t.status, JOB_STATUSES)),
    check(
      'jobs_attempts_valid',
      sql`${t.attempts} >= 0 and ${t.maxAttempts} >= 1 and ${t.attempts} <= ${t.maxAttempts}`,
    ),
    check('jobs_running_is_locked', sql`${t.status} <> 'RUNNING' or ${t.lockedAt} is not null`),
    index('jobs_queue_idx').on(t.status, t.runAfter),
  ],
);

/**
 * Candidati da rivedere, ad albero (release → media → tracce → recordings/works/agents).
 * `matched_entity_id` e `applied_entity_id` sono polimorfici (il tipo è `entity_type`): niente FK.
 */
export const importItems = system.table(
  'import_items',
  {
    id: id(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    parentItemId: uuid('parent_item_id'),
    entityType: text('entity_type', { enum: IMPORT_ENTITY_TYPES }).notNull(),
    rawPayload: jsonb('raw_payload').$type<unknown>(),
    proposedPayload: jsonb('proposed_payload').$type<Record<string, unknown>>().notNull(),
    matchedEntityId: uuid('matched_entity_id'),
    matchScore: numeric('match_score', { precision: 4, scale: 3, mode: 'number' }),
    /** Componenti del punteggio, per spiegare il match all'utente. */
    matchDetails: jsonb('match_details').$type<Record<string, unknown>>(),
    status: text('status', { enum: IMPORT_ITEM_STATUSES }).notNull().default('PENDING'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    appliedEntityId: uuid('applied_entity_id'),
    ...timestamps(),
  },
  (t) => [
    check('import_items_entity_type_valid', inList(t.entityType, IMPORT_ENTITY_TYPES)),
    check('import_items_status_valid', inList(t.status, IMPORT_ITEM_STATUSES)),
    check(
      'import_items_match_score_range',
      sql`${t.matchScore} is null or ${t.matchScore} between 0 and 1`,
    ),
    check(
      'import_items_decided_has_timestamp',
      sql`${t.status} = 'PENDING' or ${t.decidedAt} is not null`,
    ),
    check(
      'import_items_applied_has_entity',
      sql`${t.status} <> 'APPLIED' or ${t.appliedEntityId} is not null`,
    ),
    // il padre appartiene allo stesso job
    unique('import_items_id_job_id_key').on(t.id, t.jobId),
    foreignKey({
      name: 'import_items_parent_same_job_fk',
      columns: [t.parentItemId, t.jobId],
      foreignColumns: [t.id, t.jobId],
    }).onDelete('cascade'),
    index('import_items_job_status_idx').on(t.jobId, t.status),
    index('import_items_parent_item_id_idx').on(t.parentItemId),
  ],
);
