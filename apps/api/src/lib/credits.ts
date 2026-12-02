import { schema } from '@classic/database';
import { eq } from 'drizzle-orm';
import type { DbOrTx } from './db.ts';
import { unprocessable } from './errors.ts';

export type CreditScope = 'work' | 'performance' | 'release';

const FLAG = {
  work: 'appliesToWork',
  performance: 'appliesToPerformance',
  release: 'appliesToRelease',
} as const;

const LABEL = {
  work: 'alle composizioni',
  performance: 'alle esecuzioni',
  release: 'alle pubblicazioni',
} as const;

/**
 * Ruolo di credito per codice, verificando che valga nel contesto (D-19).
 * I crediti delle recordings usano il contesto delle performance.
 */
export async function resolveCreditRole(db: DbOrTx, code: string, scope: CreditScope) {
  const [role] = await db
    .select()
    .from(schema.creditRoles)
    .where(eq(schema.creditRoles.code, code));
  if (!role) throw unprocessable(`Ruolo sconosciuto: ${code}`, { code });
  if (!role[FLAG[scope]]) {
    throw unprocessable(`Il ruolo ${code} non si applica ${LABEL[scope]}`, { role: code });
  }
  return role.id;
}

/** Verifica che l'agente esista: un riferimento sbagliato nel corpo è un 422, non un 409. */
export async function assertAgentRef(db: DbOrTx, agentId: string) {
  const [a] = await db
    .select({ id: schema.agents.id })
    .from(schema.agents)
    .where(eq(schema.agents.id, agentId));
  if (!a) throw unprocessable(`L'agente ${agentId} non esiste`, { agentId });
}
