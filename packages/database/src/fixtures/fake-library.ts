// Carica nel database i dati di dominio della libreria finta (tools/fake-library/manifest.json):
// le works con parti, titoli, cataloghi e personaggi; le release del catalogo con supporti,
// tracce, etichette, performance e cast; il possesso. È l'oracolo dei test e il dataset demo.

import { readFileSync } from 'node:fs';
import { catalogueSortKey } from '@classic/shared';
import { eq } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { Db } from '../client.ts';
import {
  agents,
  catalogues,
  creditRoles,
  dramaticRoles,
  ensembles,
  labels,
  libraryReleases,
  musicalKeys,
  performanceCast,
  performanceCredits,
  performances,
  persons,
  recordings,
  recordingWorks,
  releaseLabels,
  releaseMedia,
  releases,
  releaseTracks,
  releaseTrackWorks,
  voiceTypes,
  workCatalogueNumbers,
  workCredits,
  workParts,
  workPartTypes,
  works,
  workTitles,
  workTypes,
} from '../schema/index.ts';

// ---------- tipi del manifest (solo i campi usati qui) ----------

interface ManifestPart {
  key: string;
  type: string;
  title: string;
  children?: ManifestPart[];
}
interface ManifestWork {
  composer: string;
  librettist?: string;
  lyricist?: string;
  title: string;
  popular_titles?: string[];
  type: string;
  key?: string;
  catalogue?: { catalogue: string; number: string }[];
  roles?: { name: string; voice: string }[];
  parts?: ManifestPart[];
  parts_generated?: string;
}
interface ManifestTrack {
  title?: string;
  duration: string;
  expect?: { work: string; parts: string[] } | null;
}
interface ManifestPerformance {
  type: 'STUDIO' | 'LIVE' | 'BROADCAST' | 'REHEARSAL' | 'UNKNOWN';
  date?: string;
  venue?: string;
  credits: { role: string; name: string; kind: 'PERSON' | 'ENSEMBLE' }[];
  cast?: Record<string, string>;
}
interface ManifestRelease {
  id: string;
  same_release_as?: string;
  album_tags?: Record<string, string | string[]>;
  catalog?: {
    in_catalog?: boolean;
    title?: string;
    ownership?: 'PHYSICAL' | 'DIGITAL_PURCHASE' | 'RIP' | 'OTHER';
    performance?: ManifestPerformance;
  };
  discs: { tracks: ManifestTrack[] }[];
}
export interface FakeLibraryManifest {
  works: Record<string, ManifestWork>;
  releases: ManifestRelease[];
}

export const FAKE_LIBRARY_MANIFEST_PATH = new URL(
  '../../../../tools/fake-library/manifest.json',
  import.meta.url,
);

export function readFakeLibraryManifest(): FakeLibraryManifest {
  return JSON.parse(readFileSync(FAKE_LIBRARY_MANIFEST_PATH, 'utf8')) as FakeLibraryManifest;
}

// ---------- utility ----------

const parseDuration = (s: string) => {
  const [m, sec] = s.split(':').map(Number);
  return ((m ?? 0) * 60 + (sec ?? 0)) * 1000;
};

