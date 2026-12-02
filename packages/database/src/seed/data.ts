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

// ---------- catalog ----------

type Voc = { code: string; name: string; description?: string | null };
const v = (code: string, name: string, description: string | null = null): Voc => ({
  code,
  name,
  description,
});

export const WORK_TYPES = [
  v('OPERA', 'Opera'),
  v('OPERETTA', 'Operetta'),
  v('SINGSPIEL', 'Singspiel'),
  v('ORATORIO', 'Oratorio'),
  v('CANTATA', 'Cantata'),
  v('MASS', 'Messa'),
  v('REQUIEM', 'Requiem'),
  v('MOTET', 'Mottetto'),
  v('SYMPHONY', 'Sinfonia'),
  v('SYMPHONIC_POEM', 'Poema sinfonico'),
  v('OVERTURE', 'Ouverture'),
  v('CONCERTO', 'Concerto'),
  v('SUITE', 'Suite'),
  v('SERENADE', 'Serenata'),
  v('SONATA', 'Sonata'),
  v('STRING_QUARTET', 'Quartetto d’archi'),
  v('CHAMBER', 'Musica da camera', 'Trii, quintetti e altre formazioni da camera'),
  v('VARIATIONS', 'Variazioni'),
  v('FUGUE', 'Fuga'),
  v('PRELUDE', 'Preludio'),
  v('NOCTURNE', 'Notturno'),
  v('ETUDE', 'Studio'),
  v('LIED', 'Lied'),
  v('SONG_CYCLE', 'Ciclo di Lieder'),
  v('MADRIGAL', 'Madrigale'),
  v('BALLET', 'Balletto'),
  v('INCIDENTAL_MUSIC', 'Musiche di scena'),
  v('OTHER', 'Altro'),
];

export const WORK_PART_TYPES = [
  v('MOVEMENT', 'Movimento'),
  v('PART', 'Parte', 'Grande sezione di un oratorio o di un’opera in più parti'),
  v('ACT', 'Atto'),
  v('SCENE', 'Scena'),
  v('NUMBER', 'Numero', 'Numero chiuso di un’opera o di un oratorio'),
  v('OVERTURE', 'Ouverture'),
  v('PRELUDE', 'Preludio'),
  v('INTERLUDE', 'Interludio'),
  v('RECITATIVE', 'Recitativo'),
  v('ARIOSO', 'Arioso'),
  v('ARIA', 'Aria'),
  v('DUET', 'Duetto'),
  v('ENSEMBLE', 'Concertato'),
  v('CHORUS', 'Coro'),
  v('FINALE', 'Finale'),
  v('THEME', 'Tema'),
  v('VARIATION', 'Variazione'),
  v('SECTION', 'Sezione'),
  v('OTHER', 'Altro'),
];

const TONICS = {
  C: 'Do',
  C_SHARP: 'Do diesis',
  C_FLAT: 'Do bemolle',
  D: 'Re',
  D_SHARP: 'Re diesis',
  D_FLAT: 'Re bemolle',
  E: 'Mi',
  E_FLAT: 'Mi bemolle',
  F: 'Fa',
  F_SHARP: 'Fa diesis',
  G: 'Sol',
  G_SHARP: 'Sol diesis',
  G_FLAT: 'Sol bemolle',
  A: 'La',
  A_SHARP: 'La diesis',
  A_FLAT: 'La bemolle',
  B: 'Si',
  B_FLAT: 'Si bemolle',
} as const;
type Tonic = keyof typeof TONICS;

/** Le 15 tonalità maggiori e 15 minori del circolo delle quinte, enarmoniche comprese. */
const MAJOR: Tonic[] = [
  'C',
  'G',
  'D',
  'A',
  'E',
  'B',
  'F_SHARP',
  'C_SHARP',
  'F',
  'B_FLAT',
  'E_FLAT',
  'A_FLAT',
  'D_FLAT',
  'G_FLAT',
  'C_FLAT',
];
const MINOR: Tonic[] = [
  'A',
  'E',
  'B',
  'F_SHARP',
  'C_SHARP',
  'G_SHARP',
  'D_SHARP',
  'A_SHARP',
  'D',
  'G',
  'C',
  'F',
  'B_FLAT',
  'E_FLAT',
  'A_FLAT',
];

export const MUSICAL_KEYS = [
  ...MAJOR.map((t) => v(`${t}_MAJOR`, `${TONICS[t]} maggiore`)),
  ...MINOR.map((t) => v(`${t}_MINOR`, `${TONICS[t]} minore`)),
];

export const MUSICAL_PERIODS = [
  { ...v('MEDIEVAL', 'Medioevo'), beginYear: 500, endYear: 1400 },
  { ...v('RENAISSANCE', 'Rinascimento'), beginYear: 1400, endYear: 1600 },
  { ...v('BAROQUE', 'Barocco'), beginYear: 1600, endYear: 1750 },
  { ...v('CLASSICAL', 'Classicismo'), beginYear: 1750, endYear: 1820 },
  { ...v('ROMANTIC', 'Romanticismo'), beginYear: 1800, endYear: 1910 },
  { ...v('MODERN', 'Moderno'), beginYear: 1890, endYear: 1975 },
  { ...v('CONTEMPORARY', 'Contemporaneo'), beginYear: 1945, endYear: null },
];

