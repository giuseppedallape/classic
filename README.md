# Classical Music Library Engine

Backend open source e self-hosted per catalogare una libreria musicale personale, con priorità a musica classica e opera: composizioni con struttura completa (atti, scene, arie, movimenti), esecuzioni, registrazioni, pubblicazioni e file audio su storage locale o S3.

> Stato: in sviluppo. Completate M0–M3: modello dati, API di catalogo, persone, discografia e libreria personale, documentazione su `/api/v1/docs`. Prossima M4 (storage e file audio). Vedi [`docs/PLAN.md`](docs/PLAN.md).

## Documentazione

- [`docs/SPEC.md`](docs/SPEC.md): specifica di dominio e modello dati
- [`docs/PLAN.md`](docs/PLAN.md): piano di sviluppo
- [`tools/fake-library/`](tools/fake-library/README.md): libreria musicale finta per i test

## Avvio con Docker

```bash
cp .env.example .env
# imposta API_TOKEN in .env, ad esempio con: openssl rand -hex 32
docker compose up -d --build
curl http://127.0.0.1:3000/health
```

## Sviluppo

Requisiti: Node ≥ 22.18 (consigliato 24, vedi `.nvmrc`), pnpm via `corepack enable pnpm`, Docker per i test, `ffmpeg` e `flac` per la libreria finta.

```bash
pnpm install
docker compose up -d db   # solo il database
pnpm dev                  # API su http://localhost:3000
pnpm lint && pnpm typecheck && pnpm test
```
