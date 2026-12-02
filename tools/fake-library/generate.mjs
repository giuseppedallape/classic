#!/usr/bin/env node
// Genera la libreria musicale finta descritta in manifest.json.
// Requisiti: Node >= 20, ffmpeg, metaflac. Nessuna dipendenza npm.
//
// Uso: node generate.mjs [--out <dir>] [--jobs <n>] [--only <release-id>[,<id>…]]
//
// Ogni traccia è un breve tono (1 s, frequenza univoca) seguito da silenzio fino
// alla durata dichiarata: i file pesano poco, durate e dati tecnici sono realistici
// e l'audio di ogni traccia è distinguibile (audio_hash diverso).

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// ---------- argomenti ----------
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const outDir = path.resolve(opt('out', path.join(here, 'out')));
const jobs = Number(opt('jobs', Math.max(1, Math.floor(os.cpus().length / 2))));
const only = opt('only', null)?.split(',');

const manifest = JSON.parse(await fs.readFile(path.join(here, 'manifest.json'), 'utf8'));

// ---------- utility ----------
const run = (cmd, argv) =>
  new Promise((resolve, reject) => {
    const p = spawn(cmd, argv, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) =>
      code === 0 ? resolve(out) : reject(new Error(`${cmd} ${argv.join(' ')}\n${err}`)),
    );
  });

const parseDuration = (s) => {
  const [m, sec] = s.split(':').map(Number);
  return (m * 60 + sec) * 1000;
};

const hashInt = (s) => createHash('sha1').update(s).digest().readUInt32BE(0);

/** Frequenza del tono iniziale, stabile per (release, disco, traccia). */
const toneFreq = (key) => 220 + (hashInt(key) % 1500);

/** MBID finto e riconoscibile: prefisso fa4e, formato UUID v4. */
const fakeMbid = (key) => {
  const h = createHash('sha1').update(`fake-mbid:${key}`).digest('hex');
  return `fa4e${h.slice(4, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const sanitize = (s) =>
  s
    .replace(/:\s*/g, ' - ')
    .replace(/[\\/*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const EXT = { flac: 'flac', mp3: 'mp3', alac: 'm4a', vorbis: 'ogg' };

const fileName = (pattern, { disc, track, title }) =>
  sanitize(
    pattern
      .replace('{track:02}', String(track).padStart(2, '0'))
      .replace('{disc}', String(disc))
      .replace('{title}', title ?? ''),
  );

const sha256 = (file) =>
  new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(file)
      .on('data', (d) => h.update(d))
      .on('end', () => resolve(h.digest('hex')))
      .on('error', reject);
  });

async function pool(items, n, fn) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (queue.length) await fn(queue.shift());
    }),
  );
}

// ---------- audio ----------
function codecArgs({ codec, bit_depth: bits }) {
  switch (codec) {
    case 'flac':
      return bits === 24
        ? ['-c:a', 'flac', '-sample_fmt', 's32', '-bits_per_raw_sample', '24']
        : ['-c:a', 'flac', '-sample_fmt', 's16'];
    case 'mp3':
      return ['-c:a', 'libmp3lame', '-q:a', '9', '-id3v2_version', '4', '-write_id3v1', '0'];
    case 'alac':
      return bits === 24
        ? [
            '-c:a',
            'alac',
            '-sample_fmt',
            's32p',
            '-bits_per_raw_sample',
            '24',
            '-movflags',
            'use_metadata_tags',
          ]
        : ['-c:a', 'alac', '-sample_fmt', 's16p', '-movflags', 'use_metadata_tags'];
    case 'vorbis':
      return ['-c:a', 'libvorbis', '-q:a', '0'];
    case 'wav':
      return ['-c:a', 'pcm_s16le'];
    default:
      throw new Error(`codec sconosciuto: ${codec}`);
  }
}

async function genAudio(out, fmt, durationMs, freq, metadataArgs = []) {
  const d = durationMs / 1000;
  await run('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=${freq}:sample_rate=${fmt.sample_rate}:duration=1`,
    '-af',
    `volume=0.25,apad=whole_dur=${d}`,
    '-ac',
    String(fmt.channels),
    '-ar',
    String(fmt.sample_rate),
    '-map_metadata',
    '-1',
    '-fflags',
    '+bitexact',
    '-flags:a',
    '+bitexact',
    ...codecArgs(fmt),
    ...metadataArgs,
    out,
  ]);
}

