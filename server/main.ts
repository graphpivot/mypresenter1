import { createApp } from './app.js';
import { assertConfig, port, production } from './config.js';
import { profiles } from './providers.js';
import { startWorker } from './worker.js';
import { db } from './db.js';
assertConfig();profiles();
const app=await createApp();
const stop=(process.env.EMBEDDED_WORKER==='true'||(!production&&process.env.EMBEDDED_WORKER!=='false'))?startWorker():()=>{};
await app.listen({port,host:process.env.HOST||'127.0.0.1'});
console.log(`Folio bereit: http://127.0.0.1:${port}`);
async function shutdown(){stop();await app.close();await(await db()).close();process.exit(0);}
process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);
