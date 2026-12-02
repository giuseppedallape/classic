# Classical Music Library Engine — Piano di sviluppo

> Riferimento di dominio: [`SPEC.md`](SPEC.md) v1.1. Questo piano dice **in che ordine** costruire; la specifica dice **cosa**.

## Principi

- **Prima il modello dati, poi le API, poi le integrazioni.** Ogni milestone poggia su quella precedente già testata.
- **Ogni milestone si chiude con qualcosa di eseguibile e verificato**: comando documentato, test verdi in CI.
- **Verticale prima che orizzontale:** dalla M2 in poi ogni modulo si chiude end-to-end (schema → service → API → test) prima di passare al successivo.
- **Niente scorciatoie sul dominio:** se un task fa emergere un'ambiguità, si annota in `docs/decisions.md` e si sceglie esplicitamente.

## Panoramica

| #   | Milestone                      | Risultato                                                            | Dipende da             |
| --- | ------------------------------ | -------------------------------------------------------------------- | ---------------------- |
| M0  | Fondamenta del repository      | Monorepo che compila, testa e gira in Docker                         | —                      |
| M1  | Schema del database            | Tutti gli schemi, vincoli, trigger, seed; criteri §9 coperti da test | M0                     |
| M2  | API core: catalog + people     | CRUD, albero delle parti, ricerca, auth, OpenAPI                     | M1                     |
| M3  | API discography + library      | Performance, recordings, releases, possesso, `owned_works`           | M2                     |
| M4  | Storage e file audio           | Adapter local/S3, scanner, FFprobe, hash, coda job                   | M1 (in parallelo a M3) |
| M5  | Import assistito delle release | Provider MusicBrainz, revisione e applicazione                       | M3, M4 (coda job)      |
| M6  | Matching file ↔ tracce         | Proposte automatiche e conferma                                      | M4, M5                 |
| M7  | Arricchimento e manutenzione   | Open Opus, Wikidata, verifica copie, orfani, backup                  | M5                     |
| M8  | Rilascio v1                    | Documentazione, immagine Docker, dati demo                           | tutte                  |

---

## M0 — Fondamenta del repository

**Obiettivo:** uno scheletro su cui ogni task successivo può solo aggiungere codice.