// ---------- tag ----------
const FFMPEG_KEYS = {
  TITLE: 'title',
  ARTIST: 'artist',
  ALBUM: 'album',
  ALBUMARTIST: 'album_artist',
  COMPOSER: 'composer',
  DATE: 'date',
  GENRE: 'genre',
  COMMENT: 'comment',
};
const MP3_KEYS = {
  ...FFMPEG_KEYS,
  CONDUCTOR: 'TPE3',
  LABEL: 'publisher',
  LYRICIST: 'TEXT',
  MUSICBRAINZ_ALBUMID: 'MusicBrainz Album Id',
  MUSICBRAINZ_RELEASEGROUPID: 'MusicBrainz Release Group Id',
  MUSICBRAINZ_RELEASETRACKID: 'MusicBrainz Release Track Id',
  MUSICBRAINZ_TRACKID: 'MusicBrainz Track Id',
  MUSICBRAINZ_WORKID: 'MusicBrainz Work Id',
};

/** Tag → argomenti -metadata per i contenitori non FLAC (valori multipli uniti da "; "). */
function ffmpegMetadataArgs(tags, codec) {
  const t = { ...tags };
  const res = [];
  const push = (k, v) => res.push('-metadata', `${k}=${Array.isArray(v) ? v.join('; ') : v}`);
  if (t.TRACKNUMBER)
    push('track', t.TRACKTOTAL ? `${t.TRACKNUMBER}/${t.TRACKTOTAL}` : t.TRACKNUMBER);
  if (t.DISCNUMBER) push('disc', t.DISCTOTAL ? `${t.DISCNUMBER}/${t.DISCTOTAL}` : t.DISCNUMBER);
  for (const k of ['TRACKNUMBER', 'TRACKTOTAL', 'DISCNUMBER', 'DISCTOTAL']) delete t[k];
  const map = codec === 'mp3' ? MP3_KEYS : FFMPEG_KEYS;
  for (const [k, v] of Object.entries(t)) push(map[k] ?? k, v);
  return res;
}

/** Tag Vorbis per FLAC via metaflac (supporta valori ripetuti). */
async function writeFlacTags(file, tags, picture) {
  const lines = [];
  for (const [k, v] of Object.entries(tags)) for (const x of [v].flat()) lines.push(`${k}=${x}`);
  const tmp = `${file}.tags.txt`;
  await fs.writeFile(tmp, `${lines.join('\n')}\n`);
  const argv = ['--remove-all-tags', `--import-tags-from=${tmp}`];
  if (picture) argv.push(`--import-picture-from=3|image/jpeg|||${picture}`);
  await run('metaflac', [...argv, file]);
  await fs.rm(tmp);
}

async function genCover(file, color) {
  await run('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `color=c=${color}:s=500x500`,
    '-frames:v',
    '1',
    file,
  ]);
}

// ---------- risoluzione del manifest ----------
const byId = Object.fromEntries(manifest.releases.map((r) => [r.id, r]));

/** Espande una release in una lista piatta di tracce con tag e attese. */
function resolveTracks(rel) {
  let discs = rel.discs;
  let albumTags = rel.album_tags ?? {};
  let freqKey = rel.id;
  let pick = null;
  let trackTotalOverride = null;
  if (rel.copy_tracks_from) {
    const src = byId[rel.copy_tracks_from.release];
    discs = src.discs;
    albumTags = src.album_tags ?? {};
    freqKey = src.id;
    pick = { disc: rel.copy_tracks_from.disc, tracks: new Set(rel.copy_tracks_from.tracks) };
    trackTotalOverride = rel.copy_tracks_from.track_total;
  }
  const autoTags = rel.auto_tags !== false;
  const out = [];
  discs.forEach((disc, di) => {
    const d = di + 1;
    disc.tracks.forEach((tr, ti) => {
      const t = ti + 1;
      if (pick && (pick.disc !== d || !pick.tracks.has(t))) return;
      let tags = {};
      if (autoTags) {
        tags = { ...albumTags };
        if (tr.title) tags.TITLE = tr.title;
        tags.TRACKNUMBER = String(t);
        tags.TRACKTOTAL = String(trackTotalOverride ?? disc.tracks.length);
        tags.DISCNUMBER = String(d);
        tags.DISCTOTAL = String(discs.length);
        Object.assign(tags, tr.tags ?? {});
        if (rel.fake_mbids) {
          tags.MUSICBRAINZ_ALBUMID = fakeMbid(`${rel.mbid_key}:release`);
          tags.MUSICBRAINZ_RELEASEGROUPID = fakeMbid(`${rel.mbid_key}:release-group`);
          if (rel.fake_mbids === true) {
            tags.MUSICBRAINZ_RELEASETRACKID = fakeMbid(`${rel.mbid_key}:track:${d}:${t}`);
            tags.MUSICBRAINZ_TRACKID = fakeMbid(`${rel.mbid_key}:recording:${d}:${t}`);
            if (tr.expect?.work) tags.MUSICBRAINZ_WORKID = fakeMbid(`work:${tr.expect.work}`);
          }
        }
      } else {
        tags = { ...(tr.tags ?? {}) };
      }
      out.push({
        disc: d,
        track: t,
        title: tr.title,
        filenameOverride: tr.filename,
        durationMs: parseDuration(tr.duration),
        freq: toneFreq(`${freqKey}|${d}|${t}`),
        tags,
        expect: tr.expect ?? null,
      });
    });
  });
  return out;
}