/** "2004-01-23" | "2004-01" | "2004" → colonne di data parziale con il prefisso dato. */
function partialDate<P extends string>(prefix: P, value: string | undefined) {
  const [y, m, d] = (value ?? '').split('-').map((x) => (x ? Number(x) : undefined));
  return {
    [`${prefix}Year`]: y ?? null,
    [`${prefix}Month`]: m ?? null,
    [`${prefix}Day`]: d ?? null,
  } as Record<`${P}Year` | `${P}Month` | `${P}Day`, number | null>;
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Le parti generate delle Variazioni Goldberg: aria, var1…var30, aria-da-capo. */
const goldbergParts = (): ManifestPart[] => [
  { key: 'aria', type: 'THEME', title: 'Aria' },
  ...Array.from({ length: 30 }, (_, i) => ({
    key: `var${i + 1}`,
    type: 'VARIATION',
    title: `Variatio ${i + 1}`,
  })),
  { key: 'aria-da-capo', type: 'THEME', title: 'Aria da capo' },
];

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

type VocabularyTable = PgTable & { id: AnyPgColumn; code: AnyPgColumn };

const byCode = async (tx: Tx, table: VocabularyTable) => {
  const rows = (await tx.select({ id: table.id, code: table.code }).from(table as never)) as {
    id: string;
    code: string;
  }[];
  return new Map(rows.map((r) => [r.code, r.id]));
};

const need = <T>(map: Map<string, T>, key: string, what: string): T => {
  const v = map.get(key);
  if (v === undefined) throw new Error(`${what} sconosciuto nel manifest: ${key}`);
  return v;
};

export interface LoadedWork {
  id: string;
  parts: Map<string, string>;
  roles: Map<string, string>;
}

export interface FakeLibraryIds {
  works: Map<string, LoadedWork>;
  /** id del manifest → id della release (solo quelle presenti nel catalogo). */
  releases: Map<string, string>;
  agents: Map<string, string>;
}

// ---------- caricamento ----------

/** Carica i dati di dominio della libreria finta in un'unica transazione. Non idempotente. */
export async function loadFakeLibrary(
  db: Db,
  manifest: FakeLibraryManifest = readFakeLibraryManifest(),
): Promise<FakeLibraryIds> {
  return db.transaction(async (tx) => {
    const role = await byCode(tx, creditRoles);
    const workType = await byCode(tx, workTypes);
    const partType = await byCode(tx, workPartTypes);
    const keyOf = await byCode(tx, musicalKeys);
    const voice = await byCode(tx, voiceTypes);
    const catalogue = await byCode(tx, catalogues);

    // agenti, creati al primo uso
    const agentIds = new Map<string, string>();
    const agent = async (name: string, kind: 'PERSON' | 'ENSEMBLE' = 'PERSON') => {
      const known = agentIds.get(name);
      if (known) return known;
      const [a] = await tx
        .insert(agents)
        .values({ agentKind: kind, name, sortName: name })
        .returning({ id: agents.id });
      if (!a) throw new Error('insert agente fallito');
      if (kind === 'PERSON') await tx.insert(persons).values({ agentId: a.id });
      else
        await tx
          .insert(ensembles)
          .values({ agentId: a.id, ensembleKind: /^coro/i.test(name) ? 'CHOIR' : 'ORCHESTRA' });
      agentIds.set(name, a.id);
      return a.id;
    };

    // works
    const workIds = new Map<string, LoadedWork>();
    for (const [key, w] of Object.entries(manifest.works)) {
      const [row] = await tx
        .insert(works)
        .values({
          title: w.title,
          workTypeId: need(workType, w.type, 'tipo di work'),
          keyId: w.key ? need(keyOf, w.key, 'tonalità') : null,
        })
        .returning({ id: works.id });
      if (!row) throw new Error('insert work fallito');
      const loaded: LoadedWork = { id: row.id, parts: new Map(), roles: new Map() };
      workIds.set(key, loaded);

      const credits: [string | undefined, string][] = [
        [w.composer, 'COMPOSER'],
        [w.librettist, 'LIBRETTIST'],
        [w.lyricist, 'LYRICIST'],
      ];
      let position = 1;
      for (const [name, code] of credits) {
        if (!name) continue;
        await tx.insert(workCredits).values({
          workId: row.id,
          agentId: await agent(name),
          creditRoleId: need(role, code, 'ruolo'),
          position: position++,
        });
      }

      for (const title of w.popular_titles ?? []) {
        await tx.insert(workTitles).values({ workId: row.id, title, titleType: 'POPULAR' });
      }

      for (const [i, c] of (w.catalogue ?? []).entries()) {
        await tx.insert(workCatalogueNumbers).values({
          workId: row.id,
          catalogueId: need(catalogue, c.catalogue, 'catalogo'),
          number: c.number,
          numberSort: catalogueSortKey(c.number),
          isPrimary: i === 0,
        });
      }

      const insertParts = async (parts: ManifestPart[], parentId: string | null) => {
        for (const [i, p] of parts.entries()) {
          const [part] = await tx
            .insert(workParts)
            .values({
              workId: row.id,
              parentId,
              partTypeId: need(partType, p.type, 'tipo di parte'),
              title: p.title,
              position: i + 1,
            })
            .returning({ id: workParts.id });
          if (!part) throw new Error('insert parte fallito');
          loaded.parts.set(p.key, part.id);
          if (p.children) await insertParts(p.children, part.id);
        }
      };
      await insertParts(w.parts_generated ? goldbergParts() : (w.parts ?? []), null);

      for (const [i, r] of (w.roles ?? []).entries()) {
        const [dr] = await tx
          .insert(dramaticRoles)
          .values({
            workId: row.id,
            name: r.name,
            voiceTypeId: need(voice, r.voice, 'registro vocale'),
            position: i + 1,
          })
          .returning({ id: dramaticRoles.id });
        if (dr) loaded.roles.set(r.name, dr.id);
      }
    }

    // D-20: collega i cataloghi ai compositori presenti
    for (const c of await tx.select().from(catalogues)) {
      const id = c.composerName ? agentIds.get(c.composerName) : undefined;
      if (id) await tx.update(catalogues).set({ agentId: id }).where(eq(catalogues.id, c.id));
    }

    // release del catalogo
    const labelIds = new Map<string, string>();
    const releaseIds = new Map<string, string>();
    for (const rel of manifest.releases) {
      if (rel.same_release_as || rel.catalog?.in_catalog === false) continue;
      const tags = rel.album_tags ?? {};
      const [r] = await tx
        .insert(releases)
        .values({
          title: rel.catalog?.title ?? first(tags.ALBUM) ?? rel.id,
          displayArtist: first(tags.ALBUMARTIST) ?? first(tags.ARTIST) ?? null,
          ...partialDate('release', first(tags.DATE)),
          country: first(tags.RELEASECOUNTRY) ?? null,
          barcode: first(tags.BARCODE) ?? null,
        })
        .returning({ id: releases.id });
      if (!r) throw new Error('insert release fallito');
      releaseIds.set(rel.id, r.id);

      const labelName = first(tags.LABEL);
      if (labelName || tags.CATALOGNUMBER) {
        let labelId: string | null = null;
        if (labelName) {
          labelId = labelIds.get(labelName) ?? null;
          if (!labelId) {
            const [l] = await tx
              .insert(labels)
              .values({ name: labelName, sortName: labelName })
              .returning({ id: labels.id });
            labelId = l?.id ?? null;
            if (labelId) labelIds.set(labelName, labelId);
          }
        }
        await tx
          .insert(releaseLabels)
          .values({ releaseId: r.id, labelId, catalogNumber: first(tags.CATALOGNUMBER) ?? null });
      }

      // una performance per work, con crediti e cast
      const perf = rel.catalog?.performance;
      const performanceByWork = new Map<string, string>();
      if (perf) {
        const workKeys = new Set(
          rel.discs.flatMap((d) => d.tracks.map((t) => t.expect?.work)).filter(Boolean),
        );
        for (const wk of workKeys as Set<string>) {
          const w = need(workIds, wk, 'work');
          const [p] = await tx
            .insert(performances)
            .values({
              workId: w.id,
              performanceType: perf.type,
              venue: perf.venue ?? null,
              ...partialDate('dateBegin', perf.date),
            })
            .returning({ id: performances.id });
          if (!p) throw new Error('insert performance fallito');
          performanceByWork.set(wk, p.id);
          for (const [i, c] of perf.credits.entries()) {
            await tx.insert(performanceCredits).values({
              performanceId: p.id,
              agentId: await agent(c.name, c.kind),
              creditRoleId: need(role, c.role, 'ruolo'),
              position: i + 1,
            });
          }
          for (const [i, [roleName, singer]] of Object.entries(perf.cast ?? {}).entries()) {
            await tx.insert(performanceCast).values({
              performanceId: p.id,
              workId: w.id,
              dramaticRoleId: need(w.roles, roleName, 'personaggio'),
              agentId: await agent(singer),
              position: i + 1,
            });
          }
        }
      }

      for (const [di, disc] of rel.discs.entries()) {
        const [medium] = await tx
          .insert(releaseMedia)
          .values({ releaseId: r.id, position: di + 1, format: 'CD' })
          .returning({ id: releaseMedia.id });
        if (!medium) throw new Error('insert supporto fallito');
        for (const [ti, track] of disc.tracks.entries()) {
          const durationMs = parseDuration(track.duration);
          const exp = track.expect;
          const w = exp ? need(workIds, exp.work, 'work') : null;
          const mapping = (exp?.parts.length ? exp.parts : [null]).map((pk, i) => ({
            workId: w?.id as string,
            workPartId: pk === null ? null : need(w?.parts ?? new Map(), pk, 'parte'),
            position: i + 1,
          }));

          let recordingId: string | null = null;
          if (perf && exp) {
            const [rec] = await tx
              .insert(recordings)
              .values({
                performanceId: performanceByWork.get(exp.work) ?? null,
                title: track.title ?? `Traccia ${ti + 1}`,
                durationMs,
              })
              .returning({ id: recordings.id });
            recordingId = rec?.id ?? null;
            if (recordingId) {
              await tx
                .insert(recordingWorks)
                .values(mapping.map((m) => ({ ...m, recordingId: recordingId as string })));
            }
          }

          const [rt] = await tx
            .insert(releaseTracks)
            .values({
              releaseMediumId: medium.id,
              position: ti + 1,
              number: String(ti + 1),
              title: track.title ?? null,
              durationMs,
              recordingId,
            })
            .returning({ id: releaseTracks.id });
          if (rt && w && !recordingId) {
            await tx
              .insert(releaseTrackWorks)
              .values(mapping.map((m) => ({ ...m, releaseTrackId: rt.id })));
          }
        }
      }

      await tx
        .insert(libraryReleases)
        .values({ releaseId: r.id, ownershipType: rel.catalog?.ownership ?? 'OTHER' });
    }

    return { works: workIds, releases: releaseIds, agents: agentIds };
  });
}
