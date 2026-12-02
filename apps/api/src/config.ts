import { z } from 'zod';

const ConfigSchema = z.object({
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, 'deve essere un URL postgres:// o postgresql://'),
  // D-14: l'API è sempre protetta da un token statico; senza token il server non parte.
  API_TOKEN: z.string().min(32, 'deve essere lungo almeno 32 caratteri'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type Config = z.infer<typeof ConfigSchema>;

export class ConfigError extends Error {
  override name = 'ConfigError';
}

/** Legge e valida la configurazione dall'ambiente. Non stampa mai i valori, solo i problemi. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = ConfigSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(`Configurazione non valida:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