- [x] `git init`, `.gitignore`.
- [ ] Licenza (proposta: AGPL-3.0 per un self-hosted open source; MIT se preferisci la massima permissività): da scegliere.
- [x] pnpm workspaces con `apps/api`, `packages/shared` e `packages/database`; `audio`, `storage-adapters` e `metadata-providers` nascono nelle loro milestone.
- [x] TypeScript strict con `tsconfig` base condiviso; ESM; Node 24 LTS fissato in `.nvmrc` ed `engines`.
- [x] Biome per lint e formattazione.
- [x] Vitest configurato a livello workspace; helper Testcontainers che avvia `postgres:17` (l'applicazione delle migrazioni arriva in M1).
- [x] `docker-compose.yml` con `postgres:17` (volume persistente) e `Dockerfile` dell'API con ffmpeg.
- [x] Configurazione validata con Zod (`DATABASE_URL`, `API_TOKEN`, `LOG_LEVEL`, …) e `.env.example`.
- [x] App Fastify minima con `/health`.
- [x] CI (GitHub Actions): install, lint, typecheck, test.
- [x] `CLAUDE.md` alla radice: comandi principali e rimando a `docs/SPEC.md`.
- [x] Script `pnpm fixtures:library` che lancia `tools/fake-library/generate.mjs` (già pronto); in CI installa `ffmpeg` e `flac` e genera la libreria prima dei test.

**Fatto quando:** `pnpm install && pnpm lint && pnpm typecheck && pnpm test` passano in locale e in CI; `docker compose up` risponde su `/health`.

---

## M1 — Schema del database

**Obiettivo:** il modello dati completo, con ogni vincolo dimostrato da un test. È la milestone più importante: tutto il resto si appoggia qui.

### Task

1. **Utility condivise di schema** in `packages/database`: helper per colonne di provenienza, timestamp, date parziali (colonne + CHECK), vocabolari.
2. **Schema per schema** (un file ciascuno), nell'ordine delle dipendenze:
   `metadata` (sources) → `people` → `catalog` → `discography` → `library` → `storage` → `system`, poi le tabelle `metadata.*_identifiers`.
3. **Migrazione iniziale generata** con `drizzle-kit generate`; revisione manuale dell'SQL.
4. **Migrazione custom** (`--custom`) per:
   - estensioni `pg_trgm`, `unaccent`;
   - trigger anti-ciclo su `work_parts`;
   - vista `library.owned_works`;
   - vista `discography.recording_effective_credits`;
   - eventuali CHECK o indici che Drizzle non esprime.
5. **Seed idempotente** dei vocabolari: work types, work part types, musical keys, periods, voice types, credit roles (con contesto), cataloghi principali (BWV, KV, RV, HWV, TWV, D, Hob., WoO, Op., BuxWV, Sz, …), metadata sources, generi e strumenti di base.
6. **Test d'integrazione**: uno per ogni vincolo "DB" in SPEC §6.1, più gli scenari dei criteri di accettazione §9 che riguardano solo il database (1–12, 14–15).
7. **Fixture di dominio** riutilizzabili, costruite dalla sezione `works` di `tools/fake-library/manifest.json` (stessi dati della libreria finta): _La traviata_ (atti, scene, numeri, personaggi), Beethoven 5 e 7 (performance + recordings), _Variazioni Goldberg_, Chopin/Beethoven op. 27, Vivaldi RV 269/315/293/297.
8. Comandi `pnpm db:generate`, `db:migrate`, `db:seed`, `db:reset` documentati nel README.

**Fatto quando:** da database vuoto `db:migrate` + doppio `db:seed` funzionano; i test coprono tutti i vincoli DB; le fixture si caricano senza errori.

**Rischio principale:** volere tutto lo schema in una sola PR. Proposta: una PR per schema Postgres, ognuna con i suoi test.

**Avanzamento**

- [x] M1.1 — helper di schema; `metadata.metadata_sources`; schema `people`; seed di fonti e ruoli; database di test clonati da template; controllo in CI che schema e migrazioni siano allineati (`pnpm db:check-sync`).
- [x] M1.2 — schema `catalog` (works, parti con trigger anti-ciclo, titoli, cataloghi, personaggi, vocabolari) + estensioni `pg_trgm`/`unaccent`.
- [x] M1.3 — schema `discography` + vista `recording_effective_credits`.
- [x] M1.4 — schemi `library` e `storage` + viste `owned_works` e `owned_work_releases`.
- [x] M1.5 — schema `system` (coda dei job, voci di import ad albero) e tabelle `metadata.*_identifiers`.
- [x] M1.6 — fixture di dominio dal manifest della libreria finta (`loadFakeLibrary`); criteri di accettazione §9 verificati sull'intera libreria (`acceptance.test.ts`). I criteri 13, 14 e 16 sono coperti dai test di `library`/`storage` e, per il `locked`, lo saranno dall'import (M5).

**M1 completata il 2026-12-02.**

---

## M2 — API core: catalog + people

**Obiettivo:** gestire a mano composizioni e persone, con tutte le regole del service.

- [x] Plugin trasversali: auth Bearer, errori RFC 9457, OpenAPI da Zod su `/api/v1/docs`, paginazione a cursore, accesso al DB con transazioni.
- [x] Convenzione di modulo: `routes.ts` (HTTP), `schemas.ts` (DTO Zod), `service.ts` (regole e query Drizzle). Il `repository.ts` separato si è rivelato un passacarte: le query restano nel service finché un modulo non le condivide.
- [x] **people:** CRUD agents con sottotipi persona/ensemble, alias, elenco dei crediti di un agente.
- [x] **catalog:** CRUD works, titoli, numeri di catalogo (con avviso sui duplicati per compositore), crediti con validazione del contesto del ruolo, generi e strumenti.
- [x] **work_parts:** creazione, spostamento (cambio padre e riordino dei fratelli in transazione), cancellazione di un sottoalbero, `GET /works/:id/tree`.
- [x] **dramatic_roles** di una work.
- [x] Regola `locked`: ogni update via API imposta `locked = true` (agents, works, work_parts: le tabelle con provenienza).
- [x] `GET /vocabularies/:name`.
- [x] `GET /search?q=` su works (titoli + alias), agents (nomi + alias), con `unaccent` e trigram.

**Fatto quando:** si può costruire _La traviata_ interamente via API (test e2e su Fastify `inject`); l'OpenAPI è valido.

**M2 completata il 2026-12-02:** _La traviata_ è costruita via API dal manifest della libreria finta (`catalog.test.ts`); l'OpenAPI 3.1 è validato in `app.test.ts`.

---

## M3 — API discography + library

**Obiettivo:** registrare a mano una release posseduta e vedere il proprio catalogo personale.

- [x] **labels**, **release_groups**, **releases** con supporti, tracce, etichette N:M e crediti.
- [x] **performances** con crediti e cast (validazione della coerenza personaggio ↔ work).
- [x] **recordings** con mapping a works/parts; regola di coerenza con la performance.
- [x] Collegamento traccia ↔ recording con spostamento automatico del mapping diretto (D-07).
- [x] Endpoint composito per creare una release completa (supporti + tracce) in una sola richiesta: sarà riusato dall'import.
- [x] **library:** aggiunta/rimozione del possesso, `GET /library/works` su `owned_works`, filtro `scope` su `/works`.
- [x] `GET /maintenance/orphans`.
- [x] Ricerca estesa a recordings e releases.

**Fatto quando:** i criteri di accettazione 6–12 passano anche via API.

**M3 completata il 2026-12-02:** i criteri 6–12 sono percorsi interamente via API in `apps/api/src/modules/discography/discography.test.ts`, compresi i rifiuti (personaggio di un'altra opera, recording incoerente con la performance, release creata a metà).

---

## M4 — Storage e file audio

**Obiettivo:** indicizzare una cartella di FLAC/MP3 e sapere cosa c'è dentro, senza ancora identificarlo. Può procedere in parallelo a M3.

- [ ] Interfaccia `StorageAdapter`: `list(prefix)`, `stat(key)`, `openRead(key)`, `exists(key)`.
- [ ] Adapter `local` (con protezione contro path traversal fuori dalla radice) e adapter `s3` (testato con MinIO in Testcontainers).
- [ ] Validazione di `storage_locations.configuration` con Zod; credenziali solo da variabili d'ambiente.
- [ ] Coda job su `system.jobs`: worker in-process, `SKIP LOCKED`, retry con backoff, concorrenza configurabile, arresto pulito.
- [ ] Package `audio`: wrapper FFprobe (dati tecnici + tag), `sha256` in streaming, `audio_hash` via ffmpeg.
- [ ] Job `FILE_SCAN`: nuovi file → `media_files` + `file_locations`; file già noti → solo nuova location; analisi → `file_analysis`.
- [ ] API: CRUD storage locations, avvio scan, elenco file con filtri di stato, copie di un file, probabili duplicati (`audio_hash`).

**Fatto quando:** uno scan della libreria finta (`tools/fake-library/out`) produce esattamente i file, i dati tecnici, i tag e gli `sha256` di `out/_index.json`; la copia identica diventa una seconda location; il file ritaggato è segnalato come probabile duplicato; i tre file rotti finiscono in `ERROR` senza fermare lo scan e i file non audio vengono ignorati; un secondo scan non crea duplicati; la stessa cartella su MinIO aggiunge location senza nuovi `media_files`.

---

## M5 — Import assistito delle release (MusicBrainz)

**Obiettivo:** da un MBID di release a una release posseduta nel catalogo, con revisione umana.

- [ ] Interfaccia `MetadataProvider`: `searchReleases`, `getRelease`, `getRecording`, `getWork`, `getArtist`; output normalizzato validato con Zod.
- [ ] Client MusicBrainz: rate limit a 1 richiesta/s, `User-Agent` con nome applicazione e contatto **configurabili via env** (MusicBrainz li richiede; il valore lo sceglie l'utente), cache delle risposte grezze.
- [ ] Normalizzazione MusicBrainz → albero di `import_items`: release, media, tracce, recordings, works (incluse le relazioni work ↔ parti), artisti, etichette.
- [ ] **Matching** con entità interne: prima per identificativo esterno, poi per similarità (trigram su nomi/titoli, date, numeri di catalogo); `match_score` spiegabile (componenti salvate nel payload).
- [ ] **Raggruppamento in performance:** le recordings MusicBrainz della stessa work con gli stessi interpreti principali vengono proposte come una sola performance (euristica, sempre da confermare).
- [ ] API di revisione: elenco item ad albero, decisioni singole e in blocco, `apply` transazionale e idempotente, rispetto di `locked`.
- [ ] Creazione del possesso secondo `params.owned`.
- [ ] Test con risposte MusicBrainz registrate (fixture JSON), nessuna chiamata di rete in CI.

**Fatto quando:** importando una release d'opera reale (fixture registrata) si ottengono works con parti, performance con cast, recordings, tracce e possesso; reimportarla non duplica nulla; una riga `locked` resta intatta.

**Rischio principale:** in MusicBrainz la qualità dei dati della classica è variabile (gerarchie di works incomplete, interpreti mancanti). Per questo l'import propone e non impone; serve un modo comodo per correggere a mano dopo l'apply (già disponibile da M2–M3).

---

## M6 — Matching file ↔ tracce

**Obiettivo:** collegare i file indicizzati alle tracce delle release possedute.

- [ ] Job `FILE_MATCH`: candidati per MBID nei tag (match quasi certo), poi per album/disco/numero traccia/durata (tolleranza configurabile) e titolo.
- [ ] Supporto ai file continui con cue sheet: parsing del `.cue` accanto al file o embedded; proposta di link con `start_ms`/`end_ms`.
- [ ] Proposte salvate come `import_items` (`entity_type = FILE_TRACK_LINK`), stesso flusso di revisione di M5.
- [ ] Conferma per intera release ("questi 12 file sono il CD 1").
- [ ] API: file non abbinati, proposte, conferma/rifiuto, collegamento manuale.

**Fatto quando:** sulla libreria finta, con le release del manifest già a catalogo, le proposte coincidono con gli `expect` di `_index.json`: `beethoven-sym-flac` e `-mp3-partial` si abbinano per MBID; Traviata, op. 27 e Schubert per tag e durata; `vivaldi-untagged` riceve proposte per durata e posizione; le Goldberg ricevono 32 link con gli offset del cue; la compilation Mozart resta `UNMATCHED` o con proposte a basso punteggio. Il criterio di accettazione 13 passa.

---

## M7 — Arricchimento e manutenzione

- [ ] Provider **Open Opus**: compositori, periodi, generi, works popolari (utile per titoli e periodi).
- [ ] Provider **Wikidata**: identificativi, date di nascita/morte, alias multilingua, numeri di catalogo.
- [ ] Job `LOCATION_VERIFY` periodico (pianificato dal worker, senza cron esterno).
- [ ] Strumenti per gli orfani: elenco ed eliminazione esplicita con anteprima.
- [ ] Unione di duplicati (merge di due agents o due works) con aggiornamento dei riferimenti in transazione.
- [ ] Documentazione di backup e ripristino (`pg_dump` + note sullo storage).

---

## M8 — Rilascio v1

- [ ] README completo: installazione con Docker, configurazione, primo import, esempi di API.
- [ ] Immagine Docker pubblicata, healthcheck, migrazioni all'avvio (opzionali via flag).
- [ ] Dataset demo caricabile (`pnpm db:demo`).
- [ ] Verifica finale di tutti i criteri di SPEC §9.
- [ ] `CHANGELOG.md`, tag `v1.0.0`.

---

## Dopo la v1 (non pianificato)

Frontend; provenienza per campo (`metadata_claims`); eventi/concerti; inventario fisico; work family; player/streaming. Si riparte dalle "Decisioni rinviate" di SPEC §11.

---

## Primo task per il code agent

> **Task M0 + avvio M1**
> 1. Leggi `docs/SPEC.md` e questo piano.
> 2. Completa M0 per intero e verifica i criteri "Fatto quando".
> 3. In `packages/database` implementa gli helper di schema (provenienza, timestamp, date parziali, vocabolari) e gli schemi `metadata` (solo `metadata_sources`) e `people`, con migrazione generata, seed dei vocabolari relativi e test d'integrazione per: coerenza `agent_kind` ↔ sottotipi, CHECK delle date parziali, idempotenza del seed.
> 4. Fermati e riporta: cosa è stato fatto, deviazioni dalla specifica, ambiguità incontrate.
> 5. Non implementare altri schemi, API di dominio, frontend o integrazioni esterne in questo task.
