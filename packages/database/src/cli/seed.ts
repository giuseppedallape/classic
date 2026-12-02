import { createDb } from '../client.ts';
import { seedDatabase } from '../seed/index.ts';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL non impostato');
  process.exit(1);
}
const db = createDb(url, { max: 1 });
try {
  const counts = await seedDatabase(db);
  console.log('Seed completato:', counts);
} finally {
  await db.$client.end();
}
