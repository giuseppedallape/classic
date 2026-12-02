import { type Db, schema } from '@classic/database';
import { and, asc, eq } from 'drizzle-orm';
import { type DbOrTx, resolveOptionalCode } from '../../lib/db.ts';
import { notFound } from '../../lib/errors.ts';
import { assertWork } from './service.ts';

const { dramaticRoles, voiceTypes } = schema;

const columns = {
  id: dramaticRoles.id,
  name: dramaticRoles.name,
  voiceType: voiceTypes.code,
  description: dramaticRoles.description,
  position: dramaticRoles.position,
};

const select = (db: DbOrTx) =>
  db
    .select(columns)
    .from(dramaticRoles)
    .leftJoin(voiceTypes, eq(voiceTypes.id, dramaticRoles.voiceTypeId));

export async function listRoles(db: DbOrTx, workId: string) {
  await assertWork(db, workId);
  return select(db)
    .where(eq(dramaticRoles.workId, workId))
    .orderBy(asc(dramaticRoles.position), asc(dramaticRoles.name));
}

async function getRole(db: DbOrTx, workId: string, roleId: string) {
  const [row] = await select(db).where(
    and(eq(dramaticRoles.id, roleId), eq(dramaticRoles.workId, workId)),
  );
  if (!row) throw notFound('Il personaggio', roleId);
  return row;
}

type RoleInput = {
  name?: string | undefined;
  voiceType?: string | null | undefined;
  description?: string | null | undefined;
  position?: number | undefined;
};

export async function createRole(db: Db, workId: string, input: RoleInput & { name: string }) {
  return db.transaction(async (tx) => {
    await assertWork(tx, workId);
    const voiceTypeId = await resolveOptionalCode(
      tx,
      voiceTypes,
      input.voiceType,
      'Registro vocale',
    );
    const position =
      input.position ?? (await tx.$count(dramaticRoles, eq(dramaticRoles.workId, workId))) + 1;
    const [row] = await tx
      .insert(dramaticRoles)
      .values({
        workId,
        name: input.name,
        voiceTypeId: voiceTypeId ?? null,
        description: input.description ?? null,
        position,
      })
      .returning({ id: dramaticRoles.id });
    if (!row) throw new Error('insert personaggio fallito');
    return getRole(tx, workId, row.id);
  });
}

export async function updateRole(db: Db, workId: string, roleId: string, patch: RoleInput) {
  return db.transaction(async (tx) => {
    await getRole(tx, workId, roleId);
    const voiceTypeId = await resolveOptionalCode(
      tx,
      voiceTypes,
      patch.voiceType,
      'Registro vocale',
    );
    const set = {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(voiceTypeId !== undefined ? { voiceTypeId } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.position !== undefined ? { position: patch.position } : {}),
    };
    if (Object.keys(set).length)
      await tx.update(dramaticRoles).set(set).where(eq(dramaticRoles.id, roleId));
    return getRole(tx, workId, roleId);
  });
}

/** Un personaggio con un cast registrato non si cancella (FK restrict → 409). */
export async function deleteRole(db: Db, workId: string, roleId: string) {
  const deleted = await db
    .delete(dramaticRoles)
    .where(and(eq(dramaticRoles.id, roleId), eq(dramaticRoles.workId, workId)))
    .returning({ id: dramaticRoles.id });
  if (!deleted.length) throw notFound('Il personaggio', roleId);
}
