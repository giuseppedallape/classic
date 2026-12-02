import { type Db, schema } from '@classic/database';
import { and, asc, eq, gt, or } from 'drizzle-orm';
import { notFound, unprocessable } from '../../lib/errors.ts';
import { type Cursor, page } from '../../lib/pagination.ts';
import { dateFromColumns } from '../../lib/schemas.ts';

const { libraryReleases, releases } = schema;

export type Ownership = 'PHYSICAL' | 'DIGITAL_PURCHASE' | 'RIP' | 'OTHER';

const columns = {
  releaseId: libraryReleases.releaseId,
  ownershipType: libraryReleases.ownershipType,
  acquiredOn: libraryReleases.acquiredOn,
  notes: libraryReleases.notes,
  createdAt: libraryReleases.createdAt,
};

async function getEntry(db: Db, releaseId: string) {
  const [row] = await db
    .select({ ...columns, r: releases })
    .from(libraryReleases)
    .innerJoin(releases, eq(releases.id, libraryReleases.releaseId))
    .where(eq(libraryReleases.releaseId, releaseId));
  if (!row) throw notFound('La release nella libreria', releaseId);
  return toEntry(row);
}

const toEntry = ({
  r,
  ...e
}: { r: typeof releases.$inferSelect } & Record<keyof typeof columns, unknown>) => ({
  ...(e as {
    releaseId: string;
    ownershipType: Ownership;
    acquiredOn: string | null;
    notes: string | null;
    createdAt: Date;
  }),
  title: r.title,
  displayArtist: r.displayArtist,
  releaseDate: dateFromColumns(r, 'release'),
});

export async function listOwned(db: Db, opts: { limit: number; cursor?: Cursor | undefined }) {
  const rows = await db
    .select({ ...columns, r: releases })
    .from(libraryReleases)
    .innerJoin(releases, eq(releases.id, libraryReleases.releaseId))
    .where(
      opts.cursor
        ? or(
            gt(releases.title, opts.cursor.key),
            and(eq(releases.title, opts.cursor.key), gt(releases.id, opts.cursor.id)),
          )
        : undefined,
    )
    .orderBy(asc(releases.title), asc(releases.id))
    .limit(opts.limit + 1);
  const result = page(rows, opts.limit, (x) => ({ key: x.r.title, id: x.r.id }));
  return { items: result.items.map(toEntry), nextCursor: result.nextCursor };
}

export async function addOwned(
  db: Db,
  input: {
    releaseId: string;
    ownershipType: Ownership;
    acquiredOn?: string | null | undefined;
    notes?: string | null | undefined;
  },
) {
  const [r] = await db
    .select({ id: releases.id })
    .from(releases)
    .where(eq(releases.id, input.releaseId));
  if (!r)
    throw unprocessable(`La release ${input.releaseId} non esiste`, { releaseId: input.releaseId });
  // già posseduta → vincolo unico → 409
  await db.insert(libraryReleases).values({
    releaseId: input.releaseId,
    ownershipType: input.ownershipType,
    acquiredOn: input.acquiredOn ?? null,
    notes: input.notes ?? null,
  });
  return getEntry(db, input.releaseId);
}

export async function updateOwned(
  db: Db,
  releaseId: string,
  patch: {
    ownershipType?: Ownership | undefined;
    acquiredOn?: string | null | undefined;
    notes?: string | null | undefined;
  },
) {
  const updated = await db
    .update(libraryReleases)
    .set({
      ...(patch.ownershipType !== undefined ? { ownershipType: patch.ownershipType } : {}),
      ...(patch.acquiredOn !== undefined ? { acquiredOn: patch.acquiredOn } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      updatedAt: new Date(),
    })
    .where(eq(libraryReleases.releaseId, releaseId))
    .returning({ id: libraryReleases.id });
  if (!updated.length) throw notFound('La release nella libreria', releaseId);
  return getEntry(db, releaseId);
}

/** Togliere una release dalla libreria non cancella nulla del catalogo (D-06). */
export async function removeOwned(db: Db, releaseId: string) {
  const deleted = await db
    .delete(libraryReleases)
    .where(eq(libraryReleases.releaseId, releaseId))
    .returning({ id: libraryReleases.id });
  if (!deleted.length) throw notFound('La release nella libreria', releaseId);
}
