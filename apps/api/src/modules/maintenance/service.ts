import type { Db } from '@classic/database';
import { sql } from 'drizzle-orm';

export const ORPHAN_TYPES = [
  'works',
  'performances',
  'recordings',
  'releases',
  'releaseGroups',
  'labels',
  'agents',
] as const;
export type OrphanType = (typeof ORPHAN_TYPES)[number];

/**
 * Ciò che è raggiungibile dalla libreria (D-06). Tutto il resto è "orfano": esiste nel catalogo
 * canonico ma non in quello personale. Gli orfani si elencano e basta: cancellare è un'azione
 * esplicita dell'utente.
 */
const REACHABLE = sql`
  owned_releases as (select release_id as id from library.library_releases),
  owned_tracks as (
    select t.* from discography.release_tracks t
    join discography.release_media m on m.id = t.release_medium_id
    where m.release_id in (select id from owned_releases)),
  r_recordings as (select distinct recording_id as id from owned_tracks where recording_id is not null),
  r_performances as (
    select distinct performance_id as id from discography.recordings
    where id in (select id from r_recordings) and performance_id is not null),
  r_works as (select work_id as id from library.owned_works),
  r_agents as (
    select agent_id as id from catalog.work_credits where work_id in (select id from r_works)
    union select agent_id from discography.performance_credits where performance_id in (select id from r_performances)
    union select agent_id from discography.performance_cast where performance_id in (select id from r_performances)
    union select agent_id from discography.recording_credits where recording_id in (select id from r_recordings)
    union select agent_id from discography.release_credits where release_id in (select id from owned_releases))`;

const QUERIES: Record<OrphanType, ReturnType<typeof sql>> = {
  works: sql`select id, title as label from catalog.works where id not in (select id from r_works)`,
  performances: sql`
    select p.id, w.title || coalesce(' (' || p.date_begin_year || ')', '') as label
    from discography.performances p join catalog.works w on w.id = p.work_id
    where p.id not in (select id from r_performances)`,
  recordings: sql`select id, title as label from discography.recordings where id not in (select id from r_recordings)`,
  releases: sql`select id, title as label from discography.releases where id not in (select id from owned_releases)`,
  releaseGroups: sql`
    select id, title as label from discography.release_groups
    where id not in (select release_group_id from discography.releases
                     where id in (select id from owned_releases) and release_group_id is not null)`,
  labels: sql`
    select id, name as label from discography.labels
    where id not in (select label_id from discography.release_labels
                     where release_id in (select id from owned_releases) and label_id is not null)`,
  agents: sql`select id, name as label from people.agents where id not in (select id from r_agents)`,
};

export async function findOrphans(db: Db, types: readonly OrphanType[], limit: number) {
  const result: Record<string, { total: number; items: { id: string; label: string }[] }> = {};
  for (const type of types) {
    const rows = await db.execute<{ id: string; label: string; total: number }>(sql`
      with ${REACHABLE}, orphans as (${QUERIES[type]})
      select id, label, (count(*) over ())::int as total from orphans order by label, id limit ${limit}`);
    result[type] = {
      total: rows[0]?.total ?? 0,
      items: rows.map(({ id, label }) => ({ id, label })),
    };
  }
  return result;
}
