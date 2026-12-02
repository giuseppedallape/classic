import { type SQL, sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

/** Lista di letterali per un CHECK `col IN (...)`. Solo costanti del codice, mai input utente. */
export function inList(col: AnyPgColumn, values: readonly string[]): SQL {
  for (const v of values) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(v)) throw new Error(`valore non ammesso in un CHECK: ${v}`);
  }
  return sql`${col} in (${sql.raw(values.map((v) => `'${v}'`).join(', '))})`;
}

// ---------- chiave e timestamp (SPEC §4.0) ----------

export const id = () => uuid('id').primaryKey().defaultRandom();

export const timestamps = () => ({
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ---------- provenienza (D-15) ----------

export const ORIGINS = ['MANUAL', 'IMPORTED'] as const;
export type Origin = (typeof ORIGINS)[number];

/**
 * `origin`, `source_id`, `locked`. La FK verso metadata.metadata_sources va passata dal chiamante
 * per evitare un import circolare tra schemi.
 */
export const provenance = (sourceRef: () => AnyPgColumn) => ({
  origin: text('origin', { enum: ORIGINS }).notNull().default('MANUAL'),
  sourceId: uuid('source_id').references(sourceRef, { onDelete: 'restrict' }),
  locked: boolean('locked').notNull().default(false),
});

export const provenanceChecks = (table: string, t: { origin: AnyPgColumn }) => [
  check(`${table}_origin_valid`, inList(t.origin, ORIGINS)),
];

// ---------- date parziali (D-12) ----------

const smallintCol = () => smallint('x');
const circaCol = () => boolean('x').notNull().default(false);

type PartialDateColumns<P extends string> = {
  [K in `${P}Year` | `${P}Month` | `${P}Day`]: ReturnType<typeof smallintCol>;
} & { [K in `${P}Circa`]: ReturnType<typeof circaCol> };

const snake = (s: string) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/**
 * Colonne `<p>_year`, `<p>_month`, `<p>_day`, `<p>_circa`.
 * Esempio: `partialDate('birth')` → birthYear/birth_year, …, birthCirca/birth_circa.
 */
export function partialDate<P extends string>(prefix: P): PartialDateColumns<P> {
  const p = snake(prefix);
  return {
    [`${prefix}Year`]: smallint(`${p}_year`),
    [`${prefix}Month`]: smallint(`${p}_month`),
    [`${prefix}Day`]: smallint(`${p}_day`),
    [`${prefix}Circa`]: boolean(`${p}_circa`).notNull().default(false),
  } as PartialDateColumns<P>;
}

type DateCols = { year: AnyPgColumn; month: AnyPgColumn; day: AnyPgColumn };

const dateCols = (t: Record<string, unknown>, prefix: string): DateCols => ({
  year: t[`${prefix}Year`] as AnyPgColumn,
  month: t[`${prefix}Month`] as AnyPgColumn,
  day: t[`${prefix}Day`] as AnyPgColumn,
});

/**
 * Validità di una data parziale: mese solo con l'anno, giorno solo con il mese, range validi,
 * giorni del mese corretti (anni bisestili compresi, calendario gregoriano prolettico).
 */
export function partialDateChecks(table: string, t: Record<string, unknown>, prefix: string) {
  const { year: y, month: m, day: d } = dateCols(t, prefix);
  const p = snake(prefix);
  return [
    check(
      `${table}_${p}_date_valid`,
      sql`
      (${m} is null or ${y} is not null)
      and (${d} is null or ${m} is not null)
      and (${y} is null or ${y} between 1 and 9999)
      and (${m} is null or ${m} between 1 and 12)
      and (${d} is null or ${d} between 1 and case
        when ${m} in (4, 6, 9, 11) then 30
        when ${m} = 2 then case
          when ${y} % 4 = 0 and (${y} % 100 <> 0 or ${y} % 400 = 0) then 29 else 28 end
        else 31 end)`,
    ),
  ];
}

/** L'inizio non è successivo alla fine; le parti mancanti si confrontano in modo permissivo. */
export function partialDateRangeCheck(
  table: string,
  t: Record<string, unknown>,
  begin: string,
  end: string,
) {
  const b = dateCols(t, begin);
  const e = dateCols(t, end);
  return check(
    `${table}_${snake(begin)}_before_${snake(end)}`,
    sql`
    ${b.year} is null or ${e.year} is null
    or (${b.year}, coalesce(${b.month}, 1), coalesce(${b.day}, 1))
       <= (${e.year}, coalesce(${e.month}, 12), coalesce(${e.day}, 31))`,
  );
}

// ---------- vocabolari (SPEC §4.0) ----------

export const vocabulary = () => ({
  id: id(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description'),
});

export const vocabularyChecks = (table: string, t: { code: AnyPgColumn }) => [
  check(`${table}_code_format`, sql`${t.code} ~ '^[A-Z][A-Z0-9_]*$'`),
];

// ---------- ricerca (D-16) ----------

/**
 * Indice trigram su `public.f_unaccent(lower(col))`. Le query devono usare la stessa espressione,
 * es. `public.f_unaccent(lower(title)) % public.f_unaccent(lower($1))`.
 */
export const trigramIndex = (name: string, col: AnyPgColumn) =>
  index(name).using('gin', sql`public.f_unaccent(lower(${col})) public.gin_trgm_ops`);
