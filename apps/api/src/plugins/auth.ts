import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { problemType } from '../lib/errors.ts';

const PUBLIC = [/^\/health$/, /^\/api\/v1\/docs(\/|$)/];

const digest = (s: string) => createHash('sha256').update(s).digest();

/** Bearer token statico (D-14). /health e la documentazione sono pubblici. */
export function registerAuth(app: FastifyInstance, token: string) {
  const expected = digest(token);
  app.addHook('onRequest', async (req, reply) => {
    const path = req.url.split('?')[0] ?? '';
    if (PUBLIC.some((re) => re.test(path))) return;
    const header = req.headers.authorization ?? '';
    const [scheme, value] = header.split(' ');
    // confronto a tempo costante sugli hash, che hanno sempre la stessa lunghezza
    if (scheme === 'Bearer' && value && timingSafeEqual(digest(value), expected)) return;
    return reply
      .status(401)
      .header('WWW-Authenticate', 'Bearer')
      .type('application/problem+json')
      .send({
        type: problemType('unauthorized'),
        title: 'Autenticazione richiesta',
        status: 401,
        detail: 'Serve un header Authorization: Bearer <token> valido',
        instance: req.url,
      });
  });
}
