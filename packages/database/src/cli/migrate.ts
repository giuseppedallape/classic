import { migrateDatabase } from '../migrate.ts';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL non impostato');
  process.exit(1);
}
await migrateDatabase(url);
console.log('Migrazioni applicate.');
