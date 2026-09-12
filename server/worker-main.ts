import { assertConfig } from './config.js';
import { migrate } from './db.js';
import { profiles } from './providers.js';
import { startWorker } from './worker.js';
assertConfig(); profiles(); await migrate();startWorker();console.log('Folio Worker bereit.');
