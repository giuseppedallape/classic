import type { TestProject } from 'vitest/node';
import { startTestDatabase } from './testing.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

/** Un solo container PostgreSQL per l'intera esecuzione dei test. */
export default async function setup(project: TestProject) {
  const db = await startTestDatabase();
  project.provide('databaseUrl', db.url);
  return () => db.stop();
}
