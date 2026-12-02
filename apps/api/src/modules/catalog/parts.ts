import { type Db, schema } from '@classic/database';
import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm';
import { type DbOrTx, resolveCode, resolveOptionalCode, type Tx } from '../../lib/db.ts';
import { notFound, unprocessable } from '../../lib/errors.ts';
import type { Part, PartCreate, PartNode, PartPatch } from './schemas.ts';
import { assertWork } from './service.ts';

const { workParts, workPartTypes, musicalKeys } = schema;

const partColumns = {
  id: workParts.id,
  parentId: workParts.parentId,
  partType: workPartTypes.code,
  title: workParts.title,
  number: workParts.number,
  position: workParts.position,
  key: musicalKeys.code,
  typicalDurationMs: workParts.typicalDurationMs,
  locked: workParts.locked,
};

const selectParts = (db: DbOrTx) =>
  db
    .select(partColumns)
    .from(workParts)
    .innerJoin(workPartTypes, eq(workPartTypes.id, workParts.partTypeId))
    .leftJoin(musicalKeys, eq(musicalKeys.id, workParts.keyId));

async function getPart(db: DbOrTx, workId: string, partId: string): Promise<Part> {
  const [row] = await selectParts(db).where(
    and(eq(workParts.id, partId), eq(workParts.workId, workId)),
  );
  if (!row) throw notFound('La parte', partId);
  return row;
}

/** L'albero completo di una work, fratelli in ordine di posizione. */
export async function getTree(db: DbOrTx, workId: string): Promise<PartNode[]> {
  await assertWork(db, workId);
  const rows = await selectParts(db)
    .where(eq(workParts.workId, workId))
    .orderBy(asc(workParts.position));
  const nodes = new Map<string, PartNode>(rows.map((r) => [r.id, { ...r, children: [] }]));
  const roots: PartNode[] = [];
  for (const n of nodes.values()) {
    const parent = n.parentId ? nodes.get(n.parentId) : undefined;
    (parent ? parent.children : roots).push(n);
  }
  return roots;
}

const siblingsOf = (parentId: string | null) =>
  parentId === null ? isNull(workParts.parentId) : eq(workParts.parentId, parentId);

/** Id dei fratelli (esclusa la parte `exclude`) in ordine di posizione. */
async function siblingIds(tx: Tx, workId: string, parentId: string | null, exclude?: string) {
  const rows = await tx
    .select({ id: workParts.id })
    .from(workParts)
    .where(
      and(
        eq(workParts.workId, workId),
        siblingsOf(parentId),
        exclude ? ne(workParts.id, exclude) : undefined,
      ),
    )
    .orderBy(asc(workParts.position), asc(workParts.id));
  return rows.map((r) => r.id);
}

/**
 * Riassegna le posizioni 1..n nell'ordine dato. L'unicità tra fratelli è DEFERRABLE:
 * rinviata a fine transazione, gli stati intermedi con posizioni doppie sono ammessi.
 */
async function renumber(tx: Tx, ids: string[]) {
  if (!ids.length) return;
  await tx.execute(sql`set constraints catalog.work_parts_sibling_position_key deferred`);
  const values = sql.join(
    ids.map((id, i) => sql`(${id}::uuid, ${i + 1}::int)`),
    sql`, `,
  );
  await tx.execute(sql`
    update catalog.work_parts p set position = v.position
    from (values ${values}) as v(id, position)
    where p.id = v.id and p.position <> v.position`);
}

async function assertParent(tx: Tx, workId: string, parentId: string | null | undefined) {
  if (!parentId) return;
  const [p] = await tx
    .select({ workId: workParts.workId })
    .from(workParts)
    .where(eq(workParts.id, parentId));
  if (!p || p.workId !== workId) {
    throw unprocessable(`La parte padre ${parentId} non appartiene a questa work`, { parentId });
  }
}

/** Inserisce `id` tra i fratelli alla posizione richiesta (in fondo se manca o è oltre). */
const placeAt = (ids: string[], id: string, position: number | undefined) => {
  const at = position === undefined ? ids.length : Math.min(position - 1, ids.length);
  return [...ids.slice(0, at), id, ...ids.slice(at)];
};

export async function createPart(db: Db, workId: string, input: PartCreate): Promise<Part> {
  return db.transaction(async (tx) => {
    await assertWork(tx, workId);
    const parentId = input.parentId ?? null;
    await assertParent(tx, workId, parentId);
    const siblings = await siblingIds(tx, workId, parentId);
    const [row] = await tx
      .insert(workParts)
      .values({
        workId,
        parentId,
        partTypeId: await resolveCode(tx, workPartTypes, input.partType, 'Tipo di parte'),
        title: input.title ?? null,
        number: input.number ?? null,
        position: siblings.length + 1,
        keyId: (await resolveOptionalCode(tx, musicalKeys, input.key, 'Tonalità')) ?? null,
        typicalDurationMs: input.typicalDurationMs ?? null,
        origin: 'MANUAL',
      })
      .returning({ id: workParts.id });
    if (!row) throw new Error('insert parte fallito');
    if (input.position !== undefined && input.position <= siblings.length) {
      await renumber(tx, placeAt(siblings, row.id, input.position));
    }
    return getPart(tx, workId, row.id);
  });
}

/** Modifica i campi e, se richiesto, sposta la parte (cambio di padre e/o di posizione). */
export async function updatePart(
  db: Db,
  workId: string,
  partId: string,
  patch: PartPatch,
): Promise<Part> {
  return db.transaction(async (tx) => {
    const current = await getPart(tx, workId, partId);
    const [partTypeId, keyId] = await Promise.all([
      resolveOptionalCode(tx, workPartTypes, patch.partType, 'Tipo di parte'),
      resolveOptionalCode(tx, musicalKeys, patch.key, 'Tonalità'),
    ]);
    const moving = patch.parentId !== undefined && patch.parentId !== current.parentId;
    const newParent = moving ? (patch.parentId ?? null) : current.parentId;
    if (moving) await assertParent(tx, workId, newParent);

    await tx.execute(sql`set constraints catalog.work_parts_sibling_position_key deferred`);
    // il trigger anti-ciclo rifiuta lo spostamento sotto un proprio discendente
    await tx
      .update(workParts)
      .set({
        ...(moving ? { parentId: newParent } : {}),
        ...(partTypeId ? { partTypeId } : {}),
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.number !== undefined ? { number: patch.number } : {}),
        ...(keyId !== undefined ? { keyId } : {}),
        ...(patch.typicalDurationMs !== undefined
          ? { typicalDurationMs: patch.typicalDurationMs }
          : {}),
        locked: true,
        updatedAt: new Date(),
      })
      .where(eq(workParts.id, partId));

    if (moving) {
      await renumber(tx, await siblingIds(tx, workId, current.parentId, partId));
    }
    if (moving || patch.position !== undefined) {
      const siblings = await siblingIds(tx, workId, newParent, partId);
      await renumber(tx, placeAt(siblings, partId, patch.position));
    }
    return getPart(tx, workId, partId);
  });
}

/** Elimina la parte con tutto il suo sottoalbero e ricompatta le posizioni dei fratelli. */
export async function deletePart(db: Db, workId: string, partId: string) {
  return db.transaction(async (tx) => {
    const current = await getPart(tx, workId, partId);
    // le parti usate da recordings o tracce bloccano la cancellazione (FK restrict → 409)
    await tx.delete(workParts).where(eq(workParts.id, partId));
    await renumber(tx, await siblingIds(tx, workId, current.parentId));
  });
}
