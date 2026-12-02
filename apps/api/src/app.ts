import { APP_NAME } from '@classic/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config.ts';

export function buildApp(config: Pick<Config, 'LOG_LEVEL'>): FastifyInstance {
  const app = Fastify({
    logger: {
      level: config.LOG_LEVEL,
      redact: ['req.headers.authorization'],
    },
  });

  // Pubblico (D-14): serve a Docker e ai controlli di salute.
  app.get('/health', async () => ({ status: 'ok', service: APP_NAME }));

  return app;
}
