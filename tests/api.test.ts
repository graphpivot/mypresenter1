import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createServer } from 'node:http';
import { rm,readFile } from 'node:fs/promises';
process.env.STORAGE_PATH=resolve('../../work',`api-test-${process.pid}`);
process.env.ALLOW_DEMO='true';delete process.env.DATABASE_URL;delete process.env.SETUP_TOKEN;
const {createApp}=await import('../server/app.js');
const {db,query}=await import('../server/db.js');
const {workOnce}=await import('../server/worker.js');
const app=await createApp();let cookie='';let deck:any;
const inject=(method:any,url:string,payload?:any,auth=true)=>app.inject({method,url,payload,headers:{origin:'http://127.0.0.1:3100',...(auth?{cookie}:{})}});
before(async()=>{
  const setup=await inject('POST','/api/auth/setup',{email:'test@folio.local',password:'Test-only-password-123'});assert.equal(setup.statusCode,200,setup.body);cookie=String(setup.headers['set-cookie']).split(';')[0];
  const decks=await inject('GET','/api/decks');deck=decks.json()[0];
});
after(async()=>{await app.close();await(await db()).close();const root=resolve('../../work');const target=resolve(process.env.STORAGE_PATH!);assert.ok(target.startsWith(root+ (process.platform==='win32'?'\\':'/')));await rm(target,{recursive:true,force:true});});
test('Authentication, CSRF and first-account protection',async()=>{
  assert.equal((await inject('GET','/api/decks',undefined,false)).statusCode,401);
  assert.equal((await app.inject({method:'POST',url:'/api/decks',payload:{title:'x'},headers:{cookie,origin:'https://evil.example'}})).statusCode,403);
  assert.equal((await inject('POST','/api/auth/setup',{email:'other@folio.local',password:'Test-only-password-123'})).statusCode,409);
});
test('Ownership and stale revision checks',async()=>{
  const created=await inject('POST','/api/users',{email:'user@folio.local',password:'Test-only-password-123'});assert.equal(created.statusCode,200);
  const login=await inject('POST','/api/auth/login',{email:'user@folio.local',password:'Test-only-password-123'},false);const otherCookie=String(login.headers['set-cookie']).split(';')[0];
  assert.equal((await app.inject({method:'GET',url:`/api/decks/${deck.id}`,headers:{cookie:otherCookie}})).statusCode,404);
  const save=await inject('PUT',`/api/decks/${deck.id}`,{revision:deck.revision,document:{...deck.document,title:'Saved'}});assert.equal(save.statusCode,200);deck=save.json();
  assert.equal((await inject('PUT',`/api/decks/${deck.id}`,{revision:1,document:deck.document})).statusCode,409);
  assert.equal((await inject('GET',`/api/decks/${deck.id}/versions`)).json().length,2);
});
test('Exact-count demo generation is isolated until explicit apply',async()=>{
  const gen=await inject('POST',`/api/decks/${deck.id}/generate`,{mode:'specified',count:2,specs:[{title:'Erste Aussage',content:'Verbindlicher Inhalt A'},{title:'Zweite Aussage',content:'Verbindlicher Inhalt B'}],profileId:'demo'});
  assert.equal(gen.statusCode,200,gen.body);await workOnce();
  const job=(await inject('GET',`/api/jobs/${gen.json().id}`)).json();assert.equal(job.status,'completed',JSON.stringify(job));assert.equal(job.result.slides.length,2);
  assert.equal((await inject('GET',`/api/decks/${deck.id}`)).json().document.slides.length,3);
  const applied=await inject('POST',`/api/jobs/${job.id}/apply`);assert.equal(applied.statusCode,200,applied.body);deck=applied.json();assert.equal(deck.document.slides.length,2);
  assert.equal((await inject('POST',`/api/jobs/${job.id}/apply`)).statusCode,409);
});
test('Downloads and cancellation are authorized and functional',async()=>{
  const svg=await inject('GET',`/api/decks/${deck.id}/slides/${deck.document.slides[0].id}.svg`);assert.equal(svg.statusCode,200);assert.match(svg.body,/viewBox/);
  const zip=await inject('GET',`/api/decks/${deck.id}/export?format=svg`);assert.equal(zip.statusCode,200);assert.equal(zip.rawPayload.slice(0,2).toString(),'PK');
  const gen=await inject('POST',`/api/decks/${deck.id}/generate`,{mode:'story',prompt:'Test',profileId:'demo'});await inject('POST',`/api/jobs/${gen.json().id}/cancel`);await workOnce();
  assert.equal((await inject('GET',`/api/jobs/${gen.json().id}`)).json().status,'cancelled');
});
test('Uploaded fonts are parsed and owner-scoped',async()=>{
  const bytes=await readFile('public/fonts/Carlito-Regular.ttf');const boundary='folio-font-test-boundary';
  const body=Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="custom.ttf"\r\nContent-Type: font/ttf\r\n\r\n`),bytes,Buffer.from(`\r\n--${boundary}--\r\n`)]);
  const upload=await app.inject({method:'POST',url:'/api/fonts',headers:{origin:'http://127.0.0.1:3100',cookie,'content-type':`multipart/form-data; boundary=${boundary}`},payload:body});assert.equal(upload.statusCode,200,upload.body);
  const fontId=upload.json().id;assert.equal((await inject('GET',`/api/fonts/${fontId}/file`)).statusCode,200);
  const login=await inject('POST','/api/auth/login',{email:'user@folio.local',password:'Test-only-password-123'},false);const other=String(login.headers['set-cookie']).split(';')[0];
  assert.equal((await app.inject({method:'GET',url:`/api/fonts/${fontId}/file`,headers:{cookie:other}})).statusCode,404);
});
test('A completed job cannot overwrite a newer manual edit',async()=>{
  const gen=await inject('POST',`/api/decks/${deck.id}/generate`,{mode:'story',prompt:'A concise story',count:2,profileId:'demo'});assert.equal(gen.statusCode,200);await workOnce();
  const updated=await inject('PUT',`/api/decks/${deck.id}`,{revision:deck.revision,document:{...deck.document,title:'Manuelle Änderung bleibt erhalten'}});assert.equal(updated.statusCode,200);deck=updated.json();
  const apply=await inject('POST',`/api/jobs/${gen.json().id}/apply`);assert.equal(apply.statusCode,409);
  assert.equal((await inject('GET',`/api/decks/${deck.id}`)).json().document.title,'Manuelle Änderung bleibt erhalten');
});
test('Restoring a version creates a new revision',async()=>{
  const versions=(await inject('GET',`/api/decks/${deck.id}/versions`)).json();
  const restored=await inject('POST',`/api/decks/${deck.id}/restore`,{versionId:versions.at(-1).id,revision:deck.revision});assert.equal(restored.statusCode,200);assert.equal(restored.json().revision,deck.revision+1);assert.equal(restored.json().document.slides.length,3);
});
test('Agent runs real HTTP tool loop against a controlled model fixture',async()=>{
  let calls=0;
  const mock=createServer(async(req,res)=>{
    let body='';for await(const chunk of req)body+=chunk;
    const input=JSON.parse(body);assert.ok(input.tools.some((t:any)=>t.function.name==='put_slide'));
    let tool:any;
    if(calls===0)tool={name:'get_context',arguments:'{}'};
    else if(calls===1){const context=JSON.parse(input.messages.at(-1).content);const slide=context.document.slides[0];slide.elements.push({id:'required-body',type:'text',x:80,y:350,width:1500,height:200,text:'Pflichtinhalt aus dem Auftrag',fontId:'carlito',fontSize:40});tool={name:'put_slide',arguments:JSON.stringify({slide})};}
    else tool={name:'finish',arguments:JSON.stringify({summary:'Fertig'})};
    res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{message:{role:'assistant',content:null,tool_calls:[{id:`call-${calls++}`,type:'function',function:tool}]}}],usage:{total_tokens:100}}));
  });
  await new Promise<void>(resolve=>mock.listen(0,'127.0.0.1',resolve));const address=mock.address() as {port:number};
  const previous=process.env.LLM_PROFILES;
  process.env.LLM_PROFILES=JSON.stringify([{id:'fixture',name:'Fixture',adapter:'openai-compatible',model:'fixture-tool-model',baseUrl:`http://127.0.0.1:${address.port}/v1`}]);
  try {
    const created=(await inject('POST','/api/decks',{title:'Tool-Integration'})).json();
    const gen=await inject('POST',`/api/decks/${created.id}/generate`,{mode:'specified',count:1,specs:[{title:'Klare Kernaussage',content:'Pflichtinhalt aus dem Auftrag'}],profileId:'fixture'});assert.equal(gen.statusCode,200,gen.body);
    await workOnce();const result=(await inject('GET',`/api/jobs/${gen.json().id}`)).json();assert.equal(result.status,'completed',JSON.stringify(result));assert.equal(result.usage,300);assert.equal(calls,3);assert.ok(result.result.slides[0].elements.some((e:any)=>e.text==='Pflichtinhalt aus dem Auftrag'));
  } finally {if(previous===undefined)delete process.env.LLM_PROFILES;else process.env.LLM_PROFILES=previous;await new Promise<void>((resolve,reject)=>mock.close(e=>e?reject(e):resolve()));}
});

