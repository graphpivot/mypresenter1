import Fastify, { type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import staticFiles from '@fastify/static';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { z, ZodError } from 'zod';
import { suggestIcons } from './icon-suggestions.js';
import { maxJobTokens, budgetIncrement } from './budget.js';
import { query, migrate } from './db.js';
import { origin, production, secureCookie } from './config.js';
import { digest, hashPassword, verifyPassword, sessionUser, newSession } from './auth.js';
import { deckSchema, type Deck, type DeckRecord } from '../shared/model.js';
import { exampleDeck } from '../shared/demo.js';
import { loadFonts, listFonts, fontFile, addFont } from './fonts.js';
import { renderSvg, validateSlide } from '../shared/render.js';
import { publicProfiles, resolveProfile, ProviderSession } from './providers.js';
import { rules, designInstructions } from './rules.js';
import { exportZip, exportPptx } from './export.js';

declare module 'fastify' { interface FastifyRequest { user: { id:string;email:string;role:string } | null } }
const error=(message:string,statusCode=400)=>Object.assign(new Error(message),{statusCode});
const credentials=z.object({email:z.email().max(254).transform(s=>s.toLowerCase()),password:z.string().min(12).max(200)});
const generation=z.object({mode:z.enum(['story','specified','revise']),prompt:z.string().max(50000).default(''),count:z.number().int().min(1).max(30).optional(),specs:z.array(z.object({title:z.string().min(1).max(200),content:z.string().max(8000)})).min(1).max(30).optional(),slideId:z.string().optional(),profileId:z.string().min(1),model:z.string().max(150).optional()});
const cookieOptions={httpOnly:true,secure:secureCookie,sameSite:'strict' as const,path:'/',maxAge:7*24*3600};
async function ownedDeck(id:string,userId:string):Promise<DeckRecord> {
  const {rows}=await query('SELECT id,revision,document,updated_at FROM decks WHERE id=$1 AND user_id=$2',[id,userId]);
  if(!rows[0])throw error('Präsentation nicht gefunden.',404);return rows[0];
}
async function insertDeck(userId:string,document:Deck) {
  const id=crypto.randomUUID();
  const {rows}=await query(`WITH d AS (INSERT INTO decks(id,user_id,document) VALUES($1,$2,$3) RETURNING *), v AS (INSERT INTO versions(id,deck_id,revision,document,label) SELECT $4,id,revision,document,'Erstellt' FROM d) SELECT id,revision,document,updated_at FROM d`,[id,userId,JSON.stringify(document),crypto.randomUUID()]);
  return rows[0];
}
async function saveDeck(id:string,userId:string,revision:number,document:Deck,label:string) {
  const {rows}=await query(`WITH d AS (UPDATE decks SET document=$1,revision=revision+1,updated_at=now() WHERE id=$2 AND user_id=$3 AND revision=$4 RETURNING *), v AS (INSERT INTO versions(id,deck_id,revision,document,label) SELECT $5,id,revision,document,$6 FROM d) SELECT id,revision,document,updated_at FROM d`,[JSON.stringify(document),id,userId,revision,crypto.randomUUID(),label]);
  if(!rows[0])throw error('Der Entwurf wurde zwischenzeitlich geändert. Aktuellen Stand laden und Änderung erneut anwenden.',409);return rows[0];
}
const param=(req:FastifyRequest,name='id')=>(req.params as Record<string,string>)[name];
export async function createApp() {
  await migrate();
  await query(`CREATE UNIQUE INDEX IF NOT EXISTS single_initial_admin ON users(role) WHERE role='admin'`);
  const app=Fastify({logger:production?{redact:['req.headers.cookie','req.headers.authorization','req.body']}:false,bodyLimit:2*1024*1024});
  app.decorateRequest('user',null);
  await app.register(cookie);
  await app.register(multipart,{limits:{fileSize:5*1024*1024,files:1,fields:2}});
  await app.register(rateLimit,{max:500,timeWindow:'1 minute',hook:'preHandler',keyGenerator:req=>req.user?.id||req.ip});
  app.addHook('onRequest',async(req,reply)=>{
    reply.header('X-Content-Type-Options','nosniff').header('Referrer-Policy','same-origin').header('X-Frame-Options','DENY');
    reply.header('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'");
    if(req.url.startsWith('/api/')) {
      reply.header('Cache-Control','no-store');
      if(!['GET','HEAD','OPTIONS'].includes(req.method)) {
        const allowed=[origin,...(!production?['http://127.0.0.1:5173','http://localhost:5173','http://127.0.0.1:3100','http://localhost:3100']:[])];
        if(!req.headers.origin || !allowed.includes(req.headers.origin))throw error('Unzulässiger Request-Ursprung.',403);
      }
      req.user=await sessionUser(req.cookies.folio_session);
      const path=req.url.split('?')[0];
      if(!['/api/health','/api/auth/status','/api/auth/login','/api/auth/setup'].includes(path)&&!req.user)throw error('Bitte anmelden.',401);
    }
  });
  app.setErrorHandler((err,req,reply)=>{
    if(err instanceof ZodError)return reply.code(400).send({error:'Ungültige Eingaben.',details:err.issues.map(i=>i.message).slice(0,5)});
    const e=err as Error & {statusCode?:number;code?:string};
    if(e.code==='23505')return reply.code(409).send({error:'Eintrag existiert bereits oder Einrichtung wurde abgeschlossen.'});
    if(e.statusCode && e.statusCode<500)return reply.code(e.statusCode).send({error:e.message});
    req.log.error({err},'Request failed');return reply.code(500).send({error:'Serverfehler. Bitte erneut versuchen oder Serverprotokoll prüfen.'});
  });
  app.get('/api/health',async()=>{await query('SELECT 1');return {status:'ok'};});
  app.get('/api/auth/status',async req=>({user:req.user,needsSetup:!(await query('SELECT id FROM users LIMIT 1')).rows.length,requiresSetupToken:!!process.env.SETUP_TOKEN}));
  app.post('/api/auth/setup',{config:{rateLimit:{max:5,timeWindow:'10 minutes'}}},async(req,reply)=>{
    const input=credentials.extend({setupToken:z.string().optional()}).parse(req.body);
    const secret=process.env.SETUP_TOKEN;
    if(secret) {const a=Buffer.from(digest(secret)),b=Buffer.from(digest(input.setupToken||''));if(!timingSafeEqual(a,b))throw error('Einrichtungsschlüssel ungültig.',403);}
    if((await query('SELECT id FROM users LIMIT 1')).rows.length)throw error('Einrichtung bereits abgeschlossen.',409);
    const id=crypto.randomUUID();
    const result=await query(`INSERT INTO users(id,email,password_hash,role) SELECT $1,$2,$3,'admin' WHERE NOT EXISTS(SELECT 1 FROM users) RETURNING id`,[id,input.email,await hashPassword(input.password)]);
    if(!result.rows.length)throw error('Einrichtung bereits abgeschlossen.',409);
    await insertDeck(id,exampleDeck());
    reply.setCookie('folio_session',await newSession(id),cookieOptions);return {ok:true};
  });
  app.post('/api/auth/login',{config:{rateLimit:{max:15,timeWindow:'10 minutes'}}},async(req,reply)=>{
    const input=credentials.parse(req.body);
    const {rows}=await query('SELECT * FROM users WHERE email=$1',[input.email]);
    const dummy='00000000000000000000000000000000:'+ '00'.repeat(64);
    const valid=await verifyPassword(input.password,rows[0]?.password_hash||dummy);
    if(!rows[0]||!valid)throw error('E-Mail oder Passwort falsch.',401);
    reply.setCookie('folio_session',await newSession(rows[0].id),cookieOptions);return {ok:true};
  });
  app.post('/api/auth/logout',async(req,reply)=>{if(req.cookies.folio_session)await query('DELETE FROM sessions WHERE token_hash=$1',[digest(req.cookies.folio_session)]);reply.clearCookie('folio_session',{path:'/'});return {ok:true};});
  app.post('/api/users',async req=>{
    if(req.user!.role!=='admin')throw error('Administrator erforderlich.',403);
    const input=credentials.parse(req.body);const id=crypto.randomUUID();
    await query('INSERT INTO users(id,email,password_hash) VALUES($1,$2,$3)',[id,input.email,await hashPassword(input.password)]);return {id,email:input.email};
  });
  app.get('/api/config',async()=>({profiles:publicProfiles(),rules,designInstructions,features:{nativePptx:true,visionReview:false}}));
  app.post('/api/icons/suggest',{config:{rateLimit:{max:6,timeWindow:'1 minute'}}},async req=>{
    const input=z.object({deckId:z.string(),slideId:z.string(),elementId:z.string().optional(),query:z.string().max(300).default(''),profileId:z.string(),model:z.string().max(150).optional()}).parse(req.body);
    const deck=await ownedDeck(input.deckId,req.user!.id);const slide=deck.document.slides.find(s=>s.id===input.slideId);
    if(!slide)throw error('Folie nicht gefunden.',404);
    const element=input.elementId?slide.elements.find(e=>e.id===input.elementId):undefined;
    if(input.elementId&&(!element||element.type!=='icon'))throw error('Icon nicht gefunden.',404);
    try{return await suggestIcons({query:input.query,context:[slide.title,...slide.elements.filter(e=>e.type==='text').map(e=>e.text)].join('\n').slice(0,8000),current:element?.iconId||'',profileId:input.profileId,model:input.model});}catch(e){throw error((e as Error).message);}
  });
  app.post('/api/models/test',{config:{rateLimit:{max:6,timeWindow:'1 minute'}}},async req=>{
    const input=z.object({profileId:z.string(),model:z.string().max(150).optional()}).parse(req.body);
    let profile;try{profile=resolveProfile(input.profileId,input.model);}catch(e){throw error((e as Error).message);}
    if(profile.adapter==='demo')return {ok:true,message:'Demomodus: kein API-Aufruf.'};
    const session=new ProviderSession({...profile,maxOutputTokens:1024},'Call the supplied echo tool with value folio. After its result respond OK.','Test tool calling.');
    const tools=[{name:'echo',description:'Connection test. Echo value.',parameters:{type:'object',properties:{value:{type:'string'}},required:['value'],additionalProperties:false}}];
    try {
      const signal=AbortSignal.timeout(90000);const turn=await session.next(tools,signal);
      if(!turn.calls.length||turn.calls.some(c=>c.name!=='echo'||(c.arguments as any)?.value!=='folio'))throw new Error('Modell hat den erwarteten Tool-Aufruf nicht geliefert.');
      session.results(turn,turn.calls.map(()=>({value:'folio'})));await session.next(tools,signal);
      return {ok:true,message:'Tool-Aufruf und Rückgabe erfolgreich geprüft.'};
    }catch(e){throw error((e as Error).message);}
  });
  app.get('/api/decks',async req=>(await query('SELECT id,revision,document,updated_at FROM decks WHERE user_id=$1 ORDER BY updated_at DESC',[req.user!.id])).rows);
  app.post('/api/decks',async req=>{
    const input=z.object({title:z.string().min(1).max(200),document:deckSchema.optional()}).parse(req.body);
    return insertDeck(req.user!.id,input.document||deckSchema.parse({title:input.title,slides:[]}));
  });
  app.get('/api/decks/:id',async req=>ownedDeck(param(req),req.user!.id));
  app.put('/api/decks/:id',async req=>{
    const input=z.object({revision:z.number().int(),document:deckSchema}).parse(req.body);
    await ownedDeck(param(req),req.user!.id);
    const fonts=await loadFonts(req.user!.id);
    if(input.document.slides.some(s=>s.elements.some(e=>e.type==='text'&&!fonts.has(e.fontId))))throw error('Unbekannte Schriftart.');
    return saveDeck(param(req),req.user!.id,input.revision,input.document,'Bearbeitet');
  });
  app.delete('/api/decks/:id',async req=>{await ownedDeck(param(req),req.user!.id);await query('DELETE FROM decks WHERE id=$1 AND user_id=$2',[param(req),req.user!.id]);return {ok:true};});
  app.post('/api/decks/:id/duplicate',async req=>{const deck=await ownedDeck(param(req),req.user!.id);return insertDeck(req.user!.id,{...deck.document,title:deck.document.title+' – Kopie'});});
  app.get('/api/decks/:id/versions',async req=>{await ownedDeck(param(req),req.user!.id);return (await query('SELECT id,revision,label,created_at FROM versions WHERE deck_id=$1 ORDER BY revision DESC LIMIT 100',[param(req)])).rows;});
  app.post('/api/decks/:id/restore',async req=>{
    const input=z.object({versionId:z.string(),revision:z.number().int()}).parse(req.body);await ownedDeck(param(req),req.user!.id);
    const {rows}=await query('SELECT document FROM versions WHERE id=$1 AND deck_id=$2',[input.versionId,param(req)]);
    if(!rows[0])throw error('Version nicht gefunden.',404);
    return saveDeck(param(req),req.user!.id,input.revision,rows[0].document,'Wiederhergestellt');
  });
  app.get('/api/fonts',async req=>listFonts(req.user!.id));
  app.get('/api/fonts/:id/file',async(req,reply)=>reply.type('font/ttf').send(await readFile(await fontFile(req.user!.id,param(req)))));
  app.post('/api/fonts',async req=>{
    const count=(await query('SELECT count(*)::int AS n FROM fonts WHERE user_id=$1',[req.user!.id])).rows[0].n;
    if(count>=30)throw error('Maximal 30 eigene Schriftdateien.');
    const file=await req.file();if(!file||! /\.(ttf|otf)$/i.test(file.filename))throw error('Eine TTF- oder OTF-Datei auswählen.');
    return addFont(req.user!.id,await file.toBuffer());
  });
  app.post('/api/decks/:id/generate',{config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async req=>{
    const input=generation.parse(req.body);const deck=await ownedDeck(param(req),req.user!.id);
    try{resolveProfile(input.profileId,input.model);}catch(e){throw error((e as Error).message);}
    if(input.mode==='specified') {if(!input.specs?.length||input.specs.length!==input.count)throw error('Für jede vorgegebene Folie Titel und Inhalt angeben.');}
    if(input.mode==='story'&&!input.prompt.trim())throw error('Bitte eine Story eingeben.');
    if(input.mode==='revise'&&(!input.prompt.trim()||!deck.document.slides.some(s=>s.id===input.slideId)))throw error('Folie und Änderungswunsch fehlen.');
    if((await query(`SELECT id FROM jobs WHERE user_id=$1 AND status IN ('queued','running','paused_budget')`,[req.user!.id])).rows.length>=3)throw error('Maximal drei aktive Aufträge.',429);
    const id=crypto.randomUUID();
    const document={...deck.document,story:input.mode==='revise'?deck.document.story:input.prompt};
    await query('INSERT INTO jobs(id,user_id,deck_id,base_revision,request,working_document,rules,token_budget) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,req.user!.id,deck.id,deck.revision,JSON.stringify(input),JSON.stringify(document),JSON.stringify(rules),Math.min(rules.agent.maxTokens,maxJobTokens())]);
    return {id,status:'queued'};
  });
  app.get('/api/decks/:id/jobs',async req=>{await ownedDeck(param(req),req.user!.id);return (await query('SELECT id,status,progress,error,created_at FROM jobs WHERE deck_id=$1 AND user_id=$2 ORDER BY created_at DESC LIMIT 10',[param(req),req.user!.id])).rows;});
  app.get('/api/jobs/:id',async req=>{
    const {rows}=await query('SELECT id,deck_id,status,progress,log,error,usage,working_document,result,base_revision,token_budget FROM jobs WHERE id=$1 AND user_id=$2',[param(req),req.user!.id]);
    if(!rows[0])throw error('Auftrag nicht gefunden.',404);return {...rows[0],max_token_budget:maxJobTokens(),budget_increment:budgetIncrement};
  });
  app.post('/api/jobs/:id/resume',async req=>{
    const input=z.object({expectedBudget:z.number().int().positive()}).parse(req.body);
    const {rows}=await query('SELECT * FROM jobs WHERE id=$1 AND user_id=$2',[param(req),req.user!.id]);
    const job=rows[0];if(!job)throw error('Auftrag nicht gefunden.',404);
    if(job.status!=='paused_budget'||!job.checkpoint||job.token_budget!==input.expectedBudget)throw error('Budgetfreigabe ist nicht mehr aktuell. Bitte Auftrag neu laden.',409);
    const budget=Math.min(job.token_budget+budgetIncrement,maxJobTokens());
    if(budget<=job.token_budget)throw error('Serverseitige Tokenobergrenze erreicht. Administrator kontaktieren.',409);
    const updated=await query(`UPDATE jobs SET token_budget=$1,status='queued',attempts=GREATEST(attempts-1,0),lease_owner=NULL,lease_until=NULL,error=NULL,updated_at=now() WHERE id=$2 AND user_id=$3 AND status='paused_budget' AND token_budget=$4 RETURNING id`,[budget,job.id,req.user!.id,input.expectedBudget]);
    if(!updated.rows.length)throw error('Auftrag wurde bereits fortgesetzt.',409);
    return {ok:true,token_budget:budget};
  });
  app.post('/api/jobs/:id/cancel',async req=>{await query(`UPDATE jobs SET status='cancelled',updated_at=now() WHERE id=$1 AND user_id=$2 AND status IN ('queued','running','paused_budget')`,[param(req),req.user!.id]);return {ok:true};});
  app.post('/api/jobs/:id/apply',async req=>{
    const {rows}=await query(`SELECT * FROM jobs WHERE id=$1 AND user_id=$2 AND status='completed'`,[param(req),req.user!.id]);
    if(!rows[0])throw error('Kein abgeschlossener Entwurf zum Übernehmen.',409);
    const job=rows[0];const deck=await saveDeck(job.deck_id,req.user!.id,job.base_revision,deckSchema.parse(job.result),'KI-Entwurf übernommen');
    await query(`UPDATE jobs SET status='applied' WHERE id=$1`,[job.id]);return deck;
  });
  app.get('/api/decks/:id/validate',async req=>{const deck=await ownedDeck(param(req),req.user!.id),fonts=await loadFonts(req.user!.id);return deck.document.slides.flatMap(s=>validateSlide(s,fonts));});
  app.get('/api/decks/:id/slides/:slideId.svg',async(req,reply)=>{
    const deck=await ownedDeck(param(req),req.user!.id),slide=deck.document.slides.find(s=>s.id===param(req,'slideId'));
    if(!slide)throw error('Folie nicht gefunden.',404);
    const {text}=req.query as {text?:string};
    return reply.type('image/svg+xml').header('Content-Disposition','attachment; filename="folie.svg"').send(renderSvg(slide,await loadFonts(req.user!.id),text!=='true'));
  });
  app.get('/api/decks/:id/export',async(req,reply)=>{
    const {format}=z.object({format:z.enum(['svg','svg-text','pptx','pptx-native','json'])}).parse(req.query);
    const deck=await ownedDeck(param(req),req.user!.id);if(!deck.document.slides.length)throw error('Präsentation enthält keine Folien.');
    const fonts=await loadFonts(req.user!.id);
    if(format==='json')return reply.type('application/json').header('Content-Disposition','attachment; filename="presentation.json"').send(JSON.stringify(deck.document,null,2));
    const pptx=format.startsWith('pptx');
    const data=pptx?await exportPptx(deck.document,fonts,format==='pptx-native'):await exportZip(deck.document,fonts,format!=='svg-text');
    return reply.type(pptx?'application/vnd.openxmlformats-officedocument.presentationml.presentation':'application/zip').header('Content-Disposition',`attachment; filename="praesentation.${pptx?'pptx':'zip'}"`).send(data);
  });
  if(existsSync(resolve('dist/web/index.html'))) {
    await app.register(staticFiles,{root:resolve('dist/web'),prefix:'/',wildcard:true});
    app.setNotFoundHandler((req,reply)=>/^\/(api|assets|fonts)\//.test(req.url)?reply.code(404).send({error:'Nicht gefunden.'}):reply.sendFile('index.html'));
  }
  return app;
}
