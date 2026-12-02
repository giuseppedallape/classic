import { type Db, schema } from '@classic/database';
import { and, asc, eq, gt, or } from 'drizzle-orm';
import { containsUnaccent, type DbOrTx } from '../../lib/db.ts';
import { notFound } from '../../lib/errors.ts';
import { type Cursor, page } from '../../lib/pagination.ts';

const { labels, releaseGroups } = schema;

const labelColumns = {
  id: labels.id,
  name: labels.name,
  sortName: labels.sortName,
  origin: labels.origin,
  locked: labels.locked,
};

export async function listLabels(
  db: Db,
  opts: { q?: string | undefined; limit: number; cursor?: Cursor | undefined },
) {
  const rows = await db
    .select(labelColumns)
    .from(labels)
    .where(
      and(
        opts.q ? containsUnaccent(labels.name, opts.q) : undefined,
        opts.cursor
          ? or(
              gt(labels.sortName, opts.cursor.key),
              and(eq(labels.sortName, opts.cursor.key), gt(labels.id, opts.cursor.id)),
            )
          : undefined,
      ),
    )
    .orderBy(asc(labels.sortName), asc(labels.id))
    .limit(opts.limit + 1);
  return page(rows, opts.limit, (r) => ({ key: r.sortName, id: r.id }));
}

export async function getLabel(db: DbOrTx, id: string) {
  const [row] = await db.select(labelColumns).from(labels).where(eq(labels.id, id));
  if (!row) throw notFound("L'etichetta", id);
  return row;
}

export async function createLabel(db: Db, input: { name: string; sortName?: string | undefined }) {
  const [row] = await db
    .insert(labels)
    .values({ name: input.name, sortName: input.sortName ?? input.name, origin: 'MANUAL' })
    .returning(labelColumns);
  if (!row) throw new Error('insert etichetta fallito');
  return row;
}

export async function updateLabel(
  db: Db,
  id: string,
  patch: { name?: string | undefined; sortName?: string | undefined },
) {
  const [row] = await db
    .update(labels)
    .set({
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.sortName !== undefined ? { sortName: patch.sortName } : {}),
      locked: true,
      updatedAt: new Date(),
    })
    .where(eq(labels.id, id))
    .returning(labelColumns);
  if (!row) throw notFound("L'etichetta", id);
  return row;
}

export async function deleteLabel(db: Db, id: string) {
  const deleted = await db.delete(labels).where(eq(labels.id, id)).returning({ id: labels.id });
  if (!deleted.length) throw notFound("L'etichetta", id);
}

// ---------- release groups ----------

const groupColumns = {
  id: releaseGroups.id,
  title: releaseGroups.title,
  displayArtist: releaseGroups.displayArtist,
  origin: releaseGroups.origin,
  locked: releaseGroups.locked,
};

export async function createReleaseGroup(
  db: Db,
  input: { title: string; displayArtist?: string | null | undefined },
) {
  const [row] = await db
    .insert(releaseGroups)
    .values({ title: input.title, displayArtist: input.displayArtist ?? null, origin: 'MANUAL' })
    .returning(groupColumns);
  if (!row) throw new Error('insert release group fallito');
  return row;
}

export async function getReleaseGroup(db: Db, id: string) {
  const [row] = await db.select(groupColumns).from(releaseGroups).where(eq(releaseGroups.id, id));
  if (!row) throw notFound('Il release group', id);
  const releases = await db
    .select({ id: schema.releases.id, title: schema.releases.title })
    .from(schema.releases)
    .where(eq(schema.releases.releaseGroupId, id))
    .orderBy(asc(schema.releases.releaseYear), asc(schema.releases.title));
  return { ...row, releases };
}
