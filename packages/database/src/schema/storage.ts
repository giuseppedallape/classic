import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  jsonb,
  pgSchema,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, inList, timestamps } from './_helpers.ts';
import { mediaFiles } from './library.ts';

export const storage = pgSchema('storage');

export const STORAGE_TYPES = ['LOCAL_FILESYSTEM', 'S3_COMPATIBLE'] as const;
export const FILE_LOCATION_STATUSES = ['UNVERIFIED', 'OK', 'MISSING', 'CORRUPT'] as const;

/**
 * Provider/radice di storage (SPEC §4.6). `configuration` non contiene segreti: per S3 contiene
 * il nome delle variabili d'ambiente con le credenziali. La validazione vera è nel service (Zod);
 * il CHECK qui è una seconda difesa sulle chiavi più ovvie.
 */
export const storageLocations = storage.table(
  'storage_locations',
  {
    id: id(),
    name: text('name').notNull().unique('storage_locations_name_key'),
    storageType: text('storage_type', { enum: STORAGE_TYPES }).notNull(),
    configuration: jsonb('configuration').$type<Record<string, unknown>>().notNull().default({}),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    check('storage_locations_storage_type_valid', inList(t.storageType, STORAGE_TYPES)),
    check(
      'storage_locations_no_secrets',
      sql`${t.configuration}::text !~* '"[^"]*(secret|passw|access_?key|api_?key|private_?key|token|credential)[^"]*"\\s*:'`,
    ),
  ],
);

/** Copia fisica di un media_file presso un provider. */
export const fileLocations = storage.table(
  'file_locations',
  {
    id: id(),
    mediaFileId: uuid('media_file_id')
      .notNull()
      .references(() => mediaFiles.id, { onDelete: 'cascade' }),
    storageLocationId: uuid('storage_location_id')
      .notNull()
      .references(() => storageLocations.id, { onDelete: 'restrict' }),
    /** Relativa alla radice del provider: mai un path assoluto. */
    objectKey: text('object_key').notNull(),
    isPrimary: boolean('is_primary').notNull().default(false),
    status: text('status', { enum: FILE_LOCATION_STATUSES }).notNull().default('UNVERIFIED'),
    lastVerifiedAt: timestamp('last_verified_at', { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    check('file_locations_status_valid', inList(t.status, FILE_LOCATION_STATUSES)),
    check(
      'file_locations_object_key_relative',
      sql`btrim(${t.objectKey}) <> '' and left(${t.objectKey}, 1) <> '/'
        and ${t.objectKey} !~ '(^|/)\\.\\.(/|$)'`,
    ),
    unique('file_locations_location_key_key').on(t.storageLocationId, t.objectKey),
    uniqueIndex('file_locations_one_primary_per_file').on(t.mediaFileId).where(sql`${t.isPrimary}`),
    index('file_locations_media_file_id_idx').on(t.mediaFileId),
  ],
);
