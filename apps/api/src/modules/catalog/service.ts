import { type Db, schema } from '@classic/database';
import { catalogueSortKey } from '@classic/shared';
import { and, asc, eq, exists, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import {
  containsUnaccent,
  type DbOrTx,
  resolveCode,
  resolveOptionalCode,
  type Tx,
} from '../../lib/db.ts';
import { notFound, unprocessable } from '../../lib/errors.ts';
import { type Cursor, page } from '../../lib/pagination.ts';
import { dateFromColumns, dateToColumns } from '../../lib/schemas.ts';
import type { WorkCreate, WorkDetail, WorkPatch } from './schemas.ts';

const {
  works,
  workTitles,
  workTypes,
  musicalPeriods,
  musicalKeys,
  workCatalogueNumbers,
  catalogues,
  workCredits,
  creditRoles,
  agents,
  workGenres,
  genres,
  workInstruments,
  instruments,
} = schema;

export const catalogueDisplay = (code: string, number: string) =>
  code === 'OP' ? `Op. ${number}` : code === 'WOO' ? `WoO ${number}` : `${code} ${number}`;

const COMPOSER = 'COMPOSER';

// ---------- works ----------

export async function assertWork(db: DbOrTx, id: string) {
  const [row] = await db.select({ id: works.id }).from(works).where(eq(works.id, id));
  if (!row) throw notFound('La work', id);
}

export async function listWorks(
  db: Db,
  opts: {
    q?: string | undefined;
    composerId?: string | undefined;
    limit: number;
    cursor?: Cursor | undefined;
  },
) {
  const conditions = [];
  if (opts.q) {
    conditions.push(
      or(
        containsUnaccent(works.title, opts.q),
        exists(
          db
            .select({ x: sql`1` })
            .from(workTitles)
            .where(
              and(eq(workTitles.workId, works.id), containsUnaccent(workTitles.title, opts.q)),
            ),
        ),
      ),
    );
  }
  if (opts.composerId) {
    conditions.push(
      exists(
        db
          .select({ x: sql`1` })
          .from(workCredits)
          .innerJoin(creditRoles, eq(creditRoles.id, workCredits.creditRoleId))
          .where(
            and(
              eq(workCredits.workId, works.id),
              eq(workCredits.agentId, opts.composerId),
              eq(creditRoles.code, COMPOSER),
            ),
          ),
      ),
    );
  }
  if (opts.cursor) {
    const { key, id } = opts.cursor;
    conditions.push(or(gt(works.title, key), and(eq(works.title, key), gt(works.id, id))));
  }
  const rows = await db
    .select({ id: works.id, title: works.title, workType: workTypes.code })
    .from(works)
    .leftJoin(workTypes, eq(workTypes.id, works.workTypeId))
    .where(and(...conditions))
    .orderBy(asc(works.title), asc(works.id))
    .limit(opts.limit + 1);
  const result = page(rows, opts.limit, (r) => ({ key: r.title, id: r.id }));
  const ids = result.items.map((r) => r.id);
  const [composers, numbers] = ids.length
    ? await Promise.all([
        db
          .select({ workId: workCredits.workId, id: agents.id, name: agents.name })
          .from(workCredits)
          .innerJoin(creditRoles, eq(creditRoles.id, workCredits.creditRoleId))
          .innerJoin(agents, eq(agents.id, workCredits.agentId))
          .where(and(inArray(workCredits.workId, ids), eq(creditRoles.code, COMPOSER)))
          .orderBy(asc(workCredits.position)),
        db
          .select({
            workId: workCatalogueNumbers.workId,
            code: catalogues.code,
            number: workCatalogueNumbers.number,
          })
          .from(workCatalogueNumbers)
          .innerJoin(catalogues, eq(catalogues.id, workCatalogueNumbers.catalogueId))
          .where(
            and(
              inArray(workCatalogueNumbers.workId, ids),
              eq(workCatalogueNumbers.isPrimary, true),
            ),
          ),
      ])
    : [[], []];
  return {
    items: result.items.map((w) => {
      const n = numbers.find((x) => x.workId === w.id);
      return {
        ...w,
        composers: composers.filter((c) => c.workId === w.id).map(({ id, name }) => ({ id, name })),
        primaryCatalogueNumber: n ? catalogueDisplay(n.code, n.number) : null,
      };
    }),
    nextCursor: result.nextCursor,
  };
}

export async function getWork(db: DbOrTx, id: string): Promise<WorkDetail> {
  const [row] = await db
    .select({
      work: works,
      workType: workTypes.code,
      musicalPeriod: musicalPeriods.code,
      key: musicalKeys.code,
    })
    .from(works)
    .leftJoin(workTypes, eq(workTypes.id, works.workTypeId))
    .leftJoin(musicalPeriods, eq(musicalPeriods.id, works.musicalPeriodId))
    .leftJoin(musicalKeys, eq(musicalKeys.id, works.keyId))
    .where(eq(works.id, id));
  if (!row) throw notFound('La work', id);
  const [titles, numbers, credits, genreRows, instrumentRows] = await Promise.all([
    listTitles(db, id),
    listCatalogueNumbers(db, id),
    listCredits(db, id),
    db
      .select({ code: genres.code })
      .from(workGenres)
      .innerJoin(genres, eq(genres.id, workGenres.genreId))
      .where(eq(workGenres.workId, id))
      .orderBy(asc(genres.code)),
    db
      .select({
        instrument: instruments.code,
        count: workInstruments.count,
        isSolo: workInstruments.isSolo,
      })
      .from(workInstruments)
      .innerJoin(instruments, eq(instruments.id, workInstruments.instrumentId))
      .where(eq(workInstruments.workId, id))
      .orderBy(asc(instruments.code)),
  ]);
  const w = row.work;
  return {
    id: w.id,
    title: w.title,
    workType: row.workType,
    musicalPeriod: row.musicalPeriod,
    key: row.key,
    composedBegin: dateFromColumns(w, 'composedBegin'),
    composedEnd: dateFromColumns(w, 'composedEnd'),
    description: w.description,
    origin: w.origin,
    locked: w.locked,
    titles,
    catalogueNumbers: numbers,
    credits,
    genres: genreRows.map((g) => g.code),
    instruments: instrumentRows,
    createdAt: w.createdAt,
    updatedAt: w.updatedAt,
  };
}

async function workColumns(tx: Tx, input: WorkPatch) {
  const [workTypeId, musicalPeriodId, keyId] = await Promise.all([
    resolveOptionalCode(tx, workTypes, input.workType, 'Tipo di work'),
    resolveOptionalCode(tx, musicalPeriods, input.musicalPeriod, 'Periodo'),
    resolveOptionalCode(tx, musicalKeys, input.key, 'Tonalità'),
  ]);
  return {
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(workTypeId !== undefined ? { workTypeId } : {}),
    ...(musicalPeriodId !== undefined ? { musicalPeriodId } : {}),
    ...(keyId !== undefined ? { keyId } : {}),
    ...dateToColumns('composedBegin', input.composedBegin),
    ...dateToColumns('composedEnd', input.composedEnd),
    ...(input.description !== undefined ? { description: input.description } : {}),
  };
}

export async function createWork(db: Db, input: WorkCreate): Promise<WorkDetail> {
  return db.transaction(async (tx) => {
    const [w] = await tx
      .insert(works)
      .values({ title: input.title, ...(await workColumns(tx, input)), origin: 'MANUAL' })
      .returning({ id: works.id });
    if (!w) throw new Error('insert work fallito');
    return getWork(tx, w.id);
  });
}

export async function updateWork(db: Db, id: string, patch: WorkPatch): Promise<WorkDetail> {
  return db.transaction(async (tx) => {
    await assertWork(tx, id);
    await tx
      .update(works)
      .set({ ...(await workColumns(tx, patch)), locked: true, updatedAt: new Date() })
      .where(eq(works.id, id));
    return getWork(tx, id);
  });
}

/** Le works referenziate da performance o tracce non si cancellano: risponde 409 (FK restrict). */
export async function deleteWork(db: Db, id: string) {
  const deleted = await db.delete(works).where(eq(works.id, id)).returning({ id: works.id });
  if (!deleted.length) throw notFound('La work', id);
}

// ---------- titoli ----------

const titleColumns = {
  id: workTitles.id,
  title: workTitles.title,
  locale: workTitles.locale,
  titleType: workTitles.titleType,
  isPrimary: workTitles.isPrimary,
};

export const listTitles = (db: DbOrTx, workId: string) =>
  db
    .select(titleColumns)
    .from(workTitles)
    .where(eq(workTitles.workId, workId))
    .orderBy(asc(workTitles.locale), asc(workTitles.title));

export async function addTitle(
  db: Db,
  workId: string,
  input: {
    title: string;
    locale?: string | null | undefined;
    titleType: 'ORIGINAL' | 'TRANSLATION' | 'POPULAR' | 'SEARCH';
    isPrimary?: boolean | undefined;
  },
) {
  return db.transaction(async (tx) => {
    await assertWork(tx, workId);
    const locale = input.locale ?? null;
    // un nuovo titolo primario sostituisce quello della stessa lingua
    if (input.isPrimary) {
      await tx
        .update(workTitles)
        .set({ isPrimary: false })
        .where(
          and(
            eq(workTitles.workId, workId),
            locale === null ? isNull(workTitles.locale) : eq(workTitles.locale, locale),
          ),
        );
    }
    const [row] = await tx
      .insert(workTitles)
      .values({
        workId,
        title: input.title,
        locale,
        titleType: input.titleType,
        isPrimary: input.isPrimary ?? false,
      })
      .returning(titleColumns);
    if (!row) throw new Error('insert titolo fallito');
    return row;
  });
}

export async function deleteTitle(db: Db, workId: string, titleId: string) {
  const deleted = await db
    .delete(workTitles)
    .where(and(eq(workTitles.id, titleId), eq(workTitles.workId, workId)))
    .returning({ id: workTitles.id });
  if (!deleted.length) throw notFound('Il titolo', titleId);
}

// ---------- numeri di catalogo ----------

export async function listCatalogueNumbers(db: DbOrTx, workId: string) {
  const rows = await db
    .select({
      id: workCatalogueNumbers.id,
      catalogue: catalogues.code,
      number: workCatalogueNumbers.number,
      qualifier: workCatalogueNumbers.qualifier,
      isPrimary: workCatalogueNumbers.isPrimary,
    })
    .from(workCatalogueNumbers)
    .innerJoin(catalogues, eq(catalogues.id, workCatalogueNumbers.catalogueId))
    .where(eq(workCatalogueNumbers.workId, workId))
    .orderBy(
      sql`${workCatalogueNumbers.isPrimary} desc`,
      asc(catalogues.code),
      asc(workCatalogueNumbers.numberSort),
    );
  return rows.map((r) => ({ ...r, display: catalogueDisplay(r.catalogue, r.number) }));
}

export async function addCatalogueNumber(
  db: Db,
  workId: string,
  input: {
    catalogue: string;
    number: string;
    qualifier?: string | null | undefined;
    isPrimary?: boolean | undefined;
  },
) {
  return db.transaction(async (tx) => {
    await assertWork(tx, workId);
    const catalogueId = await resolveCode(tx, catalogues, input.catalogue, 'Catalogo');
    const numberSort = catalogueSortKey(input.number);
    if (input.isPrimary) {
      await tx
        .update(workCatalogueNumbers)
        .set({ isPrimary: false })
        .where(eq(workCatalogueNumbers.workId, workId));
    }
    const [row] = await tx
      .insert(workCatalogueNumbers)
      .values({
        workId,
        catalogueId,
        number: input.number,
        numberSort,
        qualifier: input.qualifier ?? null,
        isPrimary: input.isPrimary ?? false,
      })
      .returning({ id: workCatalogueNumbers.id });
    if (!row) throw new Error('insert numero di catalogo fallito');

    // Stesso catalogo e numero su un'altra work dello stesso compositore: probabile doppione.
    // Tra compositori diversi è normale (Op. 27 di Chopin e di Beethoven).
    const warnings = await tx.execute<{ work_id: string; title: string }>(sql`
      select distinct w.id as work_id, w.title
      from catalog.work_catalogue_numbers n
      join catalog.works w on w.id = n.work_id
      join catalog.work_credits c on c.work_id = n.work_id
      join people.credit_roles r on r.id = c.credit_role_id and r.code = ${COMPOSER}
      where n.catalogue_id = ${catalogueId}
        and n.number_sort = ${numberSort}
        and n.qualifier is not distinct from ${input.qualifier ?? null}
        and n.work_id <> ${workId}
        and c.agent_id in (
          select c2.agent_id from catalog.work_credits c2
          join people.credit_roles r2 on r2.id = c2.credit_role_id and r2.code = ${COMPOSER}
          where c2.work_id = ${workId})
      order by w.title`);
    const [created] = (await listCatalogueNumbers(tx, workId)).filter((n) => n.id === row.id);
    if (!created) throw new Error('numero di catalogo non ritrovato');
    return {
      catalogueNumber: created,
      warnings: warnings.map((w) => ({
        code: 'DUPLICATE_FOR_COMPOSER' as const,
        workId: w.work_id,
        title: w.title,
      })),
    };
  });
}

export async function deleteCatalogueNumber(db: Db, workId: string, numberId: string) {
  const deleted = await db
    .delete(workCatalogueNumbers)
    .where(and(eq(workCatalogueNumbers.id, numberId), eq(workCatalogueNumbers.workId, workId)))
    .returning({ id: workCatalogueNumbers.id });
  if (!deleted.length) throw notFound('Il numero di catalogo', numberId);
}

// ---------- crediti ----------

export const listCredits = (db: DbOrTx, workId: string) =>
  db
    .select({
      id: workCredits.id,
      agentId: agents.id,
      agentName: agents.name,
      role: creditRoles.code,
      creditedAs: workCredits.creditedAs,
      position: workCredits.position,
    })
    .from(workCredits)
    .innerJoin(agents, eq(agents.id, workCredits.agentId))
    .innerJoin(creditRoles, eq(creditRoles.id, workCredits.creditRoleId))
    .where(eq(workCredits.workId, workId))
    .orderBy(asc(workCredits.position), asc(agents.sortName));

export async function addCredit(
  db: Db,
  workId: string,
  input: {
    agentId: string;
    role: string;
    creditedAs?: string | null | undefined;
    position?: number | undefined;
  },
) {
  return db.transaction(async (tx) => {
    await assertWork(tx, workId);
    const [role] = await tx.select().from(creditRoles).where(eq(creditRoles.code, input.role));
    if (!role) throw unprocessable(`Ruolo sconosciuto: ${input.role}`, { code: input.role });
    // D-19: il ruolo deve valere per le composizioni
    if (!role.appliesToWork) {
      throw unprocessable(`Il ruolo ${role.code} non si applica alle composizioni`, {
        role: role.code,
      });
    }
    const [agent] = await tx
      .select({ id: agents.id })
      .from(agents)
      .where(eq(agents.id, input.agentId));
    if (!agent)
      throw unprocessable(`L'agente ${input.agentId} non esiste`, { agentId: input.agentId });
    const position =
      input.position ?? (await tx.$count(workCredits, eq(workCredits.workId, workId))) + 1;
    const [row] = await tx
      .insert(workCredits)
      .values({
        workId,
        agentId: agent.id,
        creditRoleId: role.id,
        creditedAs: input.creditedAs ?? null,
        position,
      })
      .returning({ id: workCredits.id });
    if (!row) throw new Error('insert credito fallito');
    const [created] = (await listCredits(tx, workId)).filter((c) => c.id === row.id);
    if (!created) throw new Error('credito non ritrovato');
    return created;
  });
}

export async function deleteCredit(db: Db, workId: string, creditId: string) {
  const deleted = await db
    .delete(workCredits)
    .where(and(eq(workCredits.id, creditId), eq(workCredits.workId, workId)))
    .returning({ id: workCredits.id });
  if (!deleted.length) throw notFound('Il credito', creditId);
}

// ---------- generi e strumenti (sostituzione completa) ----------

export async function setGenres(db: Db, workId: string, codes: string[]) {
  return db.transaction(async (tx) => {
    await assertWork(tx, workId);
    const unique = [...new Set(codes)];
    const ids = await Promise.all(unique.map((c) => resolveCode(tx, genres, c, 'Genere')));
    await tx.delete(workGenres).where(eq(workGenres.workId, workId));
    if (ids.length) await tx.insert(workGenres).values(ids.map((genreId) => ({ workId, genreId })));
    return (await getWork(tx, workId)).genres;
  });
}

export async function setInstruments(
  db: Db,
  workId: string,
  items: { instrument: string; count?: number | null | undefined; isSolo?: boolean | undefined }[],
) {
  return db.transaction(async (tx) => {
    await assertWork(tx, workId);
    const seen = new Set<string>();
    for (const i of items) {
      if (seen.has(i.instrument)) throw unprocessable(`Strumento ripetuto: ${i.instrument}`);
      seen.add(i.instrument);
    }
    const rows = await Promise.all(
      items.map(async (i) => ({
        workId,
        instrumentId: await resolveCode(tx, instruments, i.instrument, 'Strumento'),
        count: i.count ?? null,
        isSolo: i.isSolo ?? false,
      })),
    );
    await tx.delete(workInstruments).where(eq(workInstruments.workId, workId));
    if (rows.length) await tx.insert(workInstruments).values(rows);
    return (await getWork(tx, workId)).instruments;
  });
}
