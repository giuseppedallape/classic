import { type SQL, sql } from 'drizzle-orm';

const norm = (x: unknown) => sql`public.f_unaccent(lower(${x}))`;

/** `col` contiene `q`, ignorando accenti e maiuscole (indice trigram). */
export const containsUnaccent = (col: unknown, q: string): SQL => {
  const escaped = q.replace(/[\\%_]/g, (c) => `\\${c}`);
  return sql`${norm(col)} like '%' || ${norm(escaped)} || '%'`;
};

/** `q` somiglia a `col` o a una sua parola (operatori trigram, indice GIN). */
export const fuzzyMatch = (col: unknown, q: string): SQL =>
  sql`(${norm(col)} % ${norm(q)} or ${norm(q)} <% ${norm(col)})`;

/** Punteggio 0–1 per ordinare i risultati. */
export const fuzzyScore = (col: unknown, q: string): SQL<number> =>
  sql<number>`greatest(similarity(${norm(col)}, ${norm(q)}), word_similarity(${norm(q)}, ${norm(col)}))`;
