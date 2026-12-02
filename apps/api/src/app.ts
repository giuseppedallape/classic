import type { Db } from '@classic/database';
import { APP_NAME } from '@classic/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { Config } from './config.ts';
import { catalogRoutes } from './modules/catalog/routes.ts';
import { discographyRoutes } from './modules/discography/routes.ts';
import { libraryRoutes } from './modules/library/routes.ts';
import { maintenanceRoutes } from './modules/maintenance/routes.ts';
import { peopleRoutes } from './modules/people/routes.ts';
import { searchRoutes } from './modules/search/routes.ts';
import { vocabularyRoutes } from './modules/vocabularies/routes.ts';
import { registerAuth } from './plugins/auth.ts';
import { registerErrorHandling } from './plugins/errors.ts';
import { registerOpenApi } from './plugins/openapi.ts';

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
  }
}

export type App = FastifyInstance;

export async function buildApp(
  config: Pick<Config, 'LOG_LEVEL' | 'API_TOKEN'>,
  db: Db,
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: config.LOG_LEVEL, redact: ['req.headers.authorization'] },
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('db', db);

  registerErrorHandling(app);
  registerAuth(app, config.API_TOKEN);
  await registerOpenApi(app);

  // Pubblico (D-14): serve a Docker e ai controlli di salute.
  app.get('/health', { schema: { hide: true } }, async () => ({ status: 'ok', service: APP_NAME }));

  await app.register(vocabularyRoutes, { prefix: '/api/v1' });
  await app.register(peopleRoutes, { prefix: '/api/v1' });
  await app.register(catalogRoutes, { prefix: '/api/v1' });
  await app.register(discographyRoutes, { prefix: '/api/v1' });
  await app.register(libraryRoutes, { prefix: '/api/v1' });
  await app.register(maintenanceRoutes, { prefix: '/api/v1' });
  await app.register(searchRoutes, { prefix: '/api/v1' });

  return app;
}
