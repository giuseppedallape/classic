import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';

/** Immagine usata nei test: la stessa di docker-compose.yml. */
export const TEST_POSTGRES_IMAGE = 'postgres:17-alpine';

export interface TestDatabase {
  url: string;
  stop: () => Promise<void>;
}

/**
 * Avvia un PostgreSQL usa e getta. I test non usano mai mock del database (SPEC §10).
 * In M1 qui verranno applicate anche le migrazioni.
 */
export async function startTestDatabase(): Promise<TestDatabase> {
  const container: StartedPostgreSqlContainer = await new PostgreSqlContainer(TEST_POSTGRES_IMAGE)
    .withDatabase('classic_test')
    .withUsername('classic')
    .withPassword('classic')
    .start();
  return {
    url: container.getConnectionUri(),
    stop: async () => {
      await container.stop();
    },
  };
}
