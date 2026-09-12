import { query } from './db.js';
import { loadFonts } from './fonts.js';
import { definitions, ToolContext, type AgentRequest } from './tools.js';
import { ProviderSession, resolveProfile } from './providers.js';
import { demoFromInput } from '../shared/demo.js';
import { newSlide, type Deck } from '../shared/model.js';
import { maxJobTokens } from './budget.js';
const workerId = crypto.randomUUID();
let running=false;
export async function workOnce() {
  const claim=await query(`UPDATE jobs SET status='running',attempts=attempts+1,lease_owner=$1,lease_until=now()+interval '2 minutes',updated_at=now() WHERE id=(SELECT id FROM jobs WHERE (status='queued' OR (status='running' AND lease_until<now())) AND attempts<3 ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`,[workerId]);
  const job=claim.rows[0];
  if (!job) return;
  const controller=new AbortController();
  const limit=setTimeout(()=>controller.abort(),job.rules.agent.maxRuntimeSeconds*1000);
  const heartbeat=setInterval(async()=>{
    try { const r=await query(`UPDATE jobs SET lease_until=now()+interval '2 minutes' WHERE id=$1 AND status='running' AND lease_owner=$2 RETURNING id`,[job.id,workerId]); if(!r.rows.length)controller.abort(); }
    catch { controller.abort(); }
  },20000);
  let usage=job.usage || 0; const log:any[]=job.log || [];
  let checkpoint:any=job.checkpoint;
  let session:ProviderSession|undefined;
  let calls=checkpoint?.calls || 0, steps=checkpoint?.steps || 0;
  let pending:any=checkpoint?.pending || null;
  const budget=Math.min(job.token_budget ?? job.rules.agent.maxTokens,maxJobTokens());
  const write=async(context:ToolContext,status='running',error:string|null=null)=>{
    if(controller.signal.aborted && status==='running')throw new Error('Auftrag abgebrochen oder Zeitlimit erreicht.');
    checkpoint={history:session?.history,calls,steps,pending,outlineSet:context.outlineSet,touched:[...context.touched],corrected:[...context.corrected],completed:context.completed};
    const result=await query(`UPDATE jobs SET working_document=$1,log=$2,progress=$3,status=$4,error=$5,usage=$6,result=$7,checkpoint=$10,updated_at=now() WHERE id=$8 AND status='running' AND lease_owner=$9 RETURNING id`,[JSON.stringify(context.document),JSON.stringify(log),status==='completed'?100:Math.min(95,Math.round(context.touched.size/Math.max(1,context.document.slides.length)*90)),status,error,usage,status==='completed'?JSON.stringify(context.document):null,job.id,workerId,JSON.stringify(checkpoint)]);
    if(!result.rows.length)throw new Error('Auftrag nicht mehr aktiv.');
  };
  let context:ToolContext|undefined;
  try {
    const request:AgentRequest=job.request;
    const document:Deck=structuredClone(job.working_document);
    const fonts=await loadFonts(job.user_id);
    // A reclaimed job restarts on the persisted working draft; all writes are isolated from the accepted deck.
    if(request.mode==='specified'&&!checkpoint) document.slides=(request.specs||[]).map(s=>newSlide(s.title));
    context=new ToolContext(document,request,fonts,job.rules);
    if(checkpoint){context.outlineSet=checkpoint.outlineSet;context.touched=new Set(checkpoint.touched);context.corrected=new Map(checkpoint.corrected);context.completed=!!checkpoint.completed;}
    if(context.completed){await write(context,'completed');return;}
    const profile=resolveProfile(request.profileId,request.model);
    if(profile.adapter==='demo') {
      if(request.mode==='revise') {
        const slide=structuredClone(context.getSlide(request.slideId!));
        const target=slide.elements.find(e=>e.type==='text'&&!e.locked&&e.fontSize<60);
        if(!target)throw new Error('Kein frei bearbeitbares Textfeld für die Demo gefunden.');
        target.text=request.prompt.slice(0,180);
        context.replace(slide);
      } else {
        document.slides=demoFromInput(request.prompt,request.count||6,request.specs||[]);
        document.slides.forEach(s=>context!.touched.add(s.id));
      }
      log.push({tool:'demo',message:'Deterministisches Layoutbeispiel ohne LLM-Aufruf.',at:new Date().toISOString()});
      const result=await context.execute('finish',{summary:'Demo erstellt.'});
      if(!result.completed)throw new Error('Demoinhalte sind zu lang. Bitte kürzen.');
      await write(context,'completed'); return;
    }
    const prompt=JSON.stringify({ request,initialDeck:document });
    session=new ProviderSession(profile,context.instructions(),prompt);
    if(checkpoint?.history)session.history=checkpoint.history;
    while(pending || steps<job.rules.agent.maxSteps) {
      if(controller.signal.aborted)throw new Error('Auftrag abgebrochen oder Zeitlimit erreicht.');
      if(!pending){
        const reserved=session.estimateNextTokens(definitions);
        if(usage+reserved>budget){
          await write(context,'paused_budget',`Budgetfreigabe erforderlich: Für den nächsten Aufruf werden vorsichtig ${reserved.toLocaleString('de-DE')} Tokens einschließlich maximaler Antwort reserviert; verfügbar sind ${Math.max(0,budget-usage).toLocaleString('de-DE')}. Es wurde kein weiterer Modellaufruf gesendet.`);
          return;
        }
        // Persist input state before calling the provider. Returned calls and usage are
        // checkpointed before executing tools, and each tool result with its document.
        await write(context);
        const turn=await session.next(definitions,controller.signal);
        usage+=turn.usage;steps++;
        pending={turn,results:[]};
        await write(context);
      }
      const turn=pending.turn;
      if(!turn.calls.length)throw new Error('Das Modell hat keine Tools aufgerufen oder vor finish beendet. Ein Modell mit Function Calling wählen.');
      const results:any[]=pending.results;
      for(const call of turn.calls.slice(results.length)) {
        if(++calls>job.rules.agent.maxToolCalls)throw new Error('Toolbudget erreicht.');
        if(controller.signal.aborted)throw new Error('Auftrag abgebrochen.');
        try {
          const result=await context.execute(call.name,call.arguments);results.push(result);
          log.push({tool:call.name,message:result.completed?'Entwurf geprüft.':'Ausgeführt',at:new Date().toISOString()});
        } catch(error) { const message=error instanceof Error?error.message:'Toolfehler';results.push({error:message});log.push({tool:call.name,message:message.slice(0,600),at:new Date().toISOString()}); }
        await write(context);
        if(context.completed)break;
      }
      if(context.completed) {await write(context,'completed');return;}
      session.results(turn,results);
      pending=null;
      await write(context);
    }
    throw new Error('Maximale Agentenschritte erreicht.');
  } catch(error) {
    const message=error instanceof Error?error.message:'Generierung fehlgeschlagen.';
    if(context) { try {await write(context,'failed',message);}catch{/* Cancelled or lease lost. */} }
    else await query(`UPDATE jobs SET status='failed',error=$1,updated_at=now() WHERE id=$2 AND status='running' AND lease_owner=$3`,[message,job.id,workerId]);
  } finally {clearTimeout(limit);clearInterval(heartbeat);}
}
export function startWorker() {
  const timer=setInterval(async()=>{
    if(running)return;running=true;
    try {
      await query(`UPDATE jobs SET status='failed',error='Wiederholungslimit nach Worker-Unterbrechungen erreicht.' WHERE status='running' AND lease_until<now() AND attempts>=3`);
      await workOnce();
    }catch(error){console.error('Worker:',error instanceof Error?error.message:'Fehler');}finally{running=false;}
  },1000);
  return ()=>clearInterval(timer);
}
