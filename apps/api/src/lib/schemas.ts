import { z } from 'zod';

export const Uuid = z.uuid();
export const IdParams = z.object({ id: Uuid });

export const Code = z.string().regex(/^[A-Z][A-Z0-9_]*$/, 'codice in MAIUSCOLO_SNAKE');

/** Data parziale (D-12): anno, mese e giorno facoltativi, "circa". */
export const PartialDate = z
  .object({
    year: z.number().int().min(1).max(9999),
    month: z.number().int().min(1).max(12).optional(),
    day: z.number().int().min(1).max(31).optional(),
    circa: z.boolean().optional(),
  })
  .refine((d) => d.day === undefined || d.month !== undefined, {
    message: 'il giorno richiede il mese',
  });
export type PartialDate = z.infer<typeof PartialDate>;

/** Data parziale → colonne `<prefix>Year`, …; `null` azzera, `undefined` non tocca nulla. */
export function dateToColumns<P extends string>(prefix: P, d: PartialDate | null | undefined) {
  if (d === undefined) return {};
  return {
    [`${prefix}Year`]: d?.year ?? null,
    [`${prefix}Month`]: d?.month ?? null,
    [`${prefix}Day`]: d?.day ?? null,
    [`${prefix}Circa`]: d?.circa ?? false,
  } as Record<`${P}Year` | `${P}Month` | `${P}Day`, number | null> & Record<`${P}Circa`, boolean>;
}

/** Colonne → data parziale, o null se manca l'anno. */
export function dateFromColumns(row: Record<string, unknown>, prefix: string): PartialDate | null {
  const year = row[`${prefix}Year`] as number | null;
  if (year === null || year === undefined) return null;
  const month = row[`${prefix}Month`] as number | null;
  const day = row[`${prefix}Day`] as number | null;
  return {
    year,
    ...(month !== null ? { month } : {}),
    ...(day !== null ? { day } : {}),
    ...(row[`${prefix}Circa`] ? { circa: true } : {}),
  };
}

export const Provenance = z.object({
  origin: z.enum(['MANUAL', 'IMPORTED']),
  locked: z.boolean(),
});

export const ProblemSchema = z
  .object({
    type: z.string(),
    title: z.string(),
    status: z.number(),
    detail: z.string().optional(),
    instance: z.string().optional(),
  })
  .loose();

/** Risposte di errore standard da allegare agli schemi delle route. */
export const problems = (...codes: (400 | 401 | 404 | 409 | 422)[]) =>
  Object.fromEntries(codes.map((c) => [c, ProblemSchema]));
