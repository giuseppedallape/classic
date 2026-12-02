# Classical Music Library Engine — Specifica di progettazione

> Documento di progettazione tecnica e handoff per code agent.
> **Versione 1.1 — 2 dicembre 2026.** Sostituisce `classical_library_engine_design_spec.docx` (v1.0).
> Le decisioni prese in questa revisione sono numerate (`D-xx`) e raccolte nell'[Appendice A](#appendice-a--registro-delle-decisioni).

| Voce             | Decisione                                                                                           |
| ---------------- | --------------------------------------------------------------------------------------------------- |
| Prodotto         | Backend open source per catalogare una libreria musicale personale, con priorità a classica e opera |
| Architettura     | Single-user, self-hosted, monolite modulare                                                         |
| Database         | PostgreSQL ≥ 15 (immagine di riferimento: 17)                                                       |
| Runtime / API    | Node.js 24 LTS + TypeScript (strict); Fastify 5                                                     |
| ORM / migrazioni | Drizzle ORM + Drizzle Kit; lo schema TypeScript è la fonte di verità                                |
| Storage          | Filesystem locale e S3-compatible, tramite adapter                                                  |
| Import metadata  | Ibrido e assistito: le fonti esterne propongono, l'utente conferma                                  |
| Frontend         | Fuori scope; previsto in futuro                                                                     |

**Obiettivo:** costruire prima un modello dati affidabile, indipendente dal frontend e dalle fonti esterne.

---

## 1. Executive summary

Classical Music Library Engine è un backend self-hosted e open source per catalogare una collezione musicale personale. Il dominio iniziale è la musica classica e l'opera lirica; il modello deve poter essere esteso ad altri generi senza riprogettare il database. La prima fase riguarda database, importazione e API; non comprende player o frontend.

### 1.1 Decisioni di fondo

- **Single-user:** una sola libreria personale; niente tenant né gestione multiutente. L'API è comunque protetta da un token statico (D-14).
- **Catalogo personale, non enciclopedia:** il "catalogo" mostrato di default è l'insieme delle composizioni raggiungibili dalle pubblicazioni possedute (D-06).
- **Profondità completa:** opere, movimenti, atti, scene, arie, recitativi, variazioni e sezioni gerarchiche a profondità arbitraria.
- **Esecuzione e traccia sono livelli distinti:** una _performance_ è l'interpretazione completa di una composizione; una _recording_ è il singolo oggetto sonoro a livello di traccia (D-05).
- **Storage indipendente dal provider:** locale e remoto; più copie fisiche dello stesso file.
- **Importazione assistita:** le fonti esterne propongono corrispondenze, l'utente conferma o rifiuta. Le fonti sono provider, non autorità; il catalogo interno usa UUID propri.
- **Possesso ancorato alla pubblicazione** (release), non alla composizione né al singolo file.
- **I dati manuali vincono:** una riga modificata a mano non viene più sovrascritta dagli import (D-15).

### 1.2 Principio fondamentale

Il database rappresenta la conoscenza musicale, non l'organizzazione dei file audio.

> Una composizione non è un'esecuzione; un'esecuzione non è una registrazione; una registrazione non è una traccia; una traccia non è una pubblicazione; un file non è nessuna di queste entità.

---

## 2. Scope

### 2.1 In scope (v1)

- Catalogo personale delle composizioni presenti nelle pubblicazioni possedute.
- Compositori, librettisti, arrangiatori, interpreti, direttori, solisti, orchestre, cori ed ensemble.
- Strutture musicali gerarchiche e tipizzate; personaggi delle opere con registro vocale.
- Esecuzioni (performance) e registrazioni collegate a composizioni o parti di esse.
- Pubblicazioni, supporti, tracce, etichette e identificativi esterni.
- Importazione e indicizzazione di file audio locali o remoti; analisi tecnica con FFprobe.
- Tag embedded conservati separatamente dai dati canonici.
- Provider metadata esterni con flusso di matching e conferma.
- API REST versionata e documentata con OpenAPI.

### 2.2 Fuori scope (v1)

- Frontend web/mobile/desktop, player, streaming, transcodifica.
- Multiutenza, account utente, permessi per più librerie.
- Social features, catalogo pubblico, raccomandazioni.
- Microservizi, Redis, Elasticsearch, message broker. Code di lavoro e ricerca usano PostgreSQL (D-16).

---

## 3. Architettura

Un'unica applicazione Node.js (API + worker in-process) e un unico database PostgreSQL suddiviso in schemi logici. I domini sono moduli applicativi, non servizi indipendenti.

| Schema        | Responsabilità                           | Entità principali                                                                                                          |
| ------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `catalog`     | Composizioni, struttura, personaggi      | `works`, `work_titles`, `work_parts`, `work_credits`, `catalogues`, `work_catalogue_numbers`, `dramatic_roles`, vocabolari |
| `people`      | Persone, ensemble, organizzazioni, ruoli | `agents`, `persons`, `ensembles`, `agent_aliases`, `credit_roles`                                                          |
| `discography` | Esecuzioni, registrazioni, pubblicazioni | `performances`, `recordings`, `release_groups`, `releases`, `release_media`, `release_tracks`, `labels`                    |
| `library`     | Collezione posseduta e file              | `library_releases`, `media_files`, `file_track_links`, `file_analysis`, vista `owned_works`                                |
| `storage`     | Provider e copie fisiche                 | `storage_locations`, `file_locations`                                                                                      |
| `metadata`    | Fonti e identificativi esterni           | `metadata_sources`, `*_identifiers`                                                                                        |
| `system`      | Job e revisione import                   | `jobs`, `import_items`                                                                                                     |

### 3.1 Stack

| Componente    | Tecnologia                                    | Nota                                                                                 |
| ------------- | --------------------------------------------- | ------------------------------------------------------------------------------------ |
| Runtime       | Node.js 24 LTS + TypeScript strict            | ESM                                                                                  |
| Monorepo      | pnpm workspaces                               |                                                                                      |
| HTTP API      | Fastify 5                                     | OpenAPI generato dagli schemi Zod (`fastify-type-provider-zod` + `@fastify/swagger`) |
| Validazione   | Zod                                           | request, response, payload dei provider, configurazione                              |
| Database      | PostgreSQL ≥ 15                               | compose usa `postgres:17`                                                            |
| ORM           | Drizzle ORM                                   | query esplicite, niente magia                                                        |
| Migrazioni    | Drizzle Kit                                   | generate dallo schema TS + migrazioni SQL custom per trigger/viste (D-04)            |
| Analisi audio | FFmpeg / FFprobe                              | invocati come processo esterno                                                       |
| Storage       | adapter `local` + `s3` (`@aws-sdk/client-s3`) | interfaccia comune                                                                   |
| Test          | Vitest + Testcontainers (PostgreSQL reale)    | niente mock del database                                                             |
| Lint/format   | Biome                                         |                                                                                      |
| Logging       | pino (integrato in Fastify)                   |                                                                                      |