// ---------- generazione ----------
const index = { generated_at: null, ffmpeg: null, files: [], extras: [] };
const generatedPath = new Map(); // "release|disc|track" -> percorso relativo

async function buildRelease(rel) {
  const dir = path.join(outDir, rel.folder);
  await fs.mkdir(dir, { recursive: true });
  const fmt = rel;
  const tracks = resolveTracks(rel);

  let coverPath = null;
  if (rel.cover) {
    coverPath = path.join(dir, rel.cover.file);
    await genCover(coverPath, rel.cover.color);
  }

  if (rel.single_file) return buildSingleFile(rel, dir, tracks);

  await pool(tracks, jobs, async (t) => {
    const name = t.filenameOverride ?? `${fileName(rel.filename, t)}.${EXT[rel.codec]}`;
    const file = path.join(dir, name);
    if (rel.codec === 'flac') {
      await genAudio(file, fmt, t.durationMs, t.freq);
      if (Object.keys(t.tags).length || rel.cover?.embed)
        await writeFlacTags(file, t.tags, rel.cover?.embed ? coverPath : null);
    } else {
      await genAudio(file, fmt, t.durationMs, t.freq, ffmpegMetadataArgs(t.tags, rel.codec));
    }
    const rel_path = path.relative(outDir, file);
    generatedPath.set(`${rel.id}|${t.disc}|${t.track}`, rel_path);
    index.files.push({
      path: rel_path,
      release: rel.id,
      same_release_as: rel.same_release_as ?? null,
      disc: t.disc,
      track: t.track,
      codec: rel.codec,
      sample_rate: rel.sample_rate,
      bit_depth: rel.bit_depth ?? null,
      channels: rel.channels,
      duration_ms: t.durationMs,
      tone_hz: t.freq,
      tags: t.tags,
      expect: t.expect,
    });
  });
}

async function buildSingleFile(rel, dir, tracks) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fake-library-'));
  try {
    const wavFmt = { ...rel, codec: 'wav' };
    const segs = tracks.map((t, i) => ({
      ...t,
      wav: path.join(tmpDir, `${String(i).padStart(3, '0')}.wav`),
    }));
    await pool(segs, jobs, (s) => genAudio(s.wav, wavFmt, s.durationMs, s.freq));
    const list = path.join(tmpDir, 'list.txt');
    await fs.writeFile(list, segs.map((s) => `file '${s.wav}'`).join('\n'));
    const file = path.join(dir, rel.single_file.name);
    await run('ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      list,
      '-map_metadata',
      '-1',
      '-fflags',
      '+bitexact',
      '-flags:a',
      '+bitexact',
      ...codecArgs(rel),
      file,
    ]);
    await writeFlacTags(file, rel.album_tags ?? {}, null);

    // cue sheet
    const ts = (ms) => {
      const totalFrames = Math.round((ms / 1000) * 75);
      const mm = Math.floor(totalFrames / 75 / 60);
      const ss = Math.floor(totalFrames / 75) % 60;
      const ff = totalFrames % 75;
      return [mm, ss, ff].map((n) => String(n).padStart(2, '0')).join(':');
    };
    const a = rel.album_tags ?? {};
    const cue = [
      `REM GENRE "${a.GENRE ?? ''}"`,
      `REM DATE ${a.DATE ?? ''}`,
      `PERFORMER "${rel.cue_performer ?? a.ARTIST ?? ''}"`,
      `TITLE "${a.ALBUM ?? ''}"`,
      `FILE "${rel.single_file.name}" WAVE`,
    ];
    let start = 0;
    const rel_path = path.relative(outDir, file);
    const cueRel = path.relative(outDir, path.join(dir, rel.single_file.cue));
    for (const t of tracks) {
      cue.push(
        `  TRACK ${String(t.track).padStart(2, '0')} AUDIO`,
        `    TITLE "${t.title}"`,
        `    PERFORMER "${rel.cue_performer ?? ''}"`,
        `    INDEX 01 ${ts(start)}`,
      );
      index.files.push({
        path: rel_path,
        cue: cueRel,
        release: rel.id,
        disc: t.disc,
        track: t.track,
        codec: rel.codec,
        sample_rate: rel.sample_rate,
        bit_depth: rel.bit_depth ?? null,
        channels: rel.channels,
        start_ms: start,
        end_ms: start + t.durationMs,
        duration_ms: t.durationMs,
        tone_hz: t.freq,
        tags: { TITLE: t.title },
        expect: t.expect,
      });
      start += t.durationMs;
    }
    await fs.writeFile(path.join(dir, rel.single_file.cue), `${cue.join('\r\n')}\r\n`);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

