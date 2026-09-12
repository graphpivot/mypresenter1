import { useEffect, useRef } from 'react';
type BrowserTool = {name:string;description:string;inputSchema:Record<string,unknown>;annotations:{readOnlyHint:boolean;untrustedContentHint?:boolean};execute:(input:any)=>Promise<string>};
type ModelContext = {registerTool:(tool:BrowserTool,options:{signal:AbortSignal})=>Promise<unknown>};
/** Optional progressive enhancement; the application never depends on experimental WebMCP. */
export function useBrowserTools(enabled:boolean,tools:BrowserTool[]) {
  const latest=useRef(tools);latest.current=tools;
  const names=tools.map(t=>t.name).join(',');
  useEffect(()=>{
    const context=(document as Document & {modelContext?:ModelContext}).modelContext;
    if(!enabled||!context?.registerTool)return;
    const controller=new AbortController();
    for(const tool of latest.current) {
      Promise.resolve(context.registerTool({...tool,execute:async input=>{
        if(controller.signal.aborted)throw new Error('Werkzeug nicht mehr verfügbar.');
        const current=latest.current.find(t=>t.name===tool.name);if(!current)throw new Error('Werkzeug nicht mehr verfügbar.');
        return current.execute(input);
      }},{signal:controller.signal})).catch(()=>{/* Experimental API may be unavailable or disabled. */});
    }
    return()=>controller.abort();
  },[enabled,names]);
}
