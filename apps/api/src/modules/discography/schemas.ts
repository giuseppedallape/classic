import { z } from 'zod';
import { Code, PartialDate, Provenance, Uuid } from '../../lib/schemas.ts';

const Text = z.string().trim().min(1);
const NullableText = z.string().nullable().optional();

export const PerformanceType = z.enum(['STUDIO', 'LIVE', 'BROADCAST', 'REHEARSAL', 'UNKNOWN']);
export const ReleaseStatus = z.enum(['OFFICIAL', 'PROMOTION', 'BOOTLEG', 'PSEUDO']);
export const MediumFormat = z.enum([
  'CD',
  'SACD',
  'LP',
  'CASSETTE',
  'DIGITAL',
  'BLU_RAY_AUDIO',
  'OTHER',
]);

/** Riferimento a una work o a una sua parte: il contenuto musicale di traccia o recording (D-07). */
export const MusicRef = z.object({
  workId: Uuid,
  workPartId: Uuid.nullable().optional(),
});
export type MusicRef = z.infer<typeof MusicRef>;

export const MusicRefOut = z.object({
  workId: Uuid,
  workTitle: z.string(),
  workPartId: Uuid.nullable(),
  partTitle: z.string().nullable(),
  position: z.number().int(),
});

export const CreditIn = z.object({
  agentId: Uuid,
  role: Code,
  instrument: Code.nullable().optional(),
  creditedAs: Text.max(500).nullable().optional(),
});
export type CreditIn = z.infer<typeof CreditIn>;

export const CreditOut = z.object({
  id: Uuid,
  agentId: Uuid,
  agentName: z.string(),
  role: z.string(),
  instrument: z.string().nullable(),
  creditedAs: z.string().nullable(),
  position: z.number().int(),
});

// ---------- labels ----------

export const LabelCreate = z.object({ name: Text.max(500), sortName: Text.max(500).optional() });
export const LabelPatch = LabelCreate.partial().strict();
export const Label = z.object({
  id: Uuid,
  name: z.string(),
  sortName: z.string(),
  ...Provenance.shape,
});

// ---------- release groups ----------

export const ReleaseGroupCreate = z.object({
  title: Text.max(1000),
  displayArtist: Text.max(1000).nullable().optional(),
});
export const ReleaseGroup = z.object({
  id: Uuid,
  title: z.string(),
  displayArtist: z.string().nullable(),
  ...Provenance.shape,
});

// ---------- performances ----------

export const CastIn = z.object({
  dramaticRoleId: Uuid,
  agentId: Uuid,
  creditedAs: Text.max(500).nullable().optional(),
});
export type CastIn = z.infer<typeof CastIn>;

export const PerformanceCreate = z.object({
  workId: Uuid,
  performanceType: PerformanceType.optional(),
  dateBegin: PartialDate.nullable().optional(),
  dateEnd: PartialDate.nullable().optional(),
  venue: Text.max(500).nullable().optional(),
  notes: NullableText,
  credits: z.array(CreditIn).max(200).optional(),
  cast: z.array(CastIn).max(200).optional(),
});
export type PerformanceCreate = z.infer<typeof PerformanceCreate>;

/** La work di una performance non cambia: cast e recordings dipendono da lei. */
export const PerformancePatch = PerformanceCreate.omit({ workId: true, credits: true, cast: true })
  .partial()
  .strict();
export type PerformancePatch = z.infer<typeof PerformancePatch>;

export const CastOut = z.object({
  id: Uuid,
  dramaticRoleId: Uuid,
  roleName: z.string(),
  agentId: Uuid,
  agentName: z.string(),
  creditedAs: z.string().nullable(),
  position: z.number().int(),
});

export const PerformanceSummary = z.object({
  id: Uuid,
  workId: Uuid,
  workTitle: z.string(),
  performanceType: PerformanceType,
  dateBegin: PartialDate.nullable(),
  venue: z.string().nullable(),
});

export const PerformanceDetail = PerformanceSummary.extend({
  dateEnd: PartialDate.nullable(),
  notes: z.string().nullable(),
  ...Provenance.shape,
  credits: z.array(CreditOut),
  cast: z.array(CastOut),
  recordings: z.array(z.object({ id: Uuid, title: z.string(), durationMs: z.number().nullable() })),
});
export type PerformanceDetail = z.infer<typeof PerformanceDetail>;

// ---------- recordings ----------

export const RecordingCreate = z.object({
  performanceId: Uuid.nullable().optional(),
  title: Text.max(1000),
  durationMs: z.number().int().min(0).nullable().optional(),
  notes: NullableText,
  works: z
    .array(MusicRef.extend({ isPartial: z.boolean().optional() }))
    .max(100)
    .optional(),
  credits: z.array(CreditIn).max(200).optional(),
});
export type RecordingCreate = z.infer<typeof RecordingCreate>;

/** `works`, se presente, sostituisce l'intero mapping. */
export const RecordingPatch = RecordingCreate.omit({ credits: true }).partial().strict();
export type RecordingPatch = z.infer<typeof RecordingPatch>;

