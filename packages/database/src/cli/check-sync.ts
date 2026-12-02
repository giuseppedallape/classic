// Fallisce se lo schema Drizzle e le migrazioni committate non sono allineati (usato in CI).
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../..', import.meta.url));
const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const changes = () =>
  [
    git('diff', '--name-only', '--', 'migrations'),
    git('ls-files', '--others', '--exclude-standard', '--', 'migrations'),
  ]
    .filter(Boolean)
    .join('\n');

if (changes()) {
  console.error(
    `Ci sono già modifiche non registrate in migrations/, impossibile verificare:\n${changes()}`,
  );
  process.exit(1);
}
execFileSync('pnpm', ['exec', 'drizzle-kit', 'generate', '--name', 'drift_check'], {
  cwd,
  stdio: 'inherit',
});
const drift = changes();
if (drift) {
  console.error(
    `\nLo schema TypeScript non corrisponde alle migrazioni. Esegui \`pnpm db:generate\`, rivedi l'SQL e committalo.\n${drift}`,
  );
  process.exit(1);
}
console.log('Schema e migrazioni allineati.');
