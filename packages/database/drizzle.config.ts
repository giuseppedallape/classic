import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  schemaFilter: ['metadata', 'people', 'catalog', 'discography', 'library', 'storage', 'system'],
  dbCredentials: { url: process.env.DATABASE_URL ?? '' },
});