export const RecordingDetail = z.object({
  id: Uuid,
  performanceId: Uuid.nullable(),
  title: z.string(),
  durationMs: z.number().int().nullable(),
  notes: z.string().nullable(),
  ...Provenance.shape,
  works: z.array(MusicRefOut.extend({ isPartial: z.boolean() })),
  credits: z.array(CreditOut),
  /** Crediti propri ∪ crediti della performance (vista recording_effective_credits). */
  effectiveCredits: z.array(
    CreditOut.omit({ id: true }).extend({ source: z.enum(['PERFORMANCE', 'RECORDING']) }),
  ),
  tracks: z.array(
    z.object({
      trackId: Uuid,
      releaseId: Uuid,
      releaseTitle: z.string(),
      medium: z.number(),
      position: z.number(),
    }),
  ),
});
export type RecordingDetail = z.infer<typeof RecordingDetail>;

// ---------- releases ----------

const TrackFields = {
  number: Text.max(20).nullable().optional(),
  title: Text.max(1000).nullable().optional(),
  durationMs: z.number().int().min(0).nullable().optional(),
};

export const TrackIn = z
  .object({
    ...TrackFields,
    recordingId: Uuid.nullable().optional(),
    /** Mapping diretto, solo per tracce senza recording (D-07). */
    works: z.array(MusicRef).max(50).optional(),
  })
  .refine((t) => !(t.recordingId && t.works?.length), {
    message: 'una traccia ha una recording oppure un mapping diretto, non entrambi (D-07)',
    path: ['works'],
  });
export type TrackIn = z.infer<typeof TrackIn>;

export const MediumIn = z.object({
  format: MediumFormat,
  title: Text.max(500).nullable().optional(),
  tracks: z.array(TrackIn).max(500),
});

export const ReleaseLabelIn = z
  .object({
    labelId: Uuid.nullable().optional(),
    catalogNumber: Text.max(100).nullable().optional(),
  })
  .refine((l) => l.labelId || l.catalogNumber, {
    message: 'serve un’etichetta o un numero di catalogo',
  });

const ReleaseFields = {
  title: Text.max(1000),
  displayArtist: Text.max(1000).nullable().optional(),
  releaseGroupId: Uuid.nullable().optional(),
  releaseDate: PartialDate.nullable().optional(),
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .nullable()
    .optional(),
  barcode: Text.max(50).nullable().optional(),
  packaging: Text.max(100).nullable().optional(),
  status: ReleaseStatus.optional(),
  notes: NullableText,
};

/** Release completa in una richiesta: supporti, tracce, etichette e crediti. La userà anche l'import. */
export const ReleaseCreate = z.object({
  ...ReleaseFields,
  labels: z.array(ReleaseLabelIn).max(20).optional(),
  credits: z
    .array(CreditIn.omit({ instrument: true }))
    .max(100)
    .optional(),
  media: z.array(MediumIn).min(1).max(100),
});
export type ReleaseCreate = z.infer<typeof ReleaseCreate>;

export const ReleasePatch = z.object(ReleaseFields).partial().strict();
export type ReleasePatch = z.infer<typeof ReleasePatch>;

export const TrackPatch = z
  .object({
    ...TrackFields,
    /** Collega (sposta il mapping diretto nella recording) o scollega (null). */
    recordingId: Uuid.nullable().optional(),
    /** Sostituisce il mapping diretto; ammesso solo su una traccia senza recording. */
    works: z.array(MusicRef).max(50).optional(),
  })
  .strict();
export type TrackPatch = z.infer<typeof TrackPatch>;

export const TrackOut = z.object({
  id: Uuid,
  position: z.number().int(),
  number: z.string().nullable(),
  title: z.string().nullable(),
  durationMs: z.number().int().nullable(),
  recordingId: Uuid.nullable(),
  /** Contenuto musicale, da recording_works o dal mapping diretto. */
  music: z.array(MusicRefOut),
  musicSource: z.enum(['RECORDING', 'DIRECT', 'NONE']),
});
export type TrackOut = z.infer<typeof TrackOut>;

export const ReleaseSummary = z.object({
  id: Uuid,
  title: z.string(),
  displayArtist: z.string().nullable(),
  releaseDate: PartialDate.nullable(),
  owned: z.boolean(),
});

export const ReleaseDetail = ReleaseSummary.extend({
  releaseGroupId: Uuid.nullable(),
  country: z.string().nullable(),
  barcode: z.string().nullable(),
  packaging: z.string().nullable(),
  status: ReleaseStatus,
  notes: z.string().nullable(),
  ...Provenance.shape,
  labels: z.array(
    z.object({
      id: Uuid,
      labelId: Uuid.nullable(),
      labelName: z.string().nullable(),
      catalogNumber: z.string().nullable(),
    }),
  ),
  credits: z.array(CreditOut),
  media: z.array(
    z.object({
      id: Uuid,
      position: z.number().int(),
      format: MediumFormat,
      title: z.string().nullable(),
      tracks: z.array(TrackOut),
    }),
  ),
});
export type ReleaseDetail = z.infer<typeof ReleaseDetail>;
