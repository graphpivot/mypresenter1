import { iconData } from './icons-data.js';
const groups:[string,string,string][]=[
  ['Personen','person people heart hand emoji','Person Menschen Team Zusammenarbeit Kunde Kunden Beratung Beziehung'],
  ['Kommunikation','chat envelope telephone mic megaphone camera','Kommunikation Gespräch Nachricht Kontakt Telefon Beratung'],
  ['Finanzen','bank cash coin credit wallet pig currency safe','Finanzen Bank Geld Sparkasse Zahlung Sparen'],
  ['Technik','laptop pc phone tablet cpu database cloud router terminal usb device','Technik digital Daten Computer IT Analytics'],
  ['Organisation','calendar clock briefcase building house folder file clipboard journal bookmark','Organisation Termin Zeit Dokument Unterlagen Arbeit Büro'],
  ['Analyse','bar-chart pie-chart graph diagram funnel calculator','Analyse Statistik Daten Vergleich Wachstum Ergebnis'],
  ['Sicherheit','shield lock key fingerprint patch-check','Sicherheit Vertrauen Schutz Freigabe'],
  ['Navigation','arrow caret chevron geo compass map sign','Navigation Richtung Standort Weg Ziel'],
  ['Status','check x-circle exclamation question info lightbulb star flag trophy','Status Erfolg Warnung Hilfe Idee Qualität'],
  ['Natur','tree flower sun moon leaf droplet lightning globe','Natur Umwelt Nachhaltigkeit Energie weltweit'],
];
export const icons=iconData.map(icon=>{
  const matches=groups.filter(([,terms])=>terms.split(' ').some(t=>icon.id.includes(t)));
  return {...icon,category:matches[0]?.[0]||'Weitere',keywords:icon.id.replaceAll('-',' ')+' '+matches.map(g=>g[2]).join(' ')};
});
export const iconMap=new Map(icons.map(i=>[i.id,i]));
export const iconCategories=[...new Set(icons.map(i=>i.category))].sort();
export function findIcons(query='',limit=10,category='') {
  const terms=query.toLocaleLowerCase('de').split(/[\s,;.!?\n-]+/).filter(t=>t.length>1&&t!=='fill');
  return icons.filter(i=>!category||i.category===category).map(i=>({i,score:terms.reduce((n,t)=>n+(i.id===query?100:0)+(i.id.includes(t)?5:i.keywords.toLowerCase().includes(t)?1:0),0)}))
    .filter(x=>!terms.length||x.score>0).sort((a,b)=>b.score-a.score||a.i.id.localeCompare(b.i.id)).slice(0,limit).map(x=>x.i);
}
export const iconInfo=(id:string)=>{const i=iconMap.get(id);return i?{id:i.id,category:i.category,keywords:i.keywords}:undefined;};
export function iconMarkup(id:string){const icon=iconMap.get(id);if(!icon)throw new Error('Unbekanntes Bootstrap-Fill-Icon.');return icon.paths.map(p=>`<path d="${p.d}"${p.rule?` fill-rule="${p.rule}"`:''}/>`).join('');}
