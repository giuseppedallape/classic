/** Errore di dominio reso come application/problem+json (RFC 9457). */
export class AppError extends Error {
  readonly status: number;
  readonly slug: string;
  readonly title: string;
  readonly extensions: Record<string, unknown>;

  constructor(
    status: number,
    slug: string,
    title: string,
    detail?: string,
    extensions: Record<string, unknown> = {},
  ) {
    super(detail ?? title);
    this.status = status;
    this.slug = slug;
    this.title = title;
    this.extensions = extensions;
  }
}

export const notFound = (what: string, id?: string) =>
  new AppError(
    404,
    'not-found',
    'Risorsa non trovata',
    id ? `${what} ${id} non esiste` : `${what} non esiste`,
  );

export const unprocessable = (detail: string, extensions: Record<string, unknown> = {}) =>
  new AppError(422, 'unprocessable', 'Richiesta non valida per il dominio', detail, extensions);

export const conflict = (detail: string, extensions: Record<string, unknown> = {}) =>
  new AppError(409, 'conflict', 'Conflitto', detail, extensions);

export const problemType = (slug: string) => `urn:classic:problem:${slug}`;
