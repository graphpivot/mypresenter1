import test from 'node:test';
import assert from 'node:assert/strict';
import { ProviderSession, type AdapterKind, type Profile } from '../server/providers.js';
const tools=[{name:'echo',description:'Echo',parameters:{type:'object',properties:{value:{type:'string'}},required:['value']}}];
const profile=(adapter:AdapterKind):Profile=>({id:'test',name:'Test',adapter,model:'model-with-tools',baseUrl:'https://model.example/v1',maxOutputTokens:2048});
for(const adapter of ['responses','openai-compatible','anthropic','gemini'] as const) {
  test(`${adapter}: tool calls round-trip and native context survives`,async()=>{
    const raw:any=adapter==='responses'?{output:[{type:'reasoning',id:'r1',encrypted_content:'opaque-context'},{type:'function_call',call_id:'c1',name:'echo',arguments:'{"value":"folio"}'}],usage:{total_tokens:20}}:adapter==='anthropic'?{content:[{type:'thinking',thinking:'opaque',signature:'signed'},{type:'tool_use',id:'c1',name:'echo',input:{value:'folio'}}],usage:{input_tokens:10,output_tokens:10}}:adapter==='gemini'?{candidates:[{content:{role:'model',parts:[{functionCall:{id:'c1',name:'echo',args:{value:'folio'}},thoughtSignature:'signed'}]}}],usageMetadata:{totalTokenCount:20}}:{choices:[{message:{role:'assistant',content:null,reasoning_content:'opaque-context',tool_calls:[{id:'c1',type:'function',function:{name:'echo',arguments:'{"value":"folio"}'}}]}}],usage:{total_tokens:20}};
    const requests:any[]=[];
    const session=new ProviderSession(profile(adapter),'Rules','Do it',(async(_url:any,init:any)=>{requests.push(JSON.parse(init.body));return new Response(JSON.stringify(raw),{status:200});}) as typeof fetch);
    const turn=await session.next(tools,AbortSignal.timeout(1000));
    assert.equal(turn.calls[0].name,'echo');assert.deepEqual(turn.calls[0].arguments,{value:'folio'});assert.equal(turn.usage,20);
    session.results(turn,[{ok:true}]);await session.next(tools,AbortSignal.timeout(1000));
    const second=JSON.stringify(requests[1]);assert.match(second,/ok/);
    if(adapter==='responses'){assert.match(second,/opaque-context/);assert.match(second,/function_call_output/);assert.equal(requests[0].store,false);}
    if(adapter==='anthropic'){assert.match(second,/signed/);assert.match(second,/tool_result/);}
    if(adapter==='gemini'){assert.match(second,/thoughtSignature/);assert.match(second,/functionResponse/);assert.equal(requests[1].contents.at(-1).parts[0].functionResponse.id,'c1');}
    if(adapter==='openai-compatible'){assert.match(second,/reasoning_content/);assert.equal(requests[1].messages.at(-1).tool_call_id,'c1');}
  });
}
test('Provider rejects HTTP failure without leaking response secrets',async()=>{
  const s=new ProviderSession(profile('responses'),'Rules','Do it',(async()=>new Response('secret-key-in-provider-error',{status:401})) as typeof fetch);
  await assert.rejects(s.next(tools,AbortSignal.timeout(1000)),e=>e instanceof Error&&e.message.includes('HTTP 401')&&!e.message.includes('secret-key'));
});