**Regola:** nessun servizio o infrastruttura aggiuntiva senza un requisito misurabile.

---

## 4. Modello dati

### 4.0 Convenzioni comuni

- **Chiavi:** `id uuid primary key default gen_random_uuid()` per le entità principali. Gli ID esterni non sono mai primary key.
- **Timestamp:** `created_at`, `updated_at` (`timestamptz`, `updated_at` aggiornato dal service).
- **Provenienza** (D-15) sulle entità canoniche (`works`, `work_parts`, `agents`, `performances`, `recordings`, `release_groups`, `releases`, `labels`):
  - `origin` — `MANUAL` | `IMPORTED`
  - `source_id` — FK nullable a `metadata.metadata_sources`
  - `locked boolean not null default false` — diventa `true` alla prima modifica manuale via API; gli import non aggiornano righe `locked`.
- **Date parziali** (D-12): ogni data storica è una quadrupla `<p>_year smallint`, `<p>_month smallint`, `<p>_day smallint`, `<p>_circa boolean default false`, con CHECK: mese valorizzato solo se c'è l'anno, giorno solo se c'è il mese, range validi. Per gli intervalli si usano due prefissi (es. `composed_begin_*`, `composed_end_*`).
- **Durate** in millisecondi interi (`integer`, `>= 0` o null). Dimensioni in byte (`bigint`, `>= 0`).
- **Vocabolari:** tabelle con `id`, `code` (unique, MAIUSCOLO_SNAKE), `name`, `description`; popolate dal seed idempotente. Gli enum di stato del sistema sono `text` + CHECK (non tipi enum Postgres, più facili da far evolvere).
- **Cancellazioni:** nessun `ON DELETE CASCADE` dai dati della libreria o dello storage verso i dati canonici. Le cascade sono ammesse solo "verso il basso" dentro lo stesso aggregato (es. `work_parts` di una `work`, `release_tracks` di un `release_medium`).
- **Testo per la ricerca:** estensioni `pg_trgm` e `unaccent`; indici GIN trigram su `public.f_unaccent(lower(col))` (D-16). `unaccent()` non è IMMUTABLE e non va negli indici: `f_unaccent` è il wrapper con dizionario esplicito. Le query devono usare la stessa espressione per sfruttare l'indice. `unaccent` normalizza anche la punteggiatura tipografica (’ → ').

### 4.1 `catalog` — composizioni

| Tabella                           | Colonne principali                                                                                                                                                                               | Scopo                                                                                                                                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `works`                           | `id`, `title` (titolo di visualizzazione), `work_type_id`, `musical_period_id`, `key_id`, `composed_begin_*`, `composed_end_*`, `description`, `metadata jsonb`, provenienza, timestamp          | Composizione canonica. Nessun `composer_id`: gli autori stanno in `work_credits`.                                                                                                                                          |
| `work_titles`                     | `id`, `work_id`, `title`, `locale` (BCP 47, nullable), `title_type` (`ORIGINAL`, `TRANSLATION`, `POPULAR`, `SEARCH`), `is_primary` (al più uno per lingua; "senza lingua" conta come una lingua) | Titoli alternativi e localizzati (D-13). Es. _Die Zauberflöte_ / _Il flauto magico_; "Chiaro di luna" come `POPULAR`.                                                                                                      |
| `work_types`                      | vocabolario                                                                                                                                                                                      | `OPERA`, `SYMPHONY`, `CONCERTO`, `SONATA`, `MASS`, `CANTATA`, …                                                                                                                                                            |
| `work_parts`                      | `id`, `work_id`, `parent_id`, `part_type_id`, `title`, `number` (testo: "I", "No. 4"), `position int`, `key_id`, `typical_duration_ms`, `metadata jsonb`, provenienza                            | Albero ricorsivo di movimenti, atti, scene, arie, variazioni.                                                                                                                                                              |
| `work_part_types`                 | vocabolario                                                                                                                                                                                      | `MOVEMENT`, `ACT`, `SCENE`, `NUMBER`, `ARIA`, `RECITATIVE`, `CHORUS`, `ENSEMBLE`, `VARIATION`, `SECTION`, …                                                                                                                |
| `work_credits`                    | `id`, `work_id`, `agent_id`, `credit_role_id`, `credited_as`, `position`                                                                                                                         | Compositore, librettista, arrangiatore, paroliere, …                                                                                                                                                                       |
| `catalogues`                      | `id`, `code`, `name`, `description`, `is_composer_specific`, `composer_name`, `agent_id` (nullable)                                                                                              | Cataloghi. Quelli legati a un compositore (BWV → Bach, KV → Mozart) hanno `is_composer_specific` e `composer_name`; `agent_id` viene collegato quando quel compositore entra nel catalogo (D-20). Op. e WoO sono generici. |
| `work_catalogue_numbers`          | `id`, `work_id`, `catalogue_id`, `number` (come scritto: "1007", "XVI:52"), `number_sort` (chiave normalizzata per ordinamento), `qualifier` (edizione/variante, es. `K6`), `is_primary`         | Numeri di catalogo multipli per work (D-02, D-03).                                                                                                                                                                         |
| `musical_keys`                    | vocabolario (`C_MAJOR`, `C_SHARP_MINOR`, …, incluse le enarmoniche)                                                                                                                              | Tonalità.                                                                                                                                                                                                                  |
| `musical_periods`                 | vocabolario + `begin_year`, `end_year`                                                                                                                                                           | Barocco, Classicismo, Romanticismo, …                                                                                                                                                                                      |
| `genres`, `work_genres`           | gerarchia (`parent_id`) + N:M                                                                                                                                                                    | Classificazione.                                                                                                                                                                                                           |
| `instruments`, `work_instruments` | gerarchia + N:M (`count`, `is_solo`)                                                                                                                                                             | Organico.                                                                                                                                                                                                                  |
| `voice_types`                     | vocabolario                                                                                                                                                                                      | `SOPRANO`, `MEZZO_SOPRANO`, `CONTRALTO`, `COUNTERTENOR`, `TENOR`, `BARITONE`, `BASS_BARITONE`, `BASS`, `SPEAKING`, `OTHER`                                                                                                 |
| `dramatic_roles`                  | `id`, `work_id`, `name`, `voice_type_id`, `description`, `position`                                                                                                                              | Personaggi di un'opera/lavoro teatrale (D-11). Violetta → soprano.                                                                                                                                                         |

