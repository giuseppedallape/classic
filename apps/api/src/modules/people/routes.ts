import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { decodeCursor, Page, PageQuery } from '../../lib/pagination.ts';
import { IdParams, problems, Uuid } from '../../lib/schemas.ts';
import {
  AgentCreate,
  AgentCredit,
  AgentDetail,
  AgentKind,
  AgentPatch,
  AgentSummary,
  Alias,
  AliasCreate,
} from './schemas.ts';
import * as service from './service.ts';

const tags = ['persone'];

export const peopleRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/agents',
    {
      schema: {
        tags,
        summary: 'Elenco degli agenti, ordinati per nome di ordinamento',
        querystring: PageQuery.extend({
          q: z.string().trim().min(1).optional().describe('Contiene (nome o alias, senza accenti)'),
          kind: AgentKind.optional(),
        }),
        response: { 200: Page(AgentSummary), ...problems(400) },
      },
    },
    async (req) =>
      service.listAgents(app.db, {
        q: req.query.q,
        kind: req.query.kind,
        limit: req.query.limit,
        cursor: decodeCursor(req.query.cursor),
      }),
  );

  app.post(
    '/agents',
    {
      schema: {
        tags,
        summary: 'Crea un agente (persona, ensemble, organizzazione)',
        body: AgentCreate,
        response: { 201: AgentDetail, ...problems(400, 409, 422) },
      },
    },
    async (req, reply) => reply.status(201).send(await service.createAgent(app.db, req.body)),
  );

  app.get(
    '/agents/:id',
    {
      schema: {
        tags,
        summary: 'Dettaglio di un agente',
        params: IdParams,
        response: { 200: AgentDetail, ...problems(404) },
      },
    },
    async (req) => service.getAgent(app.db, req.params.id),
  );

  app.patch(
    '/agents/:id',
    {
      schema: {
        tags,
        summary: 'Modifica un agente (la riga diventa locked)',
        params: IdParams,
        body: AgentPatch,
        response: { 200: AgentDetail, ...problems(400, 404, 409, 422) },
      },
    },
    async (req) => service.updateAgent(app.db, req.params.id, req.body),
  );

  app.delete(
    '/agents/:id',
    {
      schema: {
        tags,
        summary: 'Elimina un agente non più referenziato',
        params: IdParams,
        response: { 204: z.null(), ...problems(404, 409) },
      },
    },
    async (req, reply) => {
      await service.deleteAgent(app.db, req.params.id);
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/agents/:id/aliases',
    {
      schema: {
        tags,
        summary: 'Aggiunge un alias',
        params: IdParams,
        body: AliasCreate,
        response: { 201: Alias, ...problems(400, 404, 409, 422) },
      },
    },
    async (req, reply) =>
      reply.status(201).send(await service.addAlias(app.db, req.params.id, req.body)),
  );

  app.delete(
    '/agents/:id/aliases/:aliasId',
    {
      schema: {
        tags,
        summary: 'Rimuove un alias',
        params: z.object({ id: Uuid, aliasId: Uuid }),
        response: { 204: z.null(), ...problems(404) },
      },
    },
    async (req, reply) => {
      await service.deleteAlias(app.db, req.params.id, req.params.aliasId);
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/agents/:id/credits',
    {
      schema: {
        tags,
        summary: "Crediti dell'agente sulle composizioni",
        params: IdParams,
        response: { 200: z.object({ items: z.array(AgentCredit) }), ...problems(404) },
      },
    },
    async (req) => ({ items: await service.agentCredits(app.db, req.params.id) }),
  );
};
