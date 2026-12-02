import { PG, pgErrorInfo } from '@classic/database';
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { AppError, problemType } from '../lib/errors.ts';

interface Problem {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  [extension: string]: unknown;
}

const send = (reply: FastifyReply, req: FastifyRequest, p: Problem) =>
  reply
    .status(p.status)
    .type('application/problem+json')
    .send({ ...p, instance: req.url });

/** Traduce ogni errore in un problem+json. I dettagli interni finiscono solo nel log. */
export function registerErrorHandling(app: FastifyInstance) {
  app.setNotFoundHandler((req, reply) =>
    send(reply, req, {
      type: problemType('not-found'),
      title: 'Risorsa non trovata',
      status: 404,
      detail: `${req.method} ${req.url} non esiste`,
    }),
  );

  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      return send(reply, req, {
        type: problemType('validation'),
        title: 'Richiesta non valida',
        status: 400,
        detail: 'La richiesta non rispetta lo schema',
        errors: err.validation.map((v) => ({
          in: err.validationContext,
          path: v.instancePath || '/',
          message: v.message,
        })),
      });
    }

    if (err instanceof AppError) {
      return send(reply, req, {
        type: problemType(err.slug),
        title: err.title,
        status: err.status,
        detail: err.message,
        ...err.extensions,
      });
    }

    const pg = pgErrorInfo(err);
    if (pg) {
      const constraint = pg.constraint ? { constraint: pg.constraint } : {};
      switch (pg.code) {
        case PG.UNIQUE_VIOLATION:
          return send(reply, req, {
            type: problemType('conflict'),
            title: 'Esiste già',
            status: 409,
            detail: 'Il dato viola un vincolo di unicità',
            ...constraint,
          });
        case PG.FOREIGN_KEY_VIOLATION:
          return send(reply, req, {
            type: problemType('reference-conflict'),
            title: 'Riferimento non valido o in uso',
            status: 409,
            detail: 'Il dato fa riferimento a qualcosa che non esiste, o è ancora usato altrove',
            ...constraint,
          });
        case PG.CHECK_VIOLATION:
          return send(reply, req, {
            type: problemType('constraint-violation'),
            title: 'Dato non valido',
            status: 422,
            detail: 'Il dato viola una regola del modello',
            ...constraint,
          });
        case PG.INVALID_TEXT_REPRESENTATION:
        case PG.NUMERIC_VALUE_OUT_OF_RANGE:
          return send(reply, req, {
            type: problemType('validation'),
            title: 'Richiesta non valida',
            status: 400,
            detail: 'Un valore non ha il formato atteso',
          });
      }
    }

    if (err.statusCode && err.statusCode < 500) {
      return send(reply, req, {
        type: problemType('http'),
        title: err.message,
        status: err.statusCode,
      });
    }

    req.log.error({ err }, 'errore non gestito');
    return send(reply, req, {
      type: problemType('internal'),
      title: 'Errore interno',
      status: 500,
      detail: 'Si è verificato un errore inatteso',
    });
  });
}
