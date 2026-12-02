import { schema } from '@classic/database';
import { asc } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { notFound } from '../../lib/errors.ts';
import { problems } from '../../lib/schemas.ts';

const VOCABULARIES = {
  'work-types': schema.workTypes,
  'work-part-types': schema.workPartTypes,
  'musical-keys': schema.musicalKeys,
  'musical-periods': schema.musicalPeriods,
  'voice-types': schema.voiceTypes,
  genres: schema.genres,
  instruments: schema.instruments,
  catalogues: schema.catalogues,
  'credit-roles': schema.creditRoles,
  'metadata-sources': schema.metadataSources,
} as const;
type VocabularyName = keyof typeof VOCABULARIES;
const NAMES = Object.keys(VOCABULARIES) as [VocabularyName, ...VocabularyName[]];

const Entry = z.looseObject({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
});

export const vocabularyRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/vocabularies',
    {
      schema: {
        tags: ['vocabolari'],
        summary: 'Elenco dei vocabolari',
        response: { 200: z.object({ items: z.array(z.enum(NAMES)) }) },
      },
    },
    async () => ({ items: NAMES }),
  );

  app.get(
    '/vocabularies/:name',
    {
      schema: {
        tags: ['vocabolari'],
        summary: 'Voci di un vocabolario',
        params: z.object({ name: z.string() }),
        response: { 200: z.object({ items: z.array(Entry) }), ...problems(404) },
      },
    },
    async (req) => {
      const table = VOCABULARIES[req.params.name as VocabularyName] as unknown as
        | (PgTable & { code: AnyPgColumn })
        | undefined;
      if (!table) throw notFound('Il vocabolario', req.params.name);
      const rows = await app.db
        .select()
        .from(table as never)
        .orderBy(asc(table.code));
      return { items: rows as z.infer<typeof Entry>[] };
    },
  );
};
