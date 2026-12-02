import { type Db, schema } from '@classic/database';
import { and, asc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { containsUnaccent, type DbOrTx, type Tx } from '../../lib/db.ts';
import { notFound, unprocessable } from '../../lib/errors.ts';
import { type Cursor, page } from '../../lib/pagination.ts';
import { dateFromColumns, dateToColumns } from '../../lib/schemas.ts';
import type { AgentCreate, AgentDetail, AgentPatch } from './schemas.ts';

const { agents, persons, ensembles, agentAliases, catalogues, workCredits, works, creditRoles } =
  schema;

export async function listAgents(
  db: Db,
  opts: {
    q?: string | undefined;
    kind?: string | undefined;
    limit: number;
    cursor?: Cursor | undefined;
  },
) {
  const conditions = [];
  if (opts.kind) conditions.push(eq(agents.agentKind, opts.kind as 'PERSON'));
  if (opts.q) {
    conditions.push(
      or(
        containsUnaccent(agents.name, opts.q),
        sql`exists (select 1 from people.agent_aliases a where a.agent_id = ${agents.id} and ${containsUnaccent(sql`a.alias`, opts.q)})`,
      ),
    );
  }
  if (opts.cursor) {
    const { key, id } = opts.cursor;
    conditions.push(or(gt(agents.sortName, key), and(eq(agents.sortName, key), gt(agents.id, id))));
  }
  const rows = await db
    .select({
      id: agents.id,
      agentKind: agents.agentKind,
      name: agents.name,
      sortName: agents.sortName,
      disambiguation: agents.disambiguation,
    })
    .from(agents)
    .where(and(...conditions))
    .orderBy(asc(agents.sortName), asc(agents.id))
    .limit(opts.limit + 1);
  return page(rows, opts.limit, (r) => ({ key: r.sortName, id: r.id }));
}

export async function getAgent(db: DbOrTx, id: string): Promise<AgentDetail> {
  const [row] = await db
    .select({ agent: agents, person: persons, ensemble: ensembles })
    .from(agents)
    .leftJoin(persons, eq(persons.agentId, agents.id))
    .leftJoin(ensembles, eq(ensembles.agentId, agents.id))
    .where(eq(agents.id, id));
  if (!row) throw notFound("L'agente", id);
  const aliases = await db
    .select({
      id: agentAliases.id,
      alias: agentAliases.alias,
      sortName: agentAliases.sortName,
      locale: agentAliases.locale,
      aliasType: agentAliases.aliasType,
    })
    .from(agentAliases)
    .where(eq(agentAliases.agentId, id))
    .orderBy(asc(agentAliases.alias));
  const { agent: a, person: p, ensemble: e } = row;
  return {
    id: a.id,
    agentKind: a.agentKind,
    name: a.name,
    sortName: a.sortName,
    disambiguation: a.disambiguation,
    origin: a.origin,
    locked: a.locked,
    birth: p ? dateFromColumns(p, 'birth') : null,
    death: p ? dateFromColumns(p, 'death') : null,
    ensembleKind: e?.ensembleKind ?? null,
    founded: e ? dateFromColumns(e, 'founded') : null,
    disbanded: e ? dateFromColumns(e, 'disbanded') : null,
    biography: p?.biography ?? e?.biography ?? null,
    aliases,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}

/** D-20: collega i cataloghi del compositore con questo nome che non hanno ancora un agente. */
async function linkCatalogues(tx: Tx, agentId: string, name: string) {
  await tx
    .update(catalogues)
    .set({ agentId })
    .where(and(eq(catalogues.composerName, name), isNull(catalogues.agentId)));
}

export async function createAgent(db: Db, input: AgentCreate): Promise<AgentDetail> {
  return db.transaction(async (tx) => {
    const [a] = await tx
      .insert(agents)
      .values({
        agentKind: input.agentKind,
        name: input.name,
        sortName: input.sortName ?? input.name,
        disambiguation: input.disambiguation ?? null,
        origin: 'MANUAL',
      })
      .returning({ id: agents.id });
    if (!a) throw new Error('insert agente fallito');
    if (input.agentKind === 'PERSON') {
      await tx.insert(persons).values({
        agentId: a.id,
        ...dateToColumns('birth', input.birth ?? null),
        ...dateToColumns('death', input.death ?? null),
        biography: input.biography ?? null,
      });
      await linkCatalogues(tx, a.id, input.name);
    } else if (input.agentKind === 'ENSEMBLE') {
      await tx.insert(ensembles).values({
        agentId: a.id,
        ensembleKind: input.ensembleKind,
        ...dateToColumns('founded', input.founded ?? null),
        ...dateToColumns('disbanded', input.disbanded ?? null),
        biography: input.biography ?? null,
      });
    }
    return getAgent(tx, a.id);
  });
}

const PERSON_FIELDS = ['birth', 'death'] as const;
const ENSEMBLE_FIELDS = ['ensembleKind', 'founded', 'disbanded'] as const;

export async function updateAgent(db: Db, id: string, patch: AgentPatch): Promise<AgentDetail> {
  return db.transaction(async (tx) => {
    const current = await getAgent(tx, id);
    const wrong =
      current.agentKind === 'PERSON'
        ? ENSEMBLE_FIELDS.filter((f) => patch[f] !== undefined)
        : current.agentKind === 'ENSEMBLE'
          ? PERSON_FIELDS.filter((f) => patch[f] !== undefined)
          : [...PERSON_FIELDS, ...ENSEMBLE_FIELDS, 'biography' as const].filter(
              (f) => patch[f] !== undefined,
            );
    if (wrong.length) {
      throw unprocessable(
        `Campi non applicabili a un agente ${current.agentKind}: ${wrong.join(', ')}`,
        {
          fields: wrong,
        },
      );
    }

    // D-15: ogni modifica manuale blocca la riga contro gli import
    await tx
      .update(agents)
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.sortName !== undefined ? { sortName: patch.sortName } : {}),
        ...(patch.disambiguation !== undefined ? { disambiguation: patch.disambiguation } : {}),
        locked: true,
        updatedAt: new Date(),
      })
      .where(eq(agents.id, id));

    if (current.agentKind === 'PERSON') {
      const set = {
        ...dateToColumns('birth', patch.birth),
        ...dateToColumns('death', patch.death),
        ...(patch.biography !== undefined ? { biography: patch.biography } : {}),
      };
      if (Object.keys(set).length) {
        await tx
          .insert(persons)
          .values({ agentId: id, ...set })
          .onConflictDoUpdate({ target: persons.agentId, set });
      }
      if (patch.name !== undefined) await linkCatalogues(tx, id, patch.name);
    } else if (current.agentKind === 'ENSEMBLE') {
      const set = {
        ...(patch.ensembleKind !== undefined ? { ensembleKind: patch.ensembleKind } : {}),
        ...dateToColumns('founded', patch.founded),
        ...dateToColumns('disbanded', patch.disbanded),
        ...(patch.biography !== undefined ? { biography: patch.biography } : {}),
      };
      if (Object.keys(set).length) {
        await tx.update(ensembles).set(set).where(eq(ensembles.agentId, id));
      }
    }
    return getAgent(tx, id);
  });
}

