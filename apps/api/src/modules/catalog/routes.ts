import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { decodeCursor, Page, PageQuery } from '../../lib/pagination.ts';
import { IdParams, problems, Uuid } from '../../lib/schemas.ts';
import * as parts from './parts.ts';
import * as roles from './roles.ts';
import {
  CatalogueNumberCreate,
  CatalogueNumberCreated,
  DramaticRole,
  DramaticRoleCreate,
  DramaticRolePatch,
  GenresPut,
  InstrumentsPut,
  Part,
  PartCreate,
  PartNode,
  PartPatch,
  WorkCreate,
  WorkCredit,
  WorkCreditCreate,
  WorkDetail,
  WorkPatch,
  WorkSummary,
  WorkTitle,
  WorkTitleCreate,
} from './schemas.ts';
import * as service from './service.ts';

const tags = ['composizioni'];
const noContent = { 204: z.null() };
const PartParams = z.object({ id: Uuid, partId: Uuid });
const RoleParams = z.object({ id: Uuid, roleId: Uuid });
const TitleParams = z.object({ id: Uuid, titleId: Uuid });
const NumberParams = z.object({ id: Uuid, numberId: Uuid });
const CreditParams = z.object({ id: Uuid, creditId: Uuid });

export const catalogRoutes: FastifyPluginAsyncZod = async (app) => {
  const db = () => app.db;

  // ---------- works ----------

  app.get(
    '/works',
    {
      schema: {
        tags,
        summary: 'Elenco delle works possedute (o tutte con scope=all), in ordine di titolo',
        querystring: PageQuery.extend({
          q: z
            .string()
            .trim()
            .min(1)
            .optional()
            .describe('Contiene (titolo o titoli alternativi, senza accenti)'),
          composerId: Uuid.optional(),
          scope: z
            .enum(['owned', 'all'])
            .default('owned')
            .describe('owned: catalogo personale (D-06); all: anche le works non possedute'),
        }),
        response: { 200: Page(WorkSummary), ...problems(400) },
      },
    },
    async (req) =>
      service.listWorks(db(), {
        q: req.query.q,
        composerId: req.query.composerId,
        scope: req.query.scope,
        limit: req.query.limit,
        cursor: decodeCursor(req.query.cursor),
      }),
  );

  app.post(
    '/works',
    {
      schema: {
        tags,
        summary: 'Crea una work',
        body: WorkCreate,
        response: { 201: WorkDetail, ...problems(400, 422) },
      },
    },
    async (req, reply) => reply.status(201).send(await service.createWork(db(), req.body)),
  );

  app.get(
    '/works/:id',
    {
      schema: {
        tags,
        summary: 'Dettaglio di una work con titoli, cataloghi, crediti, generi e strumenti',
        params: IdParams,
        response: { 200: WorkDetail, ...problems(404) },
      },
    },
    async (req) => service.getWork(db(), req.params.id),
  );

  app.patch(
    '/works/:id',
    {
      schema: {
        tags,
        summary: 'Modifica una work (la riga diventa locked)',
        params: IdParams,
        body: WorkPatch,
        response: { 200: WorkDetail, ...problems(400, 404, 422) },
      },
    },
    async (req) => service.updateWork(db(), req.params.id, req.body),
  );

  app.delete(
    '/works/:id',
    {
      schema: {
        tags,
        summary: 'Elimina una work non referenziata da esecuzioni o tracce',
        params: IdParams,
        response: { ...noContent, ...problems(404, 409) },
      },
    },
    async (req, reply) => {
      await service.deleteWork(db(), req.params.id);
      return reply.status(204).send(null);
    },
  );

  // ---------- titoli ----------

  app.get(
    '/works/:id/titles',
    {
      schema: {
        tags,
        summary: 'Titoli alternativi',
        params: IdParams,
        response: { 200: z.object({ items: z.array(WorkTitle) }), ...problems(404) },
      },
    },
    async (req) => {
      await service.assertWork(db(), req.params.id);
      return { items: await service.listTitles(db(), req.params.id) };
    },
  );
  app.post(
    '/works/:id/titles',
    {
      schema: {
        tags,
        summary: 'Aggiunge un titolo (un primario per lingua)',
        params: IdParams,
        body: WorkTitleCreate,
        response: { 201: WorkTitle, ...problems(400, 404, 409, 422) },
      },
    },
    async (req, reply) =>
      reply.status(201).send(await service.addTitle(db(), req.params.id, req.body)),
  );
  app.delete(
    '/works/:id/titles/:titleId',
    {
      schema: {
        tags,
        summary: 'Rimuove un titolo',
        params: TitleParams,
        response: { ...noContent, ...problems(404) },
      },
    },
    async (req, reply) => {
      await service.deleteTitle(db(), req.params.id, req.params.titleId);
      return reply.status(204).send(null);
    },
  );

  // ---------- numeri di catalogo ----------

  app.post(
    '/works/:id/catalogue-numbers',
    {
      schema: {
        tags,
        summary:
          'Aggiunge un numero di catalogo; avvisa se lo stesso compositore ha già quel numero',
        params: IdParams,
        body: CatalogueNumberCreate,
        response: { 201: CatalogueNumberCreated, ...problems(400, 404, 409, 422) },
      },
    },
    async (req, reply) =>
      reply.status(201).send(await service.addCatalogueNumber(db(), req.params.id, req.body)),
  );
  app.delete(
    '/works/:id/catalogue-numbers/:numberId',
    {
      schema: {
        tags,
        summary: 'Rimuove un numero di catalogo',
        params: NumberParams,
        response: { ...noContent, ...problems(404) },
      },
    },
    async (req, reply) => {
      await service.deleteCatalogueNumber(db(), req.params.id, req.params.numberId);
      return reply.status(204).send(null);
    },
  );

  // ---------- crediti ----------

  app.post(
    '/works/:id/credits',
    {
      schema: {
        tags,
        summary: 'Aggiunge un credito (solo ruoli che si applicano alle composizioni)',
        params: IdParams,
        body: WorkCreditCreate,
        response: { 201: WorkCredit, ...problems(400, 404, 409, 422) },
      },
    },
    async (req, reply) =>
      reply.status(201).send(await service.addCredit(db(), req.params.id, req.body)),
  );
  app.delete(
    '/works/:id/credits/:creditId',
    {
      schema: {
        tags,
        summary: 'Rimuove un credito',
        params: CreditParams,
        response: { ...noContent, ...problems(404) },
      },
    },
    async (req, reply) => {
      await service.deleteCredit(db(), req.params.id, req.params.creditId);
      return reply.status(204).send(null);
    },
  );

  // ---------- generi e strumenti ----------

  app.put(
    '/works/:id/genres',
    {
      schema: {
        tags,
        summary: 'Sostituisce i generi',
        params: IdParams,
        body: GenresPut,
        response: { 200: GenresPut, ...problems(400, 404, 422) },
      },
    },
    async (req) => ({ genres: await service.setGenres(db(), req.params.id, req.body.genres) }),
  );
  app.put(
    '/works/:id/instruments',
    {
      schema: {
        tags,
        summary: "Sostituisce l'organico",
        params: IdParams,
        body: InstrumentsPut,
        response: {
          200: z.object({
            instruments: z.array(
              z.object({
                instrument: z.string(),
                count: z.number().nullable(),
                isSolo: z.boolean(),
              }),
            ),
          }),
          ...problems(400, 404, 422),
        },
      },
    },
    async (req) => ({
      instruments: await service.setInstruments(db(), req.params.id, req.body.instruments),
    }),
  );

  // ---------- parti ----------

  app.get(
    '/works/:id/tree',
    {
      schema: {
        tags,
        summary: 'Albero completo delle parti',
        params: IdParams,
        response: { 200: z.object({ items: z.array(PartNode) }), ...problems(404) },
      },
    },
    async (req) => ({ items: await parts.getTree(db(), req.params.id) }),
  );
  app.post(
    '/works/:id/parts',
    {
      schema: {
        tags,
        summary: 'Crea una parte; con `position` i fratelli successivi scalano',
        params: IdParams,
        body: PartCreate,
        response: { 201: Part, ...problems(400, 404, 422) },
      },
    },
    async (req, reply) =>
      reply.status(201).send(await parts.createPart(db(), req.params.id, req.body)),
  );
  app.patch(
    '/works/:id/parts/:partId',
    {
      schema: {
        tags,
        summary: 'Modifica o sposta una parte (cambio di padre e riordino in una transazione)',
        params: PartParams,
        body: PartPatch,
        response: { 200: Part, ...problems(400, 404, 422) },
      },
    },
    async (req) => parts.updatePart(db(), req.params.id, req.params.partId, req.body),
  );
  app.delete(
    '/works/:id/parts/:partId',
    {
      schema: {
        tags,
        summary: 'Elimina una parte con il suo sottoalbero',
        params: PartParams,
        response: { ...noContent, ...problems(404, 409) },
      },
    },
    async (req, reply) => {
      await parts.deletePart(db(), req.params.id, req.params.partId);
      return reply.status(204).send(null);
    },
  );

  // ---------- personaggi ----------

  app.get(
    '/works/:id/roles',
    {
      schema: {
        tags,
        summary: 'Personaggi',
        params: IdParams,
        response: { 200: z.object({ items: z.array(DramaticRole) }), ...problems(404) },
      },
    },
    async (req) => ({ items: await roles.listRoles(db(), req.params.id) }),
  );
  app.post(
    '/works/:id/roles',
    {
      schema: {
        tags,
        summary: 'Aggiunge un personaggio',
        params: IdParams,
        body: DramaticRoleCreate,
        response: { 201: DramaticRole, ...problems(400, 404, 409, 422) },
      },
    },
    async (req, reply) =>
      reply.status(201).send(await roles.createRole(db(), req.params.id, req.body)),
  );
  app.patch(
    '/works/:id/roles/:roleId',
    {
      schema: {
        tags,
        summary: 'Modifica un personaggio',
        params: RoleParams,
        body: DramaticRolePatch,
        response: { 200: DramaticRole, ...problems(400, 404, 409, 422) },
      },
    },
    async (req) => roles.updateRole(db(), req.params.id, req.params.roleId, req.body),
  );
  app.delete(
    '/works/:id/roles/:roleId',
    {
      schema: {
        tags,
        summary: 'Elimina un personaggio senza cast',
        params: RoleParams,
        response: { ...noContent, ...problems(404, 409) },
      },
    },
    async (req, reply) => {
      await roles.deleteRole(db(), req.params.id, req.params.roleId);
      return reply.status(204).send(null);
    },
  );
};
