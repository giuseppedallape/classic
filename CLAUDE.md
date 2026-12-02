# Classical Music Library Engine

Backend self-hosted per catalogare una libreria musicale personale (classica e opera).

- **Specifica di dominio:** `docs/SPEC.md`, il riferimento per ogni scelta sul modello dati. Le decisioni sono numerate D-xx (Appendice A); se ne prendi una nuova, aggiungila lì.
- **Piano:** `docs/PLAN.md` (milestone M0–M8 con i criteri "Fatto quando").
- **Libreria finta per i test:** `tools/fake-library/` (vedi il suo README).

## Comandi

```bash
pnpm install
pnpm lint            # Biome (pnpm format per correggere)
pnpm typecheck       # tsc 7 su tutti i pacchetti
pnpm test            # Vitest; avvia un PostgreSQL 17 via Testcontainers (serve Docker)
pnpm dev             # API con --watch, legge .env
pnpm fixtures:library  # genera tools/fake-library/out (serve ffmpeg + metaflac)
pnpm db:generate     # nuova migrazione dallo schema Drizzle (rivedi sempre l'SQL generato)
pnpm db:check-sync   # fallisce se schema e migrazioni divergono (gira in CI)
pnpm db:migrate      # applica le migrazioni a DATABASE_URL
pnpm db:seed         # popola i vocabolari (idempotente)
docker compose up -d --build   # postgres + api; richiede API_TOKEN in .env
```

## Convenzioni

- Monorepo pnpm: `apps/api`, `packages/*` (`@classic/<nome>`), pacchetti interni esportano direttamente `src/*.ts`.
- **Niente build:** Node esegue TypeScript con il type stripping. Quindi solo sintassi cancellabile (`erasableSyntaxOnly`: niente `enum`, `namespace`, parameter properties) e import relativi con estensione `.ts`.
- Configurazione solo da variabili d'ambiente, validata con Zod in `apps/api/src/config.ts`. Mai stampare valori di segreti.
- Test d'integrazione contro PostgreSQL reale, mai mock del database. Un container per esecuzione (`packages/database/src/vitest-global-setup.ts`) prepara un database template migrato e con il seed; ogni file di test ne clona uno suo con `createTestDatabase()` (in `beforeAll`, con `drop()` in `afterAll`).
- Ogni vincolo del database ha un test che verifica il rifiuto con `expectPgError(fn, PG.CHECK_VIOLATION, 'nome_vincolo')`: dai sempre un nome esplicito ai vincoli.
- Nei CHECK un'espressione che vale NULL fa **passare** il vincolo: ogni confronto su una colonna nullable va protetto con `is not null` esplicito (bug già trovato in `file_track_links_offsets_valid`). Scrivi sempre il test del caso con il NULL.
- Schema Drizzle in `packages/database/src/schema/<schema-postgres>.ts`; colonne con nome snake_case esplicito, chiavi TS in camelCase. Helper comuni (provenienza, date parziali, vocabolari, `inList`) in `_helpers.ts`.
- Le migrazioni generate non si modificano dopo il merge; trigger, viste ed estensioni vanno in migrazioni custom (`pnpm --filter @classic/database exec drizzle-kit generate --custom --name <nome>`).
- Testi rivolti all'utente, commenti e documentazione in italiano; identificatori in inglese.
- API in `apps/api/src/modules/<modulo>/`: `routes.ts` (HTTP), `schemas.ts` (DTO Zod), `service.ts` (regole e query). Errori come `AppError` (`lib/errors.ts`) o lasciati salire dal database: il plugin `plugins/errors.ts` li traduce in problem+json. Ogni update via API imposta `locked = true`. Attenzione: Drizzle rifiuta un `.set({})` vuoto e nelle `sql` dentro una select scrive le colonne senza tabella (dentro una subquery qualificale a mano).
- Test dell'API con `createTestApi()` (`apps/api/src/test-helpers.ts`): app Fastify vera su un database clonato, richieste con `inject`; `loadFakeLibrary(db)` per partire dai dati della libreria finta. Per vedere lo stack di un 500 nei test: `TEST_LOG_LEVEL=error pnpm test`.
- Non introdurre frontend, player, multiutenza, microservizi o infrastruttura non prevista dalla specifica.
