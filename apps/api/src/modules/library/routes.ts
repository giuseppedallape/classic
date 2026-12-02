import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { decodeCursor, Page, PageQuery } from '../../lib/pagination.ts';
import { PartialDate, problems, Uuid } from '../../lib/schemas.ts';
import { WorkSummary } from '../catalog/schemas.ts';
import { listWorks } from '../catalog/service.ts';
import * as service from './service.ts';

const tags = ['libreria'];
const Ownership = z.enum(['PHYSICAL', 'DIGITAL_PURCHASE', 'RIP', 'OTHER']);
const IsoDate = z.iso.date();
const Entry = z.object({
  releaseId: Uuid,
  title: z.string(),
  displayArtist: z.string().nullable(),
  releaseDate: PartialDate.nullable(),
  ownershipType: Ownership,
  acquiredOn: z.string().nullable(),
  notes: z.string().nullable(),
  createdAt: z.date(),
});
const ReleaseParams = z.object({ releaseId: Uuid });

export const libraryRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/library/releases',
    {
      schema: {
        tags,
        summary: 'Release possedute',
        querystring: PageQuery,
        response: { 200: Page(Entry), ...problems(400) },
      },
    },
    async (req) =>
      service.listOwned(app.db, { limit: req.query.limit, cursor: decodeCursor(req.query.cursor) }),
  );

  app.post(
    '/library/releases',
    {
      schema: {
        tags,
        summary: 'Aggiunge una release alla libreria',
        body: z.object({
          releaseId: Uuid,
          ownershipType: Ownership,
          acquiredOn: IsoDate.nullable().optional(),
          notes: z.string().nullable().optional(),
        }),
        response: { 201: Entry, ...problems(400, 409, 422) },
      },
    },
    async (req, reply) => reply.status(201).send(await service.addOwned(app.db, req.body)),
  );

  app.patch(
    '/library/releases/:releaseId',
    {
      schema: {
        tags,
        summary: 'Modifica il possesso',
        params: ReleaseParams,
        body: z
          .object({
            ownershipType: Ownership,
            acquiredOn: IsoDate.nullable(),
            notes: z.string().nullable(),
          })
          .partial()
          .strict(),
        response: { 200: Entry, ...problems(400, 404) },
      },
    },
    async (req) => service.updateOwned(app.db, req.params.releaseId, req.body),
  );

  app.delete(
    '/library/releases/:releaseId',
    {
      schema: {
        tags,
        summary: 'Toglie una release dalla libreria (il catalogo resta intatto)',
        params: ReleaseParams,
        response: { 204: z.null(), ...problems(404) },
      },
    },
    async (req, reply) => {
      await service.removeOwned(app.db, req.params.releaseId);
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/library/works',
    {
      schema: {
        tags,
        summary: 'Catalogo personale: le works raggiungibili dalle release possedute (D-06)',
        querystring: PageQuery.extend({
          q: z.string().trim().min(1).optional(),
          composerId: Uuid.optional(),
        }),
        response: { 200: Page(WorkSummary), ...problems(400) },
      },
    },
    async (req) =>
      listWorks(app.db, {
        q: req.query.q,
        composerId: req.query.composerId,
        scope: 'owned',
        limit: req.query.limit,
        cursor: decodeCursor(req.query.cursor),
      }),
  );
};
