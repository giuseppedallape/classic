import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/*/src/**/*.test.ts', 'packages/*/src/**/*.test.ts'],
    globalSetup: ['packages/database/src/vitest-global-setup.ts'],
    // l'avvio del container può richiedere qualche secondo al primo pull dell'immagine
    hookTimeout: 120_000,
  },
});
