# syntax=docker/dockerfile:1
FROM node:24-trixie-slim

# ffmpeg/ffprobe per l'analisi audio (M4); flac (metaflac) per la libreria finta dei test
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg flac \
  && rm -rf /var/lib/apt/lists/*
RUN corepack enable pnpm

WORKDIR /app
ENV NODE_ENV=production

# Dipendenze prima del codice, per sfruttare la cache dei layer
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch --prod
COPY . .
RUN pnpm install --offline --frozen-lockfile --prod

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# TypeScript eseguito direttamente da Node (type stripping): nessun passaggio di build
CMD ["node", "apps/api/src/server.ts"]