#### 4.1.1 Gerarchia `work_parts`

Adjacency list: `parent_id` riferisce un altro `work_part` della **stessa** work.

```
works
 └── work_parts (parent_id = NULL: radice)
      └── work_parts (parent_id = id del padre)
           └── … profondità arbitraria
```

Esempi: opera → atto → scena → aria; sinfonia → movimento; tema e variazioni → variazione.

Vincoli (tutti a livello DB):

- `UNIQUE (id, work_id)` su `work_parts`, necessario per le FK composte.
- FK composta `(parent_id, work_id) → work_parts(id, work_id)`: un padre non può appartenere a un'altra work. Con `parent_id` null la FK non si applica (MATCH SIMPLE): è il comportamento voluto per le radici.
- `UNIQUE NULLS NOT DISTINCT (work_id, parent_id, position) DEFERRABLE INITIALLY IMMEDIATE` (`work_parts_sibling_position_key`): ordine univoco tra fratelli, radici comprese. È differibile perché riordinare i fratelli scambia posizioni: il service esegue `SET CONSTRAINTS catalog.work_parts_sibling_position_key DEFERRED` nella transazione. Sta in una migrazione custom perché Drizzle non sa esprimere un vincolo DEFERRABLE.
- **Trigger anti-ciclo** (D-10): `BEFORE INSERT OR UPDATE OF parent_id`, risale gli antenati con una CTE ricorsiva e solleva `check_violation` con vincolo `<tabella>_no_cycle` se incontra `NEW.id`. È la funzione generica `public.prevent_hierarchy_cycle(parent_col)`, usata anche da `genres` e `instruments`.

`part_type` descrive la natura del nodo; `parent_id` la sua posizione. Il JSON annidato non è mai l'unica rappresentazione della struttura; l'endpoint `/works/:id/tree` lo costruisce al volo.

### 4.2 `people` — agenti

| Tabella         | Colonne                                                                                                                                                         | Scopo                                          |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `agents`        | `id`, `agent_kind` (`PERSON`, `ENSEMBLE`, `ORGANIZATION`), `name`, `sort_name`, `disambiguation`, provenienza; `UNIQUE (id, agent_kind)`                        | Identità comune di chi riceve crediti.         |
| `persons`       | `agent_id` (PK), `agent_kind` (CHECK = `PERSON`), `birth_*`, `death_*`, `biography`                                                                             | Estensione per persona fisica.                 |
| `ensembles`     | `agent_id` (PK), `agent_kind` (CHECK = `ENSEMBLE`), `ensemble_kind` (`ORCHESTRA`, `CHOIR`, `CHAMBER`, `BAND`, `OTHER`), `founded_*`, `disbanded_*`, `biography` | Estensione per orchestre, cori, ensemble.      |
| `agent_aliases` | `id`, `agent_id`, `alias`, `sort_name`, `locale`, `alias_type` (`LEGAL`, `TRANSLITERATION`, `SPELLING`, `SEARCH`)                                               | Varianti di nome (Čajkovskij / Tchaikovsky).   |
| `credit_roles`  | vocabolario + `applies_to_work`, `applies_to_performance`, `applies_to_release` (almeno uno vero)                                                               | Ruoli ammessi e dove possono comparire (D-19). |

- **Coerenza dei sottotipi** (D-17), a livello DB: `persons(agent_id, agent_kind)` e `ensembles(agent_id, agent_kind)` hanno FK composta verso `agents(id, agent_kind)`, con `agent_kind` fissato da CHECK. Un agent `ENSEMBLE` non può avere una riga in `persons`.
- **Ambito dei ruoli (D-19):** validato dal service (un ruolo con `applies_to_work = false` non può comparire in `work_credits`), con test d'integrazione.
- Un agente può avere ruoli diversi: niente tabelle separate per compositori, direttori o cantanti.

### 4.3 `discography` — esecuzioni, registrazioni, pubblicazioni

Il modello a due livelli (D-05):

- **Performance:** un'interpretazione di **una** composizione da parte di certi interpreti, in una certa occasione (studio, live, broadcast). Porta i crediti principali (direttore, orchestra, solisti) e il cast operistico.
- **Recording:** il singolo oggetto sonoro a livello di traccia (compatibile con il concetto di recording di MusicBrainz). Appartiene di solito a una performance (`performance_id`) e si mappa a una o più `work_parts`.

Così la _Sinfonia n. 5 di Beethoven diretta da Kleiber nel 1974_ è **una** performance e **quattro** recordings. Un remaster ristampato in un'altra release **riusa** le stesse recordings; una take alternativa è una recording **diversa** (D-08).

