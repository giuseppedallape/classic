import { z } from 'zod';
import { PartialDate, Provenance, Uuid } from '../../lib/schemas.ts';

export const AgentKind = z.enum(['PERSON', 'ENSEMBLE', 'ORGANIZATION']);
export const EnsembleKind = z.enum(['ORCHESTRA', 'CHOIR', 'CHAMBER', 'BAND', 'OTHER']);
export const AliasType = z.enum(['LEGAL', 'TRANSLITERATION', 'SPELLING', 'SEARCH']);

const Name = z.string().trim().min(1).max(500);
const common = {
  name: Name,
  sortName: Name.optional(),
  disambiguation: z.string().trim().max(500).nullable().optional(),
};

export const AgentCreate = z.discriminatedUnion('agentKind', [
  z.object({
    agentKind: z.literal('PERSON'),
    ...common,
    birth: PartialDate.nullable().optional(),
    death: PartialDate.nullable().optional(),
    biography: z.string().nullable().optional(),
  }),
  z.object({
    agentKind: z.literal('ENSEMBLE'),
    ...common,
    ensembleKind: EnsembleKind,
    founded: PartialDate.nullable().optional(),
    disbanded: PartialDate.nullable().optional(),
    biography: z.string().nullable().optional(),
  }),
  z.object({ agentKind: z.literal('ORGANIZATION'), ...common }),
]);
export type AgentCreate = z.infer<typeof AgentCreate>;

/** Il tipo di un agente non si cambia: i campi di sottotipo valgono solo per il tipo giusto. */
export const AgentPatch = z
  .object({
    name: Name,
    sortName: Name,
    disambiguation: z.string().trim().max(500).nullable(),
    birth: PartialDate.nullable(),
    death: PartialDate.nullable(),
    ensembleKind: EnsembleKind,
    founded: PartialDate.nullable(),
    disbanded: PartialDate.nullable(),
    biography: z.string().nullable(),
  })
  .partial()
  .strict();
export type AgentPatch = z.infer<typeof AgentPatch>;

export const Alias = z.object({
  id: Uuid,
  alias: z.string(),
  sortName: z.string().nullable(),
  locale: z.string().nullable(),
  aliasType: AliasType,
});

export const AliasCreate = z.object({
  alias: Name,
  sortName: Name.nullable().optional(),
  locale: z.string().trim().min(2).max(35).nullable().optional(),
  aliasType: AliasType,
});

export const AgentSummary = z.object({
  id: Uuid,
  agentKind: AgentKind,
  name: z.string(),
  sortName: z.string(),
  disambiguation: z.string().nullable(),
});

export const AgentDetail = AgentSummary.extend({
  ...Provenance.shape,
  birth: PartialDate.nullable(),
  death: PartialDate.nullable(),
  ensembleKind: EnsembleKind.nullable(),
  founded: PartialDate.nullable(),
  disbanded: PartialDate.nullable(),
  biography: z.string().nullable(),
  aliases: z.array(Alias),
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type AgentDetail = z.infer<typeof AgentDetail>;

export const AgentCredit = z.object({
  workId: Uuid,
  workTitle: z.string(),
  role: z.string(),
  creditedAs: z.string().nullable(),
});
