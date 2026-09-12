import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir,readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import JSZip from 'jszip';
import { icons,findIcons,iconMarkup } from '../shared/icons.js';
import { elementSchema,newSlide,deckSchema } from '../shared/model.js';
import { elementSvg } from '../shared/render.js';
import { exportPptx } from '../server/export.js';
import { ToolContext } from '../server/tools.js';
import { suggestIcons } from '../server/icon-suggestions.js';

test('Local catalog contains exactly the imported fill SVGs and search caps at ten',async()=>{
  const files=(await readdir('public/icons/bootstrap')).filter(f=>f.endsWith('.svg'));
  assert.equal(files.length,705);assert.equal(icons.length,705);
  assert.ok(files.every(f=>f.includes('fill')));assert.ok(icons.every(i=>files.includes(i.id+'.svg')));
  assert.match(await readFile('public/icons/bootstrap/LICENSE','utf8'),/MIT License/);
  assert.equal(findIcons('').length,10);assert.ok(findIcons('Zusammenarbeit').some(i=>i.category==='Personen'));
  assert.ok(findIcons('Sicherheit').length<=10);assert.throws(()=>iconMarkup('github'));
});
test('Icons validate, preserve geometry on replacement, and embed vectors in SVG and PPTX',async()=>{
  assert.throws(()=>elementSchema.parse({id:'x',type:'icon',iconId:'unknown-fill',x:0,y:0,width:60,height:60}));
  const original=elementSchema.parse({id:'icon',type:'icon',iconId:'person-fill',x:80,y:320,width:90,height:90,fill:'#FF0000'});
  const replacement=elementSchema.parse({...original,iconId:'people-fill'});
  assert.deepEqual({...replacement,iconId:original.iconId},original);
  const svg=elementSvg(replacement,new Map(),true);assert.match(svg,/<path/);assert.match(svg,/viewBox="0 0 16 16"/);assert.match(svg,/Bootstrap Authors/);assert.doesNotMatch(svg,/<image|href=/);
  const deck=deckSchema.parse({title:'Icons',slides:[{id:'s',title:'Icons',elements:[replacement]}]});
  const zip=await JSZip.loadAsync(await exportPptx(deck,new Map(),true));
  const media=Object.keys(zip.files).filter(f=>f.endsWith('.svg'));assert.ok(media.length);assert.match(await zip.file(media[0])!.async('string'),/Bootstrap/);
});
test('Agent icon tools return known IDs and respect locked icons',async()=>{
  const slide=newSlide('Icon');slide.elements=[];
  const icon=elementSchema.parse({id:'i',type:'icon',iconId:'person-fill',x:80,y:320,width:90,height:90,locked:true});slide.elements.push(icon);
  const context=new ToolContext(deckSchema.parse({title:'Icon',slides:[slide]}),{mode:'story',prompt:'',profileId:'demo'},new Map());
  const result=await context.execute('search_icons',{query:'Person'});assert.ok(result.icons.length<=10);assert.ok(result.icons.every((i:any)=>i.id.includes('fill')));
  await assert.rejects(context.execute('get_icon_details',{ids:['github']}));
  await assert.rejects(context.execute('update_elements',{slideId:slide.id,elements:[{...icon,iconId:'people-fill'}]}),/Gesperrtes/);
});
test('AI suggestions return at most ten validated alternatives and reject invented IDs',async()=>{
  let invalid=false;
  const mock=createServer(async(req,res)=>{let body='';for await(const part of req)body+=part;const input=JSON.parse(body);const candidates=JSON.parse(input.messages[1].content).candidates;
    const ids=invalid?['invented-fill']:candidates.slice(0,10).map((i:any)=>i.id);
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{role:'assistant',tool_calls:[{id:'select',type:'function',function:{name:'select_icons',arguments:JSON.stringify({ids})}}]}}],usage:{total_tokens:50}}));});
  await new Promise<void>(r=>mock.listen(0,'127.0.0.1',r));const previous=process.env.LLM_PROFILES;
  process.env.LLM_PROFILES=JSON.stringify([{id:'icons',name:'Icons',adapter:'openai-compatible',model:'fixture',baseUrl:`http://127.0.0.1:${(mock.address() as any).port}/v1`}]);
  try{const args={query:'Zusammenarbeit',context:'Team',current:'person-fill',profileId:'icons'};const result=await suggestIcons(args);assert.ok(result.icons.length<=10);assert.ok(result.icons.every(i=>i?.id!=='person-fill'));invalid=true;await assert.rejects(suggestIcons(args),/gültigen/);}finally{if(previous===undefined)delete process.env.LLM_PROFILES;else process.env.LLM_PROFILES=previous;await new Promise<void>(r=>mock.close(()=>r()));}
});