| Tabella               | Colonne                                                                                                                                                                                                             | Scopo                                                                                                                                                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `performances`        | `id`, `work_id`, `performance_type` (`STUDIO`, `LIVE`, `BROADCAST`, `REHEARSAL`, `UNKNOWN`), `date_begin_*`, `date_end_*`, `venue` (testo), `notes`, provenienza; `UNIQUE (id, work_id)`                            | Interpretazione completa di una work.                                                                                                                                                                                                |
| `performance_credits` | `id`, `performance_id`, `agent_id`, `credit_role_id`, `instrument_id` (nullable), `credited_as`, `position`                                                                                                         | Direttore, orchestra, coro, solisti, …                                                                                                                                                                                               |
| `performance_cast`    | `id`, `performance_id`, `work_id`, `dramatic_role_id`, `agent_id`, `credited_as`, `position`                                                                                                                        | Chi canta quale personaggio. FK composte `(performance_id, work_id) → performances(id, work_id)` e `(dramatic_role_id, work_id) → dramatic_roles(id, work_id)`: il personaggio appartiene per costruzione alla work eseguita (D-11). |
| `recordings`          | `id`, `performance_id` (nullable), `title`, `duration_ms`, `notes`, provenienza                                                                                                                                     | Oggetto sonoro a livello di traccia.                                                                                                                                                                                                 |
| `recording_works`     | `id`, `recording_id`, `work_id`, `work_part_id` (nullable), `position`, `is_partial`                                                                                                                                | Cosa contiene la recording. FK composta `(work_part_id, work_id) → work_parts(id, work_id)`. `UNIQUE NULLS NOT DISTINCT (recording_id, work_id, work_part_id)`.                                                                      |
| `recording_credits`   | come `performance_credits`, su `recording_id`                                                                                                                                                                       | Crediti aggiuntivi o, per recordings senza performance, crediti completi.                                                                                                                                                            |
| `release_groups`      | `id`, `title`, `display_artist`, provenienza                                                                                                                                                                        | Famiglia di edizioni della stessa pubblicazione.                                                                                                                                                                                     |
| `releases`            | `id`, `release_group_id`, `title`, `display_artist` (testo, come stampato), `date_*`, `country` (ISO 3166-1), `barcode`, `packaging`, `status` (`OFFICIAL`, `PROMOTION`, `BOOTLEG`, `PSEUDO`), `notes`, provenienza | Edizione specifica.                                                                                                                                                                                                                  |
| `release_labels`      | `id`, `release_id`, `label_id` (nullable), `catalog_number` (nullable), `position`                                                                                                                                  | N:M etichette/numeri di catalogo (D-09): cofanetti, coedizioni.                                                                                                                                                                      |
| `release_credits`     | `id`, `release_id`, `agent_id`, `credit_role_id`, `credited_as`, `position`                                                                                                                                         | Produttore, note di copertina, remastering, …                                                                                                                                                                                        |
| `release_media`       | `id`, `release_id`, `position`, `format` (`CD`, `SACD`, `LP`, `CASSETTE`, `DIGITAL`, `BLU_RAY_AUDIO`, `OTHER`), `title`; `UNIQUE (release_id, position)`                                                            | Singolo supporto.                                                                                                                                                                                                                    |
| `release_tracks`      | `id`, `release_medium_id`, `position` (ordinale), `number` (come stampato: "4", "A1"), `title` (come stampato), `duration_ms`, `recording_id` (nullable); `UNIQUE (release_medium_id, position)`                    | Traccia sul supporto (D-09: il titolo stampato resta separato dal canonico).                                                                                                                                                         |
| `release_track_works` | `id`, `release_track_id`, `work_id`, `work_part_id` (nullable), `position`; FK composta come sopra                                                                                                                  | Mapping diretto traccia → work/parte, **solo** per tracce senza recording (D-07).                                                                                                                                                    |
| `labels`              | `id`, `name`, `sort_name`, provenienza                                                                                                                                                                              | Etichette.                                                                                                                                                                                                                           |

**Mapping traccia ↔ musica (D-07):**

- Il mapping è N:M in entrambe le direzioni: una traccia "Recitativo e aria" mappa due `work_parts`; un'aria divisa su due tracce compare in due recordings.
- **Una sola fonte di verità per traccia:** se `release_tracks.recording_id` è valorizzato, il contenuto musicale si legge da `recording_works` e `release_track_works` deve essere vuoto per quella traccia. Quando si collega una recording a una traccia che aveva un mapping diretto, il service sposta il mapping in `recording_works` nella stessa transazione.
- **Coerenza performance:** se `recordings.performance_id` è valorizzato, ogni `recording_works.work_id` deve coincidere con `performances.work_id` (check del service + test). Le tracce che contengono la fine di una work e l'inizio di un'altra (caso raro) restano recordings senza performance, con crediti propri.
- **Crediti effettivi di una recording** = `performance_credits` della sua performance ∪ `recording_credits`. Esposti tramite la vista `discography.recording_effective_credits` (colonna `source`: `PERFORMANCE` o `RECORDING`); se lo stesso agente ha lo stesso ruolo (e strumento) in entrambe, prevale la riga della recording, più specifica.

### 4.4 Distinzione semantica obbligatoria

| Concetto       | Significato                         | Esempio                                |
| -------------- | ----------------------------------- | -------------------------------------- |
| Work           | Composizione astratta               | _La traviata_ di Verdi                 |
| Work part      | Sezione interna                     | Atto I / "Sempre libera"               |
| Dramatic role  | Personaggio della work              | Violetta Valéry (soprano)              |
| Performance    | Un'interpretazione completa         | _La traviata_, Kleiber, Monaco 1976–77 |
| Recording      | Oggetto sonoro a livello di traccia | "Sempre libera" di quella performance  |
| Release        | Edizione discografica               | Edizione CD di un'etichetta, 2 dischi  |
| Release medium | Singolo supporto                    | CD 1                                   |
| Release track  | Traccia sul supporto                | CD 1, traccia 9                        |
| Media file     | File digitale indicizzato           | FLAC sul NAS                           |
| File location  | Copia fisica del file               | stesso FLAC su S3                      |

### 4.5 `library` — collezione posseduta

| Tabella            | Colonne                                                                                                                                                                                                             | Scopo                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `library_releases` | `id`, `release_id` (unique), `ownership_type` (`PHYSICAL`, `DIGITAL_PURCHASE`, `RIP`, `OTHER`), `acquired_on` (date, nullable), `notes`, timestamp                                                                  | Ancora del possesso.                                         |
| `media_files`      | `id`, `sha256` (unique), `audio_hash`, `size_bytes`, `original_filename`, `container`, `codec`, `duration_ms`, `bitrate`, `sample_rate`, `bit_depth`, `channels`, `embedded_tags jsonb`, `import_status`, timestamp | Identità logica del file.                                    |
| `file_track_links` | `id`, `media_file_id`, `release_track_id`, `start_ms`, `end_ms` (nullable), `confirmed_at`; `UNIQUE (media_file_id, release_track_id)`                                                                              | File ↔ traccia; supporta file continui con cue sheet (D-07). |
| `file_analysis`    | `id`, `media_file_id`, `analyzer`, `analyzer_version`, `result jsonb`, `analyzed_at`; `UNIQUE (media_file_id, analyzer, analyzer_version)`                                                                          | Risultati di analisi versionati.                             |

- **Identità del file (D-18):** `sha256` dell'intero file identifica il file logico (stessi byte = stesso `media_file`; le copie stanno in `storage.file_locations`). `audio_hash` è l'hash del solo stream audio decodificato (`ffmpeg -map 0:a -f hash -hash sha256`), non univoco: due file con lo stesso audio e tag diversi vengono segnalati come probabili duplicati, mai uniti automaticamente.
- **`import_status`:** `DISCOVERED` → `ANALYZED` → `UNMATCHED` | `PROPOSED` → `LINKED`; `ERROR` in caso di analisi fallita. Un file `UNMATCHED` è valido a tempo indeterminato.
- Più file possono coprire la stessa traccia (FLAC e MP3 della stessa traccia).
- `file_track_links`: con `start_ms`/`end_ms` null il file corrisponde all'intera traccia; con valori, a un segmento. CHECK `end_ms > start_ms`.

#### 4.5.1 Catalogo personale (D-06)

