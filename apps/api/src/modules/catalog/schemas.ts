import { z } from 'zod';
import { Code, PartialDate, Provenance, Uuid } from '../../lib/schemas.ts';

const Text = z.string().trim().min(1);
const TitleType = z.enum(['ORIGINAL', 'TRANSLATION', 'POPULAR', 'SEARCH']);
const Locale = z.string().trim().min(2).max(35);

// ---------- works ----------

export const WorkCreate = z.object({
  title: Text.max(1000),
  workType: Code.nullable().optional(),
  musicalPeriod: Code.nullable().optional(),
  key: Code.nullable().optional(),
  composedBegin: PartialDate.nullable().optional(),
  composedEnd: PartialDate.nullable().optional(),
  description: z.string().nullable().optional(),
});
export type WorkCreate = z.infer<typeof WorkCreate>;

export const WorkPatch = WorkCreate.partial().strict();
export type WorkPatch = z.infer<typeof WorkPatch>;

export const WorkSummary = z.object({
  id: Uuid,
  title: z.string(),
  workType: z.string().nullable(),
  composers: z.array(z.object({ id: Uuid, name: z.string() })),
  primaryCatalogueNumber: z.string().nullable(),
});

export const WorkTitle = z.object({
  id: Uuid,
  title: z.string(),
  locale: z.string().nullable(),
  titleType: TitleType,
  isPrimary: z.boolean(),
});
export const WorkTitleCreate = z.object({
  title: Text.max(1000),
  locale: Locale.nullable().optional(),
  titleType: TitleType,
  isPrimary: z.boolean().optional(),
});

export const CatalogueNumber = z.object({
  id: Uuid,
  catalogue: z.string(),
  number: z.string(),
  qualifier: z.string().nullable(),
  isPrimary: z.boolean(),
  display: z.string(),
});
export const CatalogueNumberCreate = z.object({
  catalogue: Code,
  number: Text.max(100),
  qualifier: Text.max(100).nullable().optional(),
  isPrimary: z.boolean().optional(),
});
export const CatalogueNumberCreated = z.object({
  catalogueNumber: CatalogueNumber,
  /** Altre works dello stesso compositore con lo stesso numero: non è vietato, ma sospetto. */
  warnings: z.array(
    z.object({ code: z.literal('DUPLICATE_FOR_COMPOSER'), workId: Uuid, title: z.string() }),
  ),
});

export const WorkCredit = z.object({
  id: Uuid,
  agentId: Uuid,
  agentName: z.string(),
  role: z.string(),
  creditedAs: z.string().nullable(),
  position: z.number().int(),
});
export const WorkCreditCreate = z.object({
  agentId: Uuid,
  role: Code,
  creditedAs: Text.max(500).nullable().optional(),
  position: z.number().int().min(1).optional(),
});

export const GenresPut = z.object({ genres: z.array(Code).max(50) });
export const InstrumentsPut = z.object({
  instruments: z
    .array(
      z.object({
        instrument: Code,
        count: z.number().int().min(1).nullable().optional(),
        isSolo: z.boolean().optional(),
      }),
    )
    .max(100),
});

export const DramaticRole = z.object({
  id: Uuid,
  name: z.string(),
  voiceType: z.string().nullable(),
  description: z.string().nullable(),
  position: z.number().int(),
});
export const DramaticRoleCreate = z.object({
  name: Text.max(500),
  voiceType: Code.nullable().optional(),
  description: z.string().nullable().optional(),
  position: z.number().int().min(1).optional(),
});
export const DramaticRolePatch = DramaticRoleCreate.partial().strict();

export const WorkDetail = z.object({
  id: Uuid,
  title: z.string(),
  workType: z.string().nullable(),
  musicalPeriod: z.string().nullable(),
  key: z.string().nullable(),
  composedBegin: PartialDate.nullable(),
  composedEnd: PartialDate.nullable(),
  description: z.string().nullable(),
  ...Provenance.shape,
  titles: z.array(WorkTitle),
  catalogueNumbers: z.array(CatalogueNumber),
  credits: z.array(WorkCredit),
  genres: z.array(z.string()),
  instruments: z.array(
    z.object({ instrument: z.string(), count: z.number().nullable(), isSolo: z.boolean() }),
  ),
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type WorkDetail = z.infer<typeof WorkDetail>;

// ---------- parti ----------

export const PartCreate = z.object({
  parentId: Uuid.nullable().optional(),
  partType: Code,
  title: Text.max(1000).nullable().optional(),
  number: Text.max(50).nullable().optional(),
  /** 1 = primo tra i fratelli; se manca la parte va in fondo. */
  position: z.number().int().min(1).optional(),
  key: Code.nullable().optional(),
  typicalDurationMs: z.number().int().min(0).nullable().optional(),
});
export type PartCreate = z.infer<typeof PartCreate>;

export const PartPatch = PartCreate.partial().strict();
export type PartPatch = z.infer<typeof PartPatch>;

export const Part = z.object({
  id: Uuid,
  parentId: Uuid.nullable(),
  partType: z.string(),
  title: z.string().nullable(),
  number: z.string().nullable(),
  position: z.number().int(),
  key: z.string().nullable(),
  typicalDurationMs: z.number().int().nullable(),
  locked: z.boolean(),
});
export type Part = z.infer<typeof Part>;

export type PartNode = Part & { children: PartNode[] };
export const PartNode: z.ZodType<PartNode> = Part.extend({
  get children() {
    return z.array(PartNode);
  },
}).meta({ id: 'PartNode' });
