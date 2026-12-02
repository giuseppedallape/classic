import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { problems, Uuid } from '../../lib/schemas.ts';
import { findOrphans, ORPHAN_TYPES } from './service.ts';

const Group = z.object({
  total: z.number().int(),
  items: z.array(z.object({ id: Uuid, label: z.string() })),
});

export const maintenanceRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/maintenance/orphans',
    {
      schema: {
        tags: ['manutenzione'],
        summary:
          'Entità del catalogo non raggiungibili dalla libreria (mai cancellate in automatico)',
        querystring: z.object({
          types: z
            .string()
            .optional()
            .describe(`Elenco separato da virgole tra: ${ORPHAN_TYPES.join(', ')}`)
            .transform((s, ctx) => {
              if (!s) return [...ORPHAN_TYPES];
              const list = s.split(',').map((x) => x.trim());
              const bad = list.filter((x) => !(ORPHAN_TYPES as readonly string[]).includes(x));
              if (bad.length) {
                ctx.addIssue({ code: 'custom', message: `tipi sconosciuti: ${bad.join(', ')}` });
                return z.NEVER;
              }
              return list as (typeof ORPHAN_TYPES)[number][];
            }),
          limit: z.coerce.number().int().min(1).max(1000).default(100),
        }),
        response: { 200: z.partialRecord(z.enum(ORPHAN_TYPES), Group), ...problems(400) },
      },
    },
    async (req) => findOrphans(app.db, req.query.types, req.query.limit),
  );
};