- La tabella `works` **può** contenere works non possedute (es. import accettato senza conferma di possesso, o release rimossa dalla libreria). Non vengono cancellate automaticamente.
- La vista `library.owned_works` calcola le works raggiungibili: `library_releases → release_media → release_tracks → (release_track_works | recordings → recording_works)`.
- L'API `/works` restituisce di default solo le works possedute; `?scope=all` mostra tutto.
- `GET /maintenance/orphans` elenca le entità canoniche non raggiungibili dalla libreria; la cancellazione è sempre un'azione esplicita.

### 4.6 `storage` — provider e copie

| Tabella             | Colonne                                                                                                                                           | Scopo                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `storage_locations` | `id`, `name` (unique), `storage_type` (`LOCAL_FILESYSTEM`, `S3_COMPATIBLE`), `configuration jsonb`, `is_active`                                   | Provider/radice.                 |
| `file_locations`    | `id`, `media_file_id`, `storage_location_id`, `object_key`, `is_primary`, `status` (`UNVERIFIED`, `OK`, `MISSING`, `CORRUPT`), `last_verified_at` | Copia fisica di un `media_file`. |

- `UNIQUE (storage_location_id, object_key)`; indice unique parziale `(media_file_id) WHERE is_primary`.
- `object_key` è relativo alla radice del provider; nessun path assoluto in `media_files`.
- `configuration` non contiene segreti: per S3 contiene endpoint, bucket, region, prefix ed `env_prefix`, il prefisso delle variabili d'ambiente con le credenziali (es. `env_prefix: "S3_NAS"` → `S3_NAS_ACCESS_KEY_ID`, `S3_NAS_SECRET_ACCESS_KEY`). Validato con Zod nel service; come seconda difesa il CHECK `storage_locations_no_secrets` rifiuta le chiavi JSON che contengono `secret`, `password`, `passwd`, `access_key`, `token` o `credential`.
- L'API non espone mai path assoluti né credenziali.

### 4.7 `metadata` — fonti e identificativi

| Tabella                     | Scopo                                                                   |
| --------------------------- | ----------------------------------------------------------------------- |
| `metadata_sources`          | Registro: `MUSICBRAINZ`, `WIKIDATA`, `OPEN_OPUS`, `MANUAL`, `INTERNAL`. |
| `work_identifiers`          | ID esterni delle works (es. MBID della work, QID Wikidata).             |
| `agent_identifiers`         | ID esterni degli agents.                                                |
| `recording_identifiers`     | ID esterni delle recordings.                                            |
| `release_identifiers`       | ID esterni delle releases.                                              |
| `release_group_identifiers` | ID esterni dei release groups.                                          |
| `label_identifiers`         | ID esterni delle etichette.                                             |

Ogni tabella: `id`, `<entity>_id`, `source_id`, `external_id`, `url` (nullable), `retrieved_at`; `UNIQUE (source_id, external_id)` (un ID esterno identifica una sola entità interna) e `UNIQUE (<entity>_id, source_id)` (v1: un ID per fonte per entità).

> Nota: i numeri di catalogo musicologici (BWV, KV, Op.) **non** sono identificativi esterni e vivono in `catalog.work_catalogue_numbers` (D-01).

Provenienza per singolo campo (`metadata_claims`, revisioni) è rinviata; in v1 vale la regola `locked` (D-15).

### 4.8 `system` — job e import

| Tabella        | Colonne                                                                                                                                                                                                                                                          | Scopo                                                                                  |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `jobs`         | `id`, `job_type` (`RELEASE_IMPORT`, `FILE_SCAN`, `FILE_MATCH`, `LOCATION_VERIFY`), `source_id`, `status` (`PENDING`, `RUNNING`, `AWAITING_REVIEW`, `COMPLETED`, `FAILED`, `CANCELLED`), `params jsonb`, `attempts`, `run_after`, `locked_at`, `error`, timestamp | Coda di lavoro su PostgreSQL (D-16).                                                   |
| `import_items` | `id`, `job_id`, `parent_item_id`, `entity_type`, `raw_payload jsonb`, `proposed_payload jsonb`, `matched_entity_id`, `match_score numeric(4,3)`, `status` (`PENDING`, `ACCEPTED`, `REJECTED`, `SKIPPED`, `APPLIED`), `decided_at`, `applied_entity_id`           | Candidati da rivedere, ad albero (release → media → tracce → recordings/works/agents). |

Il worker è in-process: preleva job con `SELECT … FOR UPDATE SKIP LOCKED`, con retry e backoff. Nessun broker esterno.

---

## 5. Flussi applicativi

### 5.1 Importazione assistita di una release

1. L'utente avvia un `RELEASE_IMPORT` con un identificativo esterno (es. MBID) o con metadati di partenza. `params.owned` (default `true`) e `params.ownership_type` dichiarano l'intento di possesso.
2. Il job passa a `RUNNING`; il provider recupera candidati e payload grezzi; il backend normalizza **senza** creare entità canoniche.
3. Ogni candidato diventa un `import_item` con `raw_payload`, `proposed_payload`, eventuale `matched_entity_id` (entità interna già esistente) e `match_score`.
4. Il job passa ad `AWAITING_REVIEW`.
5. L'utente accetta, rifiuta o salta ogni item (singolarmente o in blocco; accettare un padre non accetta i figli in automatico).
6. `POST /imports/:id/apply` applica in **una transazione** tutti gli item `ACCEPTED`: crea o aggiorna le entità canoniche (saltando le righe `locked`), scrive gli identificativi esterni, segna gli item `APPLIED`. Se `params.owned` è vero crea anche la riga `library_releases`. Riapplicare è idempotente: gli item già `APPLIED` vengono ignorati.

### 5.2 Importazione file audio

1. Un `FILE_SCAN` su una `storage_location` elenca gli oggetti; per ogni nuovo `object_key` calcola lo `sha256`.
2. Se lo `sha256` esiste già, aggiunge solo una `file_location`; altrimenti crea un `media_file` `DISCOVERED`.
3. FFprobe estrae i dati tecnici e i tag; il risultato completo va in `file_analysis`, i campi correnti in `media_files`, i tag grezzi in `embedded_tags`. Calcolo di `audio_hash` (decodifica completa). Stato `ANALYZED`.
   - **ffprobe da solo non basta a validare un file** (verificato con la libreria finta, `tools/fake-library`): sceglie il formato anche in base all'estensione, quindi un file di byte casuali chiamato `.flac` esce con codice 0 e uno "stream audio" senza durata; un FLAC troncato dichiara la durata piena dello STREAMINFO e si decodifica senza errori fino al punto di troncamento.
   - Regola: il file è valido solo se ha almeno uno stream audio con durata nota **e** la decodifica completa (la stessa che calcola `audio_hash`) produce pacchetti e una durata entro una tolleranza (1 s o 1%) da quella dichiarata. Altrimenti stato `ERROR` con il motivo in `file_analysis`, senza bloccare lo scan.
   - Per gli Ogg i tag stanno a livello di stream, non di formato: l'estrazione deve unire `format.tags` e `streams[].tags`.