export const VOICE_TYPES = [
  v('SOPRANO', 'Soprano'),
  v('MEZZO_SOPRANO', 'Mezzosoprano'),
  v('CONTRALTO', 'Contralto'),
  v('COUNTERTENOR', 'Controtenore'),
  v('TENOR', 'Tenore'),
  v('BARITONE', 'Baritono'),
  v('BASS_BARITONE', 'Basso-baritono'),
  v('BASS', 'Basso'),
  v('TREBLE', 'Voce bianca'),
  v('SPEAKING', 'Ruolo parlato'),
  v('OTHER', 'Altro'),
];

type Tree = Voc & { parent: string | null };
const node = (code: string, name: string, parent: string | null = null): Tree => ({
  ...v(code, name),
  parent,
});

export const GENRES: Tree[] = [
  node('CLASSICAL', 'Musica classica'),
  node('ORCHESTRAL', 'Orchestrale', 'CLASSICAL'),
  node('CONCERTANTE', 'Concertante', 'CLASSICAL'),
  node('CHAMBER', 'Cameristica', 'CLASSICAL'),
  node('KEYBOARD', 'Per tastiera', 'CLASSICAL'),
  node('VOCAL', 'Vocale', 'CLASSICAL'),
  node('SACRED', 'Sacra', 'VOCAL'),
  node('STAGE', 'Teatrale', 'CLASSICAL'),
  node('OPERA', 'Opera', 'STAGE'),
  node('BALLET', 'Balletto', 'STAGE'),
  node('OTHER', 'Altro'),
];

export const INSTRUMENTS: Tree[] = [
  node('KEYBOARDS', 'Tastiere'),
  node('PIANO', 'Pianoforte', 'KEYBOARDS'),
  node('FORTEPIANO', 'Fortepiano', 'KEYBOARDS'),
  node('HARPSICHORD', 'Clavicembalo', 'KEYBOARDS'),
  node('ORGAN', 'Organo', 'KEYBOARDS'),
  node('STRINGS', 'Archi'),
  node('VIOLIN', 'Violino', 'STRINGS'),
  node('VIOLA', 'Viola', 'STRINGS'),
  node('CELLO', 'Violoncello', 'STRINGS'),
  node('DOUBLE_BASS', 'Contrabbasso', 'STRINGS'),
  node('VIOLA_DA_GAMBA', 'Viola da gamba', 'STRINGS'),
  node('PLUCKED', 'Corde pizzicate'),
  node('HARP', 'Arpa', 'PLUCKED'),
  node('GUITAR', 'Chitarra', 'PLUCKED'),
  node('LUTE', 'Liuto', 'PLUCKED'),
  node('WOODWINDS', 'Legni'),
  node('FLUTE', 'Flauto', 'WOODWINDS'),
  node('RECORDER', 'Flauto dolce', 'WOODWINDS'),
  node('OBOE', 'Oboe', 'WOODWINDS'),
  node('CLARINET', 'Clarinetto', 'WOODWINDS'),
  node('BASSOON', 'Fagotto', 'WOODWINDS'),
  node('BRASS', 'Ottoni'),
  node('HORN', 'Corno', 'BRASS'),
  node('TRUMPET', 'Tromba', 'BRASS'),
  node('TROMBONE', 'Trombone', 'BRASS'),
  node('TUBA', 'Tuba', 'BRASS'),
  node('PERCUSSION', 'Percussioni'),
  node('TIMPANI', 'Timpani', 'PERCUSSION'),
  node('VOICE', 'Voce'),
  node('ORCHESTRA', 'Orchestra'),
  node('CHOIR', 'Coro'),
];

const cat = (code: string, name: string, composerName: string | null) => ({
  ...v(code, name),
  isComposerSpecific: composerName !== null,
  composerName,
});

/** D-20: `agent_id` resta null finché il compositore non entra nel catalogo. */
export const CATALOGUES = [
  cat('OP', 'Opus', null),
  cat('WOO', 'Werke ohne Opuszahl', null),
  cat('BWV', 'Bach-Werke-Verzeichnis', 'Johann Sebastian Bach'),
  cat('KV', 'Köchel-Verzeichnis', 'Wolfgang Amadeus Mozart'),
  cat('RV', 'Ryom-Verzeichnis', 'Antonio Vivaldi'),
  cat('HWV', 'Händel-Werke-Verzeichnis', 'Georg Friedrich Händel'),
  cat('TWV', 'Telemann-Werke-Verzeichnis', 'Georg Philipp Telemann'),
  cat('D', 'Deutsch-Verzeichnis', 'Franz Schubert'),
  cat('HOB', 'Hoboken-Verzeichnis', 'Joseph Haydn'),
  cat('BUXWV', 'Buxtehude-Werke-Verzeichnis', 'Dieterich Buxtehude'),
  cat('KK', 'Catalogo Kirkpatrick', 'Domenico Scarlatti'),
  cat('S', 'Catalogo Searle', 'Franz Liszt'),
  cat('SZ', 'Catalogo Szőllősy', 'Béla Bartók'),
];
