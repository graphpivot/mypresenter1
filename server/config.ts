import { resolve } from 'node:path';
export const production = process.env.NODE_ENV === 'production';
export const dataDir = resolve(process.env.STORAGE_PATH || './data');
export const port = Number(process.env.PORT || 3100);
export const origin = process.env.APP_ORIGIN || `http://127.0.0.1:${port}`;
export const secureCookie = new URL(origin).protocol === 'https:';
export const demoAllowed = process.env.ALLOW_DEMO === 'true' || (!production && process.env.ALLOW_DEMO !== 'false');
export function assertConfig() {
  if (production && !process.env.DATABASE_URL) throw new Error('DATABASE_URL ist im Produktionsbetrieb erforderlich.');
  if (production && !secureCookie) throw new Error('APP_ORIGIN muss im Produktionsbetrieb HTTPS verwenden.');
  if (production && !process.env.SETUP_TOKEN) throw new Error('SETUP_TOKEN für die Ersteinrichtung setzen.');
}
