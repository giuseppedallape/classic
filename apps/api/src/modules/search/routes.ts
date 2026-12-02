import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { problems, Uuid } from '../../lib/schemas.ts';
import { search } from './service.ts';

const Hit = z.object({ id: Uuid, label: z.string(), matched: z.string(), score: z.number() });

export const searchRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/search',
    {
      schema: {
        tags: ['ricerca'],
        summary:
          'Ricerca trasversale su works (titoli), agenti (nomi e alias) e release (titolo, artista)',
        description: 'Ignora accenti e maiuscole, tollera refusi (trigram).',
        querystring: z.object({
          q: z.string().trim().min(2).max(200),
          limit: z.coerce.number().int().min(1).max(50).default(10),
        }),
        response: {
          200: z.object({ works: z.array(Hit), agents: z.array(Hit), releases: z.array(Hit) }),
          ...problems(400),
        },
      },
    },
    async (req) => search(app.db, req.query.q, req.query.limit),
  );
};
