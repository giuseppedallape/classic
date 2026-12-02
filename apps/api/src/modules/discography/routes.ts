import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { decodeCursor, Page, PageQuery } from '../../lib/pagination.ts';
import { IdParams, problems, Uuid } from '../../lib/schemas.ts';
import * as labels from './labels.ts';
import * as performances from './performances.ts';
import * as recordings from './recordings.ts';
import * as releases from './releases.ts';
import {
  CastIn,
  CastOut,
  CreditIn,
  CreditOut,
  Label,
  LabelCreate,
  LabelPatch,
  PerformanceCreate,
  PerformanceDetail,
  PerformancePatch,
  PerformanceSummary,
  RecordingCreate,
  RecordingDetail,
  RecordingPatch,
  ReleaseCreate,
  ReleaseDetail,
  ReleaseGroup,
  ReleaseGroupCreate,
  ReleasePatch,
  ReleaseSummary,
  TrackOut,
  TrackPatch,
} from './schemas.ts';

const tags = ['discografia'];
const noContent = { 204: z.null() };
const CreditParams = z.object({ id: Uuid, creditId: Uuid });

export const discographyRoutes: FastifyPluginAsyncZod = async (app) => {
  const db = () => app.db;

  // ---------- labels ----------

  app.get(
    '/labels',
    {
      schema: {
        tags,
        summary: 'Etichette',
        querystring: PageQuery.extend({ q: z.string().trim().min(1).optional() }),
        response: { 200: Page(Label), ...problems(400) },
      },
    },
    async (req) =>
      labels.listLabels(db(), {
        q: req.query.q,
        limit: req.query.limit,
        cursor: decodeCursor(req.query.cursor),
      }),
  );
  app.post(
    '/labels',
    {
      schema: {
        tags,
        summary: 'Crea un’etichetta',
        body: LabelCreate,
        response: { 201: Label, ...problems(400, 422) },
      },
    },
    async (req, reply) => reply.status(201).send(await labels.createLabel(db(), req.body)),
  );
  app.get(
    '/labels/:id',
    {
      schema: {
        tags,
        summary: 'Un’etichetta',
        params: IdParams,
        response: { 200: Label, ...problems(404) },
      },
    },
    async (req) => labels.getLabel(db(), req.params.id),
  );
  app.patch(
    '/labels/:id',
    {
      schema: {
        tags,
        summary: 'Modifica un’etichetta (la riga diventa locked)',
        params: IdParams,
        body: LabelPatch,
        response: { 200: Label, ...problems(400, 404, 422) },
      },
    },
    async (req) => labels.updateLabel(db(), req.params.id, req.body),
  );
  app.delete(
    '/labels/:id',
    {
      schema: {
        tags,
        summary: 'Elimina un’etichetta non usata',
        params: IdParams,
        response: { ...noContent, ...problems(404, 409) },
      },
    },
    async (req, reply) => {
      await labels.deleteLabel(db(), req.params.id);
      return reply.status(204).send(null);
    },
  );

  // ---------- release groups ----------

  app.post(
    '/release-groups',
    {
      schema: {
        tags,
        summary: 'Crea un release group (le edizioni della stessa pubblicazione)',
        body: ReleaseGroupCreate,
        response: { 201: ReleaseGroup, ...problems(400, 422) },
      },
    },
    async (req, reply) => reply.status(201).send(await labels.createReleaseGroup(db(), req.body)),
  );
  app.get(
    '/release-groups/:id',
    {
      schema: {
        tags,
        summary: 'Un release group con le sue release',
        params: IdParams,
        response: {
          200: ReleaseGroup.extend({
            releases: z.array(z.object({ id: Uuid, title: z.string() })),
          }),
          ...problems(404),
        },
      },
    },
    async (req) => labels.getReleaseGroup(db(), req.params.id),
  );

  // ---------- performances ----------

  app.get(
    '/performances',
    {
      schema: {
        tags,
        summary: 'Performance',
        querystring: PageQuery.extend({ workId: Uuid.optional() }),
        response: { 200: Page(PerformanceSummary), ...problems(400) },
      },
    },
    async (req) =>
      performances.listPerformances(db(), {
        workId: req.query.workId,
        limit: req.query.limit,
        cursor: decodeCursor(req.query.cursor),
      }),
  );
  app.post(
    '/performances',
    {
      schema: {
        tags,
        summary: 'Crea una performance con crediti e cast',
        body: PerformanceCreate,
        response: { 201: PerformanceDetail, ...problems(400, 409, 422) },
      },
    },
    async (req, reply) =>
      reply.status(201).send(await performances.createPerformance(db(), req.body)),
  );
  app.get(
    '/performances/:id',
    {
      schema: {
        tags,
        summary: 'Una performance',
        params: IdParams,
        response: { 200: PerformanceDetail, ...problems(404) },
      },
    },
    async (req) => performances.getPerformance(db(), req.params.id),
  );
  app.patch(
    '/performances/:id',
    {
      schema: {
        tags,
        summary: 'Modifica una performance (la riga diventa locked)',
        params: IdParams,
        body: PerformancePatch,
        response: { 200: PerformanceDetail, ...problems(400, 404, 422) },
      },
    },
    async (req) => performances.updatePerformance(db(), req.params.id, req.body),
  );
  app.delete(
    '/performances/:id',
    {
      schema: {
        tags,
        summary: 'Elimina una performance senza recordings',
        params: IdParams,
        response: { ...noContent, ...problems(404, 409) },
      },
    },
    async (req, reply) => {
      await performances.deletePerformance(db(), req.params.id);
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/performances/:id/credits',
    {
      schema: {
        tags,
        summary: 'Aggiunge un credito (ruoli da esecuzione)',
        params: IdParams,
        body: CreditIn,
        response: { 201: CreditOut, ...problems(400, 404, 409, 422) },
      },
    },
    async (req, reply) =>
      reply
        .status(201)
        .send(await performances.addPerformanceCredit(db(), req.params.id, req.body)),
  );
  app.delete(
    '/performances/:id/credits/:creditId',
    {
      schema: {
        tags,
        summary: 'Rimuove un credito',
        params: CreditParams,
        response: { ...noContent, ...problems(404) },
      },
    },
    async (req, reply) => {
      await performances.deletePerformanceCredit(db(), req.params.id, req.params.creditId);
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/performances/:id/cast',
    {
      schema: {
        tags,
        summary: 'Aggiunge un interprete per un personaggio della work eseguita',
        params: IdParams,
        body: CastIn,
        response: { 201: CastOut, ...problems(400, 404, 409, 422) },
      },
    },
    async (req, reply) =>
      reply.status(201).send(await performances.addCast(db(), req.params.id, req.body)),
  );
  app.delete(
    '/performances/:id/cast/:castId',
    {
      schema: {
        tags,
        summary: 'Rimuove un interprete dal cast',
        params: z.object({ id: Uuid, castId: Uuid }),
        response: { ...noContent, ...problems(404) },
      },
    },
    async (req, reply) => {
      await performances.deleteCast(db(), req.params.id, req.params.castId);
      return reply.status(204).send(null);
    },
  );

  // ---------- recordings ----------

  app.post(
    '/recordings',
    {
      schema: {
        tags,
        summary: 'Crea una recording con il suo contenuto musicale',
        body: RecordingCreate,
        response: { 201: RecordingDetail, ...problems(400, 409, 422) },
      },
    },
    async (req, reply) => reply.status(201).send(await recordings.createRecording(db(), req.body)),
  );
  app.get(
    '/recordings/:id',
    {
      schema: {
        tags,
        summary: 'Una recording con contenuto, crediti effettivi e tracce che la usano',
        params: IdParams,
        response: { 200: RecordingDetail, ...problems(404) },
      },
    },
    async (req) => recordings.getRecording(db(), req.params.id),
  );
  app.patch(
    '/recordings/:id',
    {
      schema: {
        tags,
        summary:
          'Modifica una recording; `works` sostituisce il contenuto (la riga diventa locked)',
        params: IdParams,
        body: RecordingPatch,
        response: { 200: RecordingDetail, ...problems(400, 404, 409, 422) },
      },
    },
    async (req) => recordings.updateRecording(db(), req.params.id, req.body),
  );
  app.delete(
    '/recordings/:id',
    {
      schema: {
        tags,
        summary: 'Elimina una recording non usata da tracce',
        params: IdParams,
        response: { ...noContent, ...problems(404, 409) },
      },
    },
    async (req, reply) => {
      await recordings.deleteRecording(db(), req.params.id);
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/recordings/:id/credits',
    {
      schema: {
        tags,
        summary: 'Aggiunge un credito proprio della recording',
        params: IdParams,
        body: CreditIn,
        response: { 201: CreditOut, ...problems(400, 404, 409, 422) },
      },
    },
    async (req, reply) =>
      reply.status(201).send(await recordings.addRecordingCredit(db(), req.params.id, req.body)),
  );
  app.delete(
    '/recordings/:id/credits/:creditId',
    {
      schema: {
        tags,
        summary: 'Rimuove un credito',
        params: CreditParams,
        response: { ...noContent, ...problems(404) },
      },
    },
    async (req, reply) => {
      await recordings.deleteRecordingCredit(db(), req.params.id, req.params.creditId);
      return reply.status(204).send(null);
    },
  );

  // ---------- releases ----------

  app.get(
    '/releases',
    {
      schema: {
        tags,
        summary: 'Release (titolo, artista, barcode o numero di catalogo)',
        querystring: PageQuery.extend({
          q: z.string().trim().min(1).optional(),
          owned: z
            .enum(['true', 'false'])
            .transform((v) => v === 'true')
            .optional(),
        }),
        response: { 200: Page(ReleaseSummary), ...problems(400) },
      },
    },
    async (req) =>
      releases.listReleases(db(), {
        q: req.query.q,
        owned: req.query.owned,
        limit: req.query.limit,
        cursor: decodeCursor(req.query.cursor),
      }),
  );
  app.post(
    '/releases',
    {
      schema: {
        tags,
        summary:
          'Crea una release completa (supporti, tracce, etichette, crediti) in una transazione',
        body: ReleaseCreate,
        response: { 201: ReleaseDetail, ...problems(400, 409, 422) },
      },
    },
    async (req, reply) => reply.status(201).send(await releases.createRelease(db(), req.body)),
  );
  app.get(
    '/releases/:id',
    {
      schema: {
        tags,
        summary: 'Una release completa',
        params: IdParams,
        response: { 200: ReleaseDetail, ...problems(404) },
      },
    },
    async (req) => releases.getRelease(db(), req.params.id),
  );
  app.get(
    '/releases/:id/media',
    {
      schema: {
        tags,
        summary: 'Supporti e tracce con il loro contenuto musicale',
        params: IdParams,
        response: { 200: z.object({ items: ReleaseDetail.shape.media }), ...problems(404) },
      },
    },
    async (req) => {
      await releases.assertRelease(db(), req.params.id);
      return { items: await releases.getMedia(db(), req.params.id) };
    },
  );
  app.patch(
    '/releases/:id',
    {
      schema: {
        tags,
        summary: 'Modifica i dati della release (la riga diventa locked)',
        params: IdParams,
        body: ReleasePatch,
        response: { 200: ReleaseDetail, ...problems(400, 404, 422) },
      },
    },
    async (req) => releases.updateRelease(db(), req.params.id, req.body),
  );
  app.delete(
    '/releases/:id',
    {
      schema: {
        tags,
        summary: 'Elimina una release non posseduta e senza file collegati',
        params: IdParams,
        response: { ...noContent, ...problems(404, 409) },
      },
    },
    async (req, reply) => {
      await releases.deleteRelease(db(), req.params.id);
      return reply.status(204).send(null);
    },
  );
  app.patch(
    '/releases/:id/tracks/:trackId',
    {
      schema: {
        tags,
        summary: 'Modifica una traccia; collegare una recording sposta il mapping diretto (D-07)',
        params: z.object({ id: Uuid, trackId: Uuid }),
        body: TrackPatch,
        response: { 200: TrackOut, ...problems(400, 404, 409, 422) },
      },
    },
    async (req) => releases.updateTrack(db(), req.params.id, req.params.trackId, req.body),
  );
};