function prng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s & 0xff;
  };
}

async function buildExtra(x) {
  const to = path.join(outDir, x.to);
  await fs.mkdir(path.dirname(to), { recursive: true });
  const src =
    x.from &&
    path.join(outDir, generatedPath.get(`${x.from.release}|${x.from.disc}|${x.from.track}`) ?? '');
  if (x.from && !generatedPath.has(`${x.from.release}|${x.from.disc}|${x.from.track}`)) {
    console.warn(`  salto extra "${x.to}": la sorgente non è stata generata`);
    return;
  }
  switch (x.type) {
    case 'copy':
      await fs.copyFile(src, to);
      break;
    case 'retag': {
      await fs.copyFile(src, to);
      const argv = [];
      for (const [k, v] of Object.entries(x.set_tags))
        argv.push(`--remove-tag=${k}`, `--set-tag=${k}=${v}`);
      await run('metaflac', [...argv, to]);
      break;
    }
    case 'truncate': {
      const buf = await fs.readFile(src);
      await fs.writeFile(to, buf.subarray(0, Math.floor(buf.length / 2)));
      break;
    }
    case 'random': {
      const next = prng(hashInt(x.to));
      await fs.writeFile(to, Buffer.from(Array.from({ length: x.size }, next)));
      break;
    }
    case 'empty':
      await fs.writeFile(to, '');
      break;
    case 'text':
      await fs.writeFile(to, x.content);
      break;
    default:
      throw new Error(`extra sconosciuto: ${x.type}`);
  }
  index.extras.push({
    type: x.type,
    path: x.to,
    from: x.from ? generatedPath.get(`${x.from.release}|${x.from.disc}|${x.from.track}`) : null,
    scenario: x.scenario,
  });
}

// ---------- main ----------
// Per sicurezza svuota solo una cartella generata da questo script (o vuota/inesistente).
try {
  const entries = await fs.readdir(outDir);
  if (entries.length && !entries.includes('_index.json')) {
    console.error(
      `${outDir} non è vuota e non contiene _index.json: mi fermo per non cancellare file non miei.`,
    );
    process.exit(1);
  }
  await fs.rm(outDir, { recursive: true, force: true });
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}
await fs.mkdir(outDir, { recursive: true });

index.ffmpeg = (await run('ffmpeg', ['-version'])).split('\n')[0];
const releases = manifest.releases.filter((r) => !only || only.includes(r.id));
const started = Date.now();
for (const rel of releases) {
  process.stdout.write(`• ${rel.id} … `);
  await buildRelease(rel);
  console.log('ok');
}
if (!only) for (const x of manifest.extras) await buildExtra(x);

// sha256 dei file generati (utile ai test dello scanner)
const shas = new Map();
for (const f of [...index.files, ...index.extras]) {
  if (!shas.has(f.path)) shas.set(f.path, await sha256(path.join(outDir, f.path)));
  f.sha256 = shas.get(f.path);
}
index.files.sort((a, b) => a.path.localeCompare(b.path) || a.track - b.track);
index.generated_at = new Date().toISOString();
await fs.writeFile(path.join(outDir, '_index.json'), `${JSON.stringify(index, null, 2)}\n`);

console.log(
  `\nGenerati ${new Set(index.files.map((f) => f.path)).size} file audio + ${index.extras.length} extra in ${outDir} (${((Date.now() - started) / 1000).toFixed(1)} s)`,
);