4. Un `FILE_MATCH` propone corrispondenze con `release_tracks` (tag, durata, numero traccia/disco, identificativi MusicBrainz nei tag). Stato `PROPOSED` oppure `UNMATCHED`.
5. L'utente conferma o rifiuta; solo la conferma crea `file_track_links` (stato `LINKED`).

### 5.3 Verifica delle copie

Un `LOCATION_VERIFY` periodico controlla l'esistenza (e, su richiesta, l'hash) di ogni `file_location`, aggiornando `status` e `last_verified_at`. Non cancella mai nulla.

---

## 6. Integrità, vincoli e indici

### 6.1 Vincoli (riepilogo)

| Vincolo                                                                             | Livello              |
| ----------------------------------------------------------------------------------- | -------------------- |
| FK esplicite ovunque; niente cascade verso i dati canonici                          | DB                   |
| `work_parts`: padre nella stessa work (FK composta)                                 | DB                   |
| `work_parts`: nessun ciclo                                                          | DB (trigger)         |
| `recording_works`, `release_track_works`: parte nella stessa work (FK composta)     | DB                   |
| `performance_cast`: personaggio appartenente alla work eseguita (FK composte)       | DB                   |
| `persons`/`ensembles` coerenti con `agent_kind` (FK composta + CHECK)               | DB                   |
| Ruolo del credito ammesso per quella tabella (`credit_roles.applies_to_*`, D-19)    | Service + test       |
| Recording con performance: works coerenti con la performance                        | Service + test       |
| Una sola fonte di mapping per traccia (`recording_works` xor `release_track_works`) | Service + test       |
| `library_releases.release_id` unique                                                | DB                   |
| `file_locations`: unique `(storage_location_id, object_key)`; una sola primaria     | DB                   |
| Date parziali valide; durate e dimensioni ≥ 0; `end_ms > start_ms`                  | DB (CHECK)           |
| Nessun segreto in `storage_locations.configuration`                                 | Service (Zod) + test |

### 6.2 Indici iniziali

