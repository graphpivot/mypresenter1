import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { renderSvg, type Fonts } from '../shared/render';
import type { Slide } from '../shared/model';
export type Profile = {id:string;name:string;adapter:string;model:string;configured:boolean};
export type Config = {profiles:Profile[];rules:any;designInstructions:string};
export function Brand(){return <span className="brand"><span className="brand-symbol">f</span>folio<span className="brand-dot">.</span></span>;}
export function Modal({title,children,onClose}:{title:string;children:ReactNode;onClose:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{ref.current?.showModal();},[]);
  return <dialog ref={ref} className="modal" onCancel={e=>{e.preventDefault();onClose();}} onClick={e=>{if(e.target===e.currentTarget){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose();}}}><div className="modal-heading"><h2>{title}</h2><button className="icon-button" aria-label="Schließen" onClick={onClose}><X size={20}/></button></div>{children}</dialog>;
}
export function SlidePreview({slide,fonts}:{slide:Slide;fonts:Fonts}) {
  try{return <div className="svg-preview" dangerouslySetInnerHTML={{__html:renderSvg(slide,fonts,true)}}/>;}catch{return <div className="preview-loading">Schrift wird geladen …</div>;}
}
export function ModelFields({config,profileId,setProfileId,model,setModel}:{config:Config;profileId:string;setProfileId:(s:string)=>void;model:string;setModel:(s:string)=>void}) {
  const selected=config.profiles.find(p=>p.id===profileId);
  return <><label>Modellanbieter<select value={profileId} onChange={e=>{setProfileId(e.target.value);setModel(config.profiles.find(p=>p.id===e.target.value)?.model||'');}}>{!config.profiles.length&&<option value="">Kein Profil konfiguriert</option>}{config.profiles.map(p=><option key={p.id} value={p.id}>{p.name}{!p.configured?' · Schlüssel fehlt':''}</option>)}</select></label>{selected?.adapter!=='demo'&&<label>Modell-ID<input value={model} onChange={e=>setModel(e.target.value)} placeholder="Modell mit Tool-Unterstützung" required maxLength={150}/></label>}{selected?.adapter==='demo'&&<div className="notice">Demo: Layoutbeispiele ohne KI oder API-Kosten. Für KI-Generierung ein konfiguriertes Modellprofil wählen.</div>}</>;
}
