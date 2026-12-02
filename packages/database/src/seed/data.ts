// Vocabolari di sistema. Il seed ne è il proprietario: a ogni esecuzione nome e descrizione
// vengono riallineati a questi valori. Si aggiungono voci, non si rinominano i codici.

export const METADATA_SOURCES = [
  { code: 'MUSICBRAINZ', name: 'MusicBrainz', baseUrl: 'https://musicbrainz.org' },
  { code: 'WIKIDATA', name: 'Wikidata', baseUrl: 'https://www.wikidata.org' },
  { code: 'OPEN_OPUS', name: 'Open Opus', baseUrl: 'https://openopus.org' },
  { code: 'MANUAL', name: 'Inserimento manuale', baseUrl: null },
  { code: 'INTERNAL', name: 'Interno', baseUrl: null },
] as const;

type Applies = { work?: true; performance?: true; release?: true };
const role = (code: string, name: string, applies: Applies, description: string | null = null) => ({
  code,
  name,
  description,
  appliesToWork: applies.work ?? false,
  appliesToPerformance: applies.performance ?? false,
  appliesToRelease: applies.release ?? false,
});

export const CREDIT_ROLES = [
  // composizione
  role('COMPOSER', 'Compositore', { work: true }),
  role('LIBRETTIST', 'Librettista', { work: true }),
  role('LYRICIST', 'Autore del testo', { work: true }, 'Poeta o autore dei versi messi in musica'),
  role('ARRANGER', 'Arrangiatore', { work: true, performance: true }),
  role('ORCHESTRATOR', 'Orchestratore', { work: true }),
  role('TRANSLATOR', 'Traduttore', { work: true, release: true }),
  role(
    'EDITOR',
    'Curatore',
    { work: true },
    'Curatore di un’edizione critica o di un completamento',
  ),
  // esecuzione
  role('CONDUCTOR', 'Direttore', { performance: true }),
  role('CHORUS_MASTER', 'Maestro del coro', { performance: true }),
  role('CONCERTMASTER', 'Primo violino', { performance: true }),
  role('ORCHESTRA', 'Orchestra', { performance: true }),
  role('CHOIR', 'Coro', { performance: true }),
  role('ENSEMBLE', 'Ensemble', { performance: true }),
  role('SOLOIST', 'Solista', { performance: true }),
  role('PERFORMER', 'Interprete', { performance: true }),
  role('ACCOMPANIST', 'Accompagnatore', { performance: true }),
  // produzione: valgono per la registrazione e per la pubblicazione
  role('PRODUCER', 'Produttore', { performance: true, release: true }),
  role('RECORDING_ENGINEER', 'Tecnico del suono', { performance: true, release: true }),
  role('MIXING_ENGINEER', 'Tecnico di missaggio', { performance: true, release: true }),
  role('MASTERING_ENGINEER', 'Tecnico di mastering', { release: true }),
  role('REMASTERING_ENGINEER', 'Tecnico di rimasterizzazione', { release: true }),
  // pubblicazione
  role('LINER_NOTES', 'Note di copertina', { release: true }),
  role('DESIGNER', 'Grafica', { release: true }),
  role('PHOTOGRAPHER', 'Fotografo', { release: true }),
  // jolly
  role('OTHER', 'Altro', { work: true, performance: true, release: true }),
];
