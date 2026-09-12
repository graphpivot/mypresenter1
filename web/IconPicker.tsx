import { useState } from 'react';
import { icons, iconCategories, findIcons, iconMarkup, iconMap } from '../shared/icons';
import { Modal, ModelFields, type Config } from './ui';
import { post } from './api';
export function IconPicker({current='',deckId,slideId,elementId,config,onSelect,onClose}:{current?:string;deckId:string;slideId:string;elementId?:string;config:Config;onSelect:(id:string)=>void;onClose:()=>void}){
  const [query,setQuery]=useState(''),[category,setCategory]=useState(''),[all,setAll]=useState(false),[page,setPage]=useState(0),[suggestions,setSuggestions]=useState<string[]|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[usage,setUsage]=useState(0),[profileId,setProfileId]=useState(config.profiles.find(p=>p.adapter!=='demo')?.id||''),[model,setModel]=useState(config.profiles.find(p=>p.adapter!=='demo')?.model||'');
  const found=findIcons(query||(!all&&current?iconMap.get(current)?.category:'')||'',all?icons.length:11,category).filter(i=>i.id!==current);
  const list=suggestions?suggestions.map(id=>iconMap.get(id)!):all?found.slice(page*60,(page+1)*60):found.slice(0,10);
  function reset(){setSuggestions(null);setPage(0);setError('');}
  return <Modal title={current?'Icon austauschen':'Icon hinzufügen'} onClose={onClose}><div className="icon-picker">
    <p>Bootstrap Fill · {icons.length} lokale Icons. Ein Klick übernimmt die Auswahl.</p>
    <label>Suche oder Wunsch<input maxLength={300} placeholder="Zum Beispiel: Zusammenarbeit, Geld, Sicherheit …" value={query} onChange={e=>{setQuery(e.target.value);reset();}}/></label>
    <div className="button-group"><button className={!all?'primary':'secondary'} onClick={()=>{setAll(false);reset();}}>Bis zu 10 Alternativen</button><button className={all?'primary':'secondary'} onClick={()=>{setAll(true);reset();}}>Alle Icons</button></div>
    {all&&<label>Kategorie<select value={category} onChange={e=>{setCategory(e.target.value);reset();}}><option value="">Alle Kategorien</option>{iconCategories.map(c=><option key={c}>{c}</option>)}</select></label>}
    <details><summary>KI-Alternativen vorschlagen</summary><ModelFields config={config} profileId={profileId} setProfileId={setProfileId} model={model} setModel={setModel}/><button className="secondary" disabled={busy||!profileId} onClick={async()=>{setBusy(true);setError('');try{const result=await post('/icons/suggest',{deckId,slideId,elementId,query,profileId,model});setSuggestions(result.icons.map((i:any)=>i.id));setUsage(result.usage);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}}>{busy?'KI sucht …':'Bis zu 10 KI-Alternativen'}</button><small className="muted block">Ein begrenzter Modellaufruf; verursacht API-Kosten. Die Folie wird erst durch Ihre Auswahl geändert.</small></details>
    {error&&<div role="alert" className="error">{error}</div>}{suggestions&&<p role="status">KI-Vorschläge · {usage.toLocaleString('de-DE')} Tokens</p>}
    <div className="icon-catalog">{list.map(i=><button key={i.id} className="icon-choice" title={i.id} onClick={()=>onSelect(i.id)}><svg viewBox="0 0 16 16" aria-hidden="true" fill="currentColor" dangerouslySetInnerHTML={{__html:iconMarkup(i.id)}}/><span>{i.id}</span></button>)}</div>
    {!list.length&&<p role="status">Keine passenden Icons. Anderen Suchbegriff oder „Alle Icons“ verwenden.</p>}
    {all&&!suggestions&&<div className="button-group"><button className="secondary" disabled={page===0} onClick={()=>setPage(page-1)}>Zurück</button><span>{page+1} / {Math.max(1,Math.ceil(found.length/60))}</span><button className="secondary" disabled={(page+1)*60>=found.length} onClick={()=>setPage(page+1)}>Weiter</button></div>}
  </div></Modal>;
}