test('Budget pause preserves context, requires owner approval and resumes without replay',async()=>{
  let calls=0;
  const mock=createServer(async(req,res)=>{
    let body='';for await(const chunk of req)body+=chunk;
    const input=JSON.parse(body);let tool:any;
    if(calls===0){
      const initial=JSON.parse(input.messages[1].content).initialDeck;
      const slide=initial.slides[0];slide.elements.push({id:'budget-text',type:'text',x:80,y:350,width:1500,height:200,text:'Gesicherter Zwischenstand',fontId:'carlito',fontSize:40});
      tool={name:'put_slide',arguments:JSON.stringify({slide})};
    }else{
      assert.equal(input.messages.at(-1).role,'tool');
      assert.ok(JSON.parse(input.messages.at(-1).content).slideId);
      tool={name:'finish',arguments:JSON.stringify({summary:'Nach Freigabe fertig'})};
    }
    calls++;res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{message:{role:'assistant',content:null,tool_calls:[{id:`budget-${calls}`,type:'function',function:tool}]}}],usage:{total_tokens:calls===1?150100:100}}));
  });
  await new Promise<void>(resolve=>mock.listen(0,'127.0.0.1',resolve));
  const previous=process.env.LLM_PROFILES;
  process.env.LLM_PROFILES=JSON.stringify([{id:'budget-fixture',name:'Budget fixture',adapter:'openai-compatible',model:'fixture',baseUrl:`http://127.0.0.1:${(mock.address() as any).port}/v1`}]);
  try{
    const created=(await inject('POST','/api/decks',{title:'Budgettest'})).json();
    const gen=await inject('POST',`/api/decks/${created.id}/generate`,{mode:'specified',count:1,specs:[{title:'Budget',content:'Gesicherter Zwischenstand'}],profileId:'budget-fixture'});
    assert.equal(gen.statusCode,200,gen.body);const id=gen.json().id;
    await workOnce();
    let job=(await inject('GET',`/api/jobs/${id}`)).json();
    assert.equal(job.status,'paused_budget');assert.equal(job.usage,150100);assert.equal(job.token_budget,150000);
    assert.ok(job.working_document.slides[0].elements.some((e:any)=>e.id==='budget-text'));assert.equal(job.result,null);
    assert.equal(job.checkpoint,undefined,'Native model history must stay server-side');
    assert.equal((await inject('POST',`/api/jobs/${id}/apply`)).statusCode,409);
    await workOnce();assert.equal(calls,1,'Paused jobs must not call the model');
    const pausedCheckpoint=(await query('SELECT checkpoint FROM jobs WHERE id=$1',[id])).rows[0].checkpoint;
    const login=await inject('POST','/api/auth/login',{email:'user@folio.local',password:'Test-only-password-123'},false);
    const other=String(login.headers['set-cookie']).split(';')[0];
    const forbidden=await app.inject({method:'POST',url:`/api/jobs/${id}/resume`,headers:{origin:'http://127.0.0.1:3100',cookie:other},payload:{expectedBudget:150000}});
    assert.equal(forbidden.statusCode,404);
    process.env.MAX_JOB_TOKENS='150000';
    assert.equal((await inject('POST',`/api/jobs/${id}/resume`,{expectedBudget:150000})).statusCode,409);
    delete process.env.MAX_JOB_TOKENS;
    const resumed=await inject('POST',`/api/jobs/${id}/resume`,{expectedBudget:150000});assert.equal(resumed.statusCode,200,resumed.body);
    assert.equal((await inject('POST',`/api/jobs/${id}/resume`,{expectedBudget:150000})).statusCode,409,'Duplicate approval cannot add budget');
    job=(await inject('GET',`/api/jobs/${id}`)).json();assert.equal(job.usage,150100);assert.equal(job.token_budget,250000);
    await workOnce();job=(await inject('GET',`/api/jobs/${id}`)).json();
    assert.equal(job.status,'completed',JSON.stringify(job));assert.equal(job.usage,150200);assert.equal(calls,2);assert.equal(job.result.slides[0].elements.filter((e:any)=>e.id==='budget-text').length,1);
    const applied=await inject('POST',`/api/jobs/${id}/apply`);assert.equal(applied.statusCode,200,applied.body);
    // Simulate a crashed worker after receiving and checkpointing a finish call,
    // but before executing it. Reclaim must use the saved response, not call HTTP.
    const assistant={role:'assistant',content:null,tool_calls:[{id:'saved-finish',type:'function',function:{name:'finish',arguments:'{"summary":"Recovered"}'}}]};
    pausedCheckpoint.history.push(assistant);
    pausedCheckpoint.pending={turn:{calls:[{id:'saved-finish',name:'finish',arguments:{summary:'Recovered'}}],raw:{choices:[{message:assistant}]},text:'',usage:100},results:[]};
    pausedCheckpoint.steps=2;
    await query(`UPDATE jobs SET status='running',lease_until=now()-interval '1 minute',checkpoint=$1,result=NULL WHERE id=$2`,[JSON.stringify(pausedCheckpoint),id]);
    await workOnce();
    const recovered=(await inject('GET',`/api/jobs/${id}`)).json();assert.equal(recovered.status,'completed');assert.equal(recovered.usage,150200);assert.equal(calls,2,'Saved response survives worker interruption');
    // A paused job can be cancelled and will never be picked up again.
    const cancelled=(await inject('POST',`/api/decks/${created.id}/generate`,{mode:'story',prompt:'Cancel test',profileId:'demo'})).json();
    await query(`UPDATE jobs SET status='paused_budget' WHERE id=$1`,[cancelled.id]);
    await inject('POST',`/api/jobs/${cancelled.id}/cancel`);await workOnce();
    assert.equal((await inject('GET',`/api/jobs/${cancelled.id}`)).json().status,'cancelled');assert.equal(calls,2);
  }finally{delete process.env.MAX_JOB_TOKENS;if(previous===undefined)delete process.env.LLM_PROFILES;else process.env.LLM_PROFILES=previous;await new Promise<void>(resolve=>mock.close(()=>resolve()));}
});

