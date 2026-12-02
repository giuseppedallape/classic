/** Codici SQLSTATE usati dal progetto. */
export const PG = {
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  CHECK_VIOLATION: '23514',
  NOT_NULL_VIOLATION: '23502',
  INVALID_TEXT_REPRESENTATION: '22P02',
  NUMERIC_VALUE_OUT_OF_RANGE: '22003',
} as const;

export interface PgErrorInfo {
  code: string;
  constraint?: string;
  detail?: string;
}

/** Estrae codice SQLSTATE e vincolo da un errore Postgres, anche se avvolto da Drizzle. */
export function pgErrorInfo(err: unknown): PgErrorInfo | undefined {
  let e: unknown = err;
  for (let i = 0; i < 5 && e; i++) {
    if (typeof e === 'object' && e !== null && 'code' in e && typeof e.code === 'string') {
      const x = e as { code: string; constraint_name?: string; detail?: string };
      if (/^[0-9A-Z]{5}$/.test(x.code)) {
        return {
          code: x.code,
          ...(x.constraint_name ? { constraint: x.constraint_name } : {}),
          ...(x.detail ? { detail: x.detail } : {}),
        };
      }
    }
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}

export const pgErrorCode = (err: unknown): string | undefined => pgErrorInfo(err)?.code;