- Trigram (GIN `gin_trgm_ops`) su: `catalog.works(title)`, `catalog.work_titles(title)`, `people.agents(name)`, `people.agent_aliases(alias)`, `discography.recordings(title)`, `discography.releases(title)`.
- `catalog.work_parts(work_id, parent_id, position)` (coperto dall'unique).
- `catalog.work_catalogue_numbers(catalogue_id, number_sort)` — **non unique** (D-03).
- `catalog.work_credits(agent_id)`, `discography.performance_credits(agent_id)`, `discography.recording_credits(agent_id)`.
- `discography.recordings(performance_id)`, `discography.release_tracks(recording_id)`, `discography.recording_works(work_id)`, `discography.release_track_works(work_id)`.
- `library.media_files(audio_hash)`, `library.media_files(import_status)`, `library.file_track_links(release_track_id)`.
- `storage.file_locations(media_file_id)` + unique parziale per la primaria.
- `system.jobs(status, run_after)`, `system.import_items(job_id, status)`.
- GIN su JSONB solo per colonne effettivamente interrogate.

---

## 7. API

- Prefisso `/api/v1`. JSON. OpenAPI generato dagli schemi Zod, servito a `/api/v1/docs`.
- **Autenticazione (D-14):** header `Authorization: Bearer <API_TOKEN>`; il token viene dalla variabile d'ambiente `API_TOKEN`. Senza token configurato il server non parte. `/health` è pubblico.
- DTO separati dallo schema ORM. Errori in formato RFC 9457 (`application/problem+json`). Paginazione a cursore.
- Le modifiche manuali via API impostano `origin = MANUAL` alla creazione e `locked = true` all'aggiornamento.
- Le operazioni di conferma e applicazione degli import sono transazionali e idempotenti.
- **Vocabolari per codice (D-21):** nei DTO un valore di vocabolario si indica col suo codice (`"workType": "OPERA"`), non con l'id; un codice sconosciuto è un 422 che riporta il codice.
- **Errori:** validazione dello schema → 400 con l'elenco dei campi; regola di dominio o CHECK del database → 422 con il nome del `constraint`; unicità → 409; cancellazione di un'entità ancora referenziata (FK `restrict`) → 409 `reference-conflict`. I dettagli interni di Postgres non escono dall'API.
- **Numeri di catalogo:** lo stesso numero dello stesso catalogo su due works dello stesso compositore è ammesso ma restituisce un avviso `DUPLICATE_FOR_COMPOSER`; tra compositori diversi è normale (Op. 27).
- **Parti:** `position` in creazione o modifica inserisce la parte in quel punto e fa scalare i fratelli; cancellazione e spostamento ricompattano le posizioni. Tutto in una transazione con il vincolo di unicità rinviato.
- **Release:** `POST /releases` crea release, supporti, tracce, etichette e crediti in una transazione; un errore su una qualsiasi traccia annulla tutto. La stessa forma servirà all'applicazione degli import (M5).
- **Tracce (D-07, D-22):** `PATCH /releases/:id/tracks/:trackId` con `recordingId` collega la recording e sposta il mapping diretto in `recording_works`, verificando la coerenza con la performance; con `recordingId: null` scollega e copia il contenuto della recording nel mapping diretto. `works` su una traccia con recording è un 422 `TRACK_HAS_RECORDING`.
- **Orfani:** `GET /maintenance/orphans` elenca per tipo (works, performances, recordings, releases, releaseGroups, labels, agents) ciò che non è raggiungibile dalle release possedute; un agente è raggiungibile se ha un credito o un ruolo nel cast su qualcosa di raggiungibile.

| Modulo      | Risorse indicative                                                                                                                                            |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| catalog     | `/works`, `/works/:id`, `/works/:id/tree`, `/works/:id/parts`, `/works/:id/titles`, `/works/:id/catalogue-numbers`, `/works/:id/roles`, `/vocabularies/:name` |
| people      | `/agents`, `/agents/:id`, `/agents/:id/aliases`, `/agents/:id/credits`                                                                                        |
| discography | `/performances`, `/recordings`, `/releases`, `/releases/:id/media`, `/releases/:id/tracks`, `/labels`                                                         |
| library     | `/library/releases`, `/library/files`, `/library/files/:id/links`, `/library/works`                                                                           |
| storage     | `/storage/locations`, `/storage/files/:id/locations`                                                                                                          |
| metadata    | `/metadata/sources`, `/metadata/search`                                                                                                                       |
| system      | `/imports`, `/imports/:id/items`, `/imports/:id/decisions`, `/imports/:id/apply`, `/jobs`, `/maintenance/orphans`                                             |
| —           | `/search?q=` (ricerca trasversale su works, agents, releases)                                                                                                 |

---

## 8. Struttura del repository

```
classical-library-engine/
├── apps/
│   └── api/
│       └── src/
│           ├── modules/        catalog/ people/ discography/ library/ storage/ metadata/ system/
│           ├── worker/         loop dei job, handler per job_type
│           ├── plugins/        auth, errori, openapi, db
│           ├── config.ts       configurazione validata con Zod
│           └── app.ts
├── packages/
│   ├── database/
│   │   ├── src/schema/         un file per schema Postgres + index.ts
│   │   ├── migrations/         generate da drizzle-kit + custom SQL
│   │   ├── seed/               vocabolari, idempotente
│   │   └── drizzle.config.ts
│   ├── metadata-providers/     core/ (interfacce) musicbrainz/ openopus/ wikidata/
│   ├── storage-adapters/       core/ local/ s3/
│   ├── audio/                  wrapper ffprobe/ffmpeg, hashing
│   └── shared/                 tipi comuni, errori, utility date parziali
├── docs/                       SPEC.md, PLAN.md, decisioni
├── docker-compose.yml          postgres:17 (+ servizio api)
├── Dockerfile                  include ffmpeg
├── biome.json
├── pnpm-workspace.yaml
├── package.json
└── README.md
```

I moduli di dominio dipendono dalle interfacce in `*/core`, mai direttamente da SDK di MusicBrainz, S3 o altri provider.

---

## 9. Criteri di accettazione del database

1. Database vuoto creato e migrato da zero con un comando documentato (`pnpm db:migrate`).
2. Seed eseguibile più volte senza duplicare i vocabolari.
3. Creazione di compositore, work, numeri di catalogo BWV/KV/Op. e crediti multipli.
4. Due works di compositori diversi con lo stesso numero d'opus coesistono.
5. Gerarchia `work_parts` arbitraria; impossibile assegnare un padre di un'altra work; impossibile creare un ciclo.
6. _La traviata_ rappresentata con atti, scene, arie e recitativi, personaggi con registro vocale, titoli in italiano e inglese.
7. Una performance de _La traviata_ con direttore, orchestra, coro e cast; impossibile assegnare al cast un personaggio di un'altra opera.
8. Recordings a livello di traccia collegate alla performance e a più `work_parts`; una traccia che copre recitativo + aria.
9. Release con più supporti, tracce ordinate, due etichette con numeri di catalogo diversi.
10. Release track senza recording, con mapping diretto a work/parte; successivo collegamento a una recording che sposta il mapping.
11. Stessa recording riusata da due releases (ristampa rimasterizzata).
12. Possesso di una release in `library_releases`; `owned_works` restituisce esattamente le works raggiungibili.
13. Media file importabile senza match e collegabile in seguito a una release track; file continuo collegato a più tracce con offset.
14. Più location per lo stesso file, con una sola primaria.
15. Agent `ENSEMBLE` senza possibilità di riga in `persons`.
16. Un import non modifica una riga `locked`.
17. Il matching metadata richiede conferma esplicita prima di modificare il catalogo canonico.
18. I tag embedded restano separati dai dati canonici.

---

## 10. Istruzioni operative per il code agent

- Questa specifica è il riferimento di prodotto e dominio. Non appiattire le entità musicali per comodità e non inventare semantiche: se qualcosa non è coperto, segnalalo e annota la scelta in `docs/decisions.md`.
- Lo schema Drizzle TypeScript è la fonte di verità. Le migrazioni si generano con `drizzle-kit generate`; trigger, viste ed estensioni non esprimibili in Drizzle vanno in migrazioni custom (`drizzle-kit generate --custom`). Non modificare migrazioni già applicate.
- Se trovi un bootstrap SQL precedente (v1.0), usalo solo come riferimento: confrontalo con questa specifica e segnala le differenze, non eseguirlo.
- Ogni vincolo marcato "DB" in §6.1 ha un test d'integrazione che verifica il rifiuto del dato non valido.
- I test usano PostgreSQL reale (Testcontainers), mai mock del database.
- Il seed è idempotente (`INSERT … ON CONFLICT (code) DO UPDATE`).
- Niente frontend, player, multiutenza, microservizi o servizi non richiesti.
- Niente credenziali nei JSONB di configurazione né nei log.
- Documenta ogni deviazione dal modello e aggiorna README e test.

Il piano di sviluppo con milestone e task è in [`PLAN.md`](PLAN.md).

---

## 11. Decisioni rinviate

- Entità evento/concerto (programma completo di una serata con più performance).
- Provenienza per singolo campo (`metadata_claims`) e cronologia delle revisioni.
- Inventario fisico LP/CD: condizioni, scaffali, ubicazioni.
- Work family / parent work per cicli e raccolte (es. _Il clavicembalo ben temperato_ come raccolta di works autonome).
- Traduzioni di nomi di agenti oltre agli alias; localizzazione dei vocabolari.
- Più identificativi per fonte per la stessa entità.
- Frontend e player.

---

## 12. Glossario

| Termine          | Definizione                                                             |
| ---------------- | ----------------------------------------------------------------------- |
| Work             | Composizione musicale astratta                                          |
| Work part        | Parte gerarchica: movimento, atto, scena, aria, variazione, …           |
| Dramatic role    | Personaggio di una work teatrale, con registro vocale                   |
| Agent            | Soggetto che riceve crediti: persona, ensemble, organizzazione          |
| Performance      | Interpretazione completa di una work in una certa occasione             |
| Recording        | Oggetto sonoro a livello di traccia, di solito parte di una performance |
| Release group    | Famiglia di edizioni correlate                                          |
| Release          | Edizione discografica specifica                                         |
| Release medium   | Singolo supporto di una release                                         |
| Release track    | Traccia numerata su un supporto                                         |
| Media file       | File audio digitale indicizzato                                         |
| Storage location | Provider/radice di storage                                              |
| File location    | Copia fisica di un media file presso un provider                        |
| Metadata source  | Fonte esterna o interna di identificativi e informazioni                |
| Locked           | Riga modificata manualmente, protetta dagli import                      |

---

## Appendice A — Registro delle decisioni

Decisioni prese nella revisione 1.1 per chiudere ambiguità e incongruenze della v1.0, più quelle emerse durante lo sviluppo (D-19 in poi).

| ID   | Problema nella v1.0                                                                                                                                | Decisione                                                                                                                                                                                    | Motivazione                                                                                                                                          |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-01 | `work_identifiers` indicava due concetti diversi (numeri di catalogo e ID esterni)                                                                 | Numeri di catalogo in `catalog.work_catalogue_numbers`; `metadata.work_identifiers` solo per ID esterni                                                                                      | Un nome, un concetto                                                                                                                                 |
| D-02 | I cataloghi non distinguevano tra legati a un compositore e generici                                                                               | `catalogues.agent_id` nullable                                                                                                                                                               | BWV implica Bach; Op. no                                                                                                                             |
| D-03 | L'indice `(catalogue_id, catalogue_number)` faceva pensare all'unicità                                                                             | Indice non unique; il service avvisa dei duplicati per lo stesso compositore                                                                                                                 | "Op. 27" esiste per molti compositori, e anche per lo stesso compositore la numerazione storica ha duplicati                                         |
| D-04 | Percorsi incoerenti (§8 vs §9) e bootstrap SQL citato ma assente                                                                                   | Struttura monorepo di §8; schema Drizzle come fonte di verità; migrazioni generate + custom SQL                                                                                              | Una sola fonte di verità, nessuna dipendenza da file mancanti                                                                                        |
| D-05 | Semantica recording/traccia non definita (era P1)                                                                                                  | Due livelli: `performances` (interpretazione completa, porta crediti e cast) e `recordings` (livello traccia)                                                                                | Nella classica una sinfonia è un'esecuzione su più tracce; evita di duplicare i crediti su ogni traccia e resta compatibile con MusicBrainz          |
| D-06 | Contraddizione tra "nessun catalogo universale" e flusso d'import                                                                                  | Works non possedute ammesse in tabella; catalogo personale = vista `owned_works`; API filtrata di default; orfani elencati, mai cancellati in automatico                                     | Niente perdita di dati e niente cancellazioni a sorpresa, ma l'esperienza resta "la mia libreria"                                                    |
| D-07 | Mapping traccia ↔ parti non specificato; offset dei file non esplicitati                                                                           | N:M in entrambe le direzioni; una sola fonte di mapping per traccia; `start_ms`/`end_ms` in `file_track_links`                                                                               | Recitativo + aria in una traccia, arie divise, file continui con cue sheet                                                                           |
| D-08 | Remaster e alternate takes rinviati                                                                                                                | Remaster = stessa recording in un'altra release; take alternativa = recording diversa                                                                                                        | Regola semplice, coerente con MusicBrainz; il caso master/remaster esplicito resta rinviato                                                          |
| D-09 | Etichetta singola per release; titolo stampato della traccia non previsto                                                                          | `release_labels` N:M; `release_tracks.title`/`number` come stampati                                                                                                                          | Cofanetti e coedizioni; non perdere l'informazione originale                                                                                         |
| D-10 | Prevenzione dei cicli "da valutare"                                                                                                                | Trigger DB con CTE ricorsiva                                                                                                                                                                 | Costa poco e protegge anche da SQL diretto                                                                                                           |
| D-11 | Ruoli drammatici in `people`, senza registro vocale né vincolo verso la work                                                                       | `catalog.dramatic_roles` con `voice_type_id`; cast su performance con FK composte                                                                                                            | Il personaggio appartiene alla work; la coerenza è garantita dal DB                                                                                  |
| D-12 | Date complete o niente                                                                                                                             | Date parziali (anno/mese/giorno + circa)                                                                                                                                                     | "c. 1685", composizione 1804–1808                                                                                                                    |
| D-13 | Traduzioni dei titoli rinviate                                                                                                                     | `work_titles` in v1                                                                                                                                                                          | Indispensabile per cercare l'opera lirica; costoso da aggiungere dopo                                                                                |
| D-14 | Nessuna autenticazione                                                                                                                             | Bearer token statico da env                                                                                                                                                                  | Single-user non significa API aperta in rete                                                                                                         |
| D-15 | "I dati manuali non devono essere sovrascritti" senza meccanismo                                                                                   | `origin`, `source_id`, `locked` sulle entità canoniche                                                                                                                                       | Meccanismo minimo e verificabile in attesa dei claims per campo                                                                                      |
| D-16 | Job e ricerca senza tecnologia indicata                                                                                                            | Coda su PostgreSQL (`SKIP LOCKED`) e ricerca con `pg_trgm` + `unaccent`                                                                                                                      | Nessuna infrastruttura in più                                                                                                                        |
| D-17 | Coerenza `agent_kind` ↔ sottotipi via service o trigger                                                                                            | FK composta + CHECK                                                                                                                                                                          | Garantita dal DB senza trigger                                                                                                                       |
| D-18 | SHA-256 sull'intero file cambia se si modificano i tag                                                                                             | `sha256` come identità del file, `audio_hash` per trovare duplicati                                                                                                                          | Stessi byte = stesso file; stesso audio = probabile duplicato da rivedere                                                                            |
| D-19 | `credit_roles.context` a valore singolo (`WORK`, `PERFORMANCE`, `RELEASE`, `ANY`) non sapeva dire "esecuzione e pubblicazione ma non composizione" | Tre flag booleani `applies_to_work`, `applies_to_performance`, `applies_to_release`, con CHECK che almeno uno sia vero; i crediti delle recordings usano il flag delle performance           | Produttore e tecnico del suono valgono per registrazione e pubblicazione; con `ANY` sarebbero finiti ammessi anche tra i crediti di una composizione |
| D-20 | `catalogues.agent_id` non si può valorizzare nel seed: i compositori non esistono ancora quando si creano i vocabolari                             | `is_composer_specific` + `composer_name` nel seed; `agent_id` nullable, collegato dal service quando il compositore viene creato o importato; CHECK: un catalogo generico non ha compositore | Il seed resta indipendente dai dati canonici e nessun agente viene creato "per sistema"                                                              |
| D-21 | I DTO avrebbero esposto gli id dei vocabolari, che cambiano tra un'installazione e l'altra                                                         | I vocabolari si scrivono e si leggono per codice (`OPERA`, `C_SHARP_MINOR`); il service traduce in id                                                                                        | I codici sono stabili, leggibili e uguali su ogni database; il client non deve prima scaricare i vocabolari                                          |
| D-22 | Cosa succede al contenuto musicale di una traccia quando si scollega la sua recording                                                              | Il contenuto della recording viene copiato nel mapping diretto della traccia, nella stessa transazione                                                                                       | Simmetrico al collegamento (D-07): la traccia non perde mai la sua musica e `owned_works` non cambia per un'operazione di manutenzione               |
