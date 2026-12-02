import type { Db } from '@classic/database';
import { sql } from 'drizzle-orm';
import { containsUnaccent, fuzzyMatch, fuzzyScore } from '../../lib/search-sql.ts';

type Hit = {
  id: string;
  label: string;
  matched: string;
  score: number;
};

/**
 * Per ogni entità prende il miglior nome che corrisponde (titolo principale o alternativo;
 * nome o alias). Le corrispondenze per sottostringa valgono sempre almeno 0,5 così
 * "Traviata" trova "La traviata" anche se la similarità sull'intera stringa è bassa.
 */
const candidates = (col: ReturnType<typeof sql.raw>, q: string) => sql`
  ${fuzzyMatch(col, q)} or ${containsUnaccent(col, q)}`;

const score = (col: ReturnType<typeof sql.raw>, q: string) =>
  sql`greatest(${fuzzyScore(col, q)}, case when ${containsUnaccent(col, q)} then 0.5 else 0 end)`;

export async function search(db: Db, q: string, limit: number) {
  const name = sql.raw('name');
  const works = await db.execute<Hit>(sql`
    with names as (
      select w.id, w.title as label, w.title as name from catalog.works w
      union all
      select w.id, w.title, t.title from catalog.work_titles t join catalog.works w on w.id = t.work_id
    ), hits as (
      select id, label, name as matched, ${score(name, q)}::float8 as score
      from names where ${candidates(name, q)}
    )
    select distinct on (id) id, label, matched, score from hits order by id, score desc`);
  const agents = await db.execute<Hit>(sql`
    with names as (
      select a.id, a.name as label, a.name as name from people.agents a
      union all
      select a.id, a.name, x.alias from people.agent_aliases x join people.agents a on a.id = x.agent_id
    ), hits as (
      select id, label, name as matched, ${score(name, q)}::float8 as score
      from names where ${candidates(name, q)}
    )
    select distinct on (id) id, label, matched, score from hits order by id, score desc`);
  const releases = await db.execute<Hit>(sql`
    with names as (
      select r.id, r.title as label, r.title as name from discography.releases r
      union all
      select r.id, r.title, r.display_artist from discography.releases r where r.display_artist is not null
    ), hits as (
      select id, label, name as matched, ${score(name, q)}::float8 as score
      from names where ${candidates(name, q)}
    )
    select distinct on (id) id, label, matched, score from hits order by id, score desc`);
  const top = (rows: Hit[]) =>
    [...rows]
      .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))
      .slice(0, limit)
      .map((r) => ({ ...r, score: Math.round(r.score * 1000) / 1000 }));
  return { works: top(works), agents: top(agents), releases: top(releases) };
}