export async function deleteAgent(db: Db, id: string) {
  const deleted = await db.delete(agents).where(eq(agents.id, id)).returning({ id: agents.id });
  if (!deleted.length) throw notFound("L'agente", id);
}

export async function addAlias(
  db: Db,
  agentId: string,
  input: {
    alias: string;
    sortName?: string | null | undefined;
    locale?: string | null | undefined;
    aliasType: 'LEGAL' | 'TRANSLITERATION' | 'SPELLING' | 'SEARCH';
  },
) {
  await getAgent(db, agentId);
  const [row] = await db
    .insert(agentAliases)
    .values({
      agentId,
      alias: input.alias,
      sortName: input.sortName ?? null,
      locale: input.locale ?? null,
      aliasType: input.aliasType,
    })
    .returning({
      id: agentAliases.id,
      alias: agentAliases.alias,
      sortName: agentAliases.sortName,
      locale: agentAliases.locale,
      aliasType: agentAliases.aliasType,
    });
  if (!row) throw new Error('insert alias fallito');
  return row;
}

export async function deleteAlias(db: Db, agentId: string, aliasId: string) {
  const deleted = await db
    .delete(agentAliases)
    .where(and(eq(agentAliases.id, aliasId), eq(agentAliases.agentId, agentId)))
    .returning({ id: agentAliases.id });
  if (!deleted.length) throw notFound("L'alias", aliasId);
}

/** Crediti dell'agente sulle composizioni (le esecuzioni arriveranno con M3). */
export async function agentCredits(db: Db, agentId: string) {
  await getAgent(db, agentId);
  return db
    .select({
      workId: works.id,
      workTitle: works.title,
      role: creditRoles.code,
      creditedAs: workCredits.creditedAs,
    })
    .from(workCredits)
    .innerJoin(works, eq(works.id, workCredits.workId))
    .innerJoin(creditRoles, eq(creditRoles.id, workCredits.creditRoleId))
    .where(eq(workCredits.agentId, agentId))
    .orderBy(asc(works.title));
}
