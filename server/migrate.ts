import { db, migrate } from './db.js';
await migrate();
await (await db()).close();
console.log('Datenbankschema bereit.');