test('Icon elements persist and alternatives are scoped to the presentation owner',async()=>{
  const created=(await inject('POST','/api/decks',{title:'Icon roundtrip'})).json();
  const document={...created.document,slides:[{id:'icon-slide',title:'Icons',elements:[{id:'icon',type:'icon',iconId:'person-fill',x:80,y:350,width:100,height:100,fill:'#FF0000'}]}]};
  const saved=await inject('PUT',`/api/decks/${created.id}`,{revision:created.revision,document});assert.equal(saved.statusCode,200,saved.body);
  assert.equal((await inject('GET',`/api/decks/${created.id}`)).json().document.slides[0].elements[0].iconId,'person-fill');
  const invalid=structuredClone(saved.json().document);invalid.slides[0].elements[0].iconId='github';
  assert.equal((await inject('PUT',`/api/decks/${created.id}`,{revision:saved.json().revision,document:invalid})).statusCode,400);
  const login=await inject('POST','/api/auth/login',{email:'user@folio.local',password:'Test-only-password-123'},false);
  const other=String(login.headers['set-cookie']).split(';')[0];
  const result=await app.inject({method:'POST',url:'/api/icons/suggest',headers:{origin:'http://127.0.0.1:3100',cookie:other},payload:{deckId:created.id,slideId:'icon-slide',elementId:'icon',profileId:'demo'}});
  assert.equal(result.statusCode,404);
});

