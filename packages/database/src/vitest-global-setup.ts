import type { TestProject } from 'vitest/node';
import { startTestCluster } from './testing.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    adminUrl: string;
  }
}

/** Un solo container PostgreSQL per l'intera esecuzione dei test. */
export default async function setup(project: TestProject) {
  const cluster = await startTestCluster();
  project.provide('adminUrl', cluster.adminUrl);
  return () => cluster.stop();
}