test('Preflight pauses below the budget before the final finish request',async()=>{
  let calls=0;
  const mock=createServer(async(req,res)=>{
    let body='';for await(const chunk of req)body+=chunk;
    const input=JSON.parse(body);let tool:any;
    if(calls===0){
      const slide=JSON.parse(input.messages[1].content).initialDeck.slides[0];
      slide.elements.push({id:'preflight-text',type:'text',x:80,y:350,width:1400,height:150,text:'Budgetprüfung vor Abschluss',fontId:'carlito',fontSize:40});
      tool={name:'put_slide',arguments:JSON.stringify({slide})};
    }else tool={name:'finish',arguments:'{"summary":"Fertig"}'};
    calls++;res.setHeader('content-type','application/json');
    res.end(JSON.stringify({choices:[{message:{role:'assistant',content:null,tool_calls:[{id:`preflight-${calls}`,type:'function',function:tool}]}}],usage:{total_tokens:calls===1?140000:20000}}));
  });
  await new Promise<void>(resolve=>mock.listen(0,'127.0.0.1',resolve));
  const previous=process.env.LLM_PROFILES;
  process.env.LLM_PROFILES=JSON.stringify([{id:'preflight',name:'Preflight',adapter:'openai-compatible',model:'fixture',baseUrl:`http://127.0.0.1:${(mock.address() as any).port}/v1`}]);
  try{
    const deck=(await inject('POST','/api/decks',{title:'Preflight'})).json();
    const generated=await inject('POST',`/api/decks/${deck.id}/generate`,{mode:'specified',count:1,specs:[{title:'Prüfung',content:'Budgetprüfung vor Abschluss'}],profileId:'preflight'});
    assert.equal(generated.statusCode,200,generated.body);const id=generated.json().id;
    await workOnce();let job=(await inject('GET',`/api/jobs/${id}`)).json();
    assert.equal(job.status,'paused_budget');assert.equal(job.usage,140000);assert.ok(job.usage<job.token_budget);
    assert.equal(calls,1,'Final finish request must not be sent before approval');assert.match(job.error,/kein weiterer Modellaufruf/);
    await workOnce();assert.equal(calls,1);
    assert.equal((await inject('POST',`/api/jobs/${id}/resume`,{expectedBudget:150000})).statusCode,200);
    await workOnce();job=(await inject('GET',`/api/jobs/${id}`)).json();
    assert.equal(job.status,'completed',JSON.stringify(job));assert.equal(calls,2);assert.equal(job.usage,160000);assert.equal(job.token_budget,250000);
  }finally{if(previous===undefined)delete process.env.LLM_PROFILES;else process.env.LLM_PROFILES=previous;await new Promise<void>(resolve=>mock.close(()=>resolve()));}
});
