import { z } from 'zod';
import { findIcons, iconInfo } from '../shared/icons.js';
import { deckSchema, slideSchema, elementSchema, newSlide, type Deck } from '../shared/model.js';
import { linesFor, renderSvg, validateSlide, type Fonts } from '../shared/render.js';
import type { ToolDefinition } from './providers.js';
import { designInstructions, rules } from './rules.js';
const schemas = {
  search_icons: z.object({query:z.string().max(300)}),
  get_icon_details: z.object({ids:z.array(z.string().max(100)).max(10)}),
  get_context: z.object({}),
  set_outline: z.object({ title:z.string().min(1).max(200), titles:z.array(z.string().min(1).max(200)).min(1).max(30) }),
  put_slide: z.object({ slide:slideSchema }),
  update_elements: z.object({ slideId:z.string(), elements:z.array(elementSchema).max(200) }),
  measure_text: z.object({ text:z.string().max(8000), fontId:z.string(), fontSize:z.number().min(16).max(180), width:z.number().min(1).max(1920), lineHeight:z.number().min(1).max(2).default(1.2) }),
  validate_slide: z.object({ slideId:z.string() }),
  render_slide: z.object({ slideId:z.string() }),
  finish: z.object({ summary:z.string().max(2000) }),
};
const descriptions: Record<keyof typeof schemas,string> = {
  search_icons:'Search the local Bootstrap fill catalog in German or English. Returns up to 10 matching icon IDs. Use type icon and iconId in slide elements.',
  get_icon_details:'Get metadata for up to 10 known Bootstrap fill icons. No raw SVG required.',
  get_context:'Read the working presentation with exact slide IDs, active rules and available fonts.',
  set_outline:'Story mode only: set presentation title and 1-30 slide titles before designing. Creates the slides and returns their IDs.',
  put_slide:'Replace one existing slide with its complete designed content. Preserve its ID and any locked elements.',
  update_elements:'Upsert these elements on one existing slide by ID. Unmentioned elements remain unchanged.',
  measure_text:'Measure text with the actual font. Returns explicit lines and required height.',
  validate_slide:'Check typography, fonts, bounds, text overflow and overlap warnings.',
  render_slide:'Render current SVG, return validation and compact SVG metadata. This is not a visual vision review.',
  finish:'Validate all requested slides and complete the draft only if no blocking layout errors remain.',
};
export const definitions: ToolDefinition[] = Object.entries(schemas).map(([name,schema]) => {
  const json = z.toJSONSchema(schema, { target:'draft-7', io:'input' });
  delete json.$schema;
  return { name, description:descriptions[name as keyof typeof schemas], parameters:json };
});
export type AgentRequest = { mode:'story'|'specified'|'revise'; prompt:string; count?:number; specs?:{title:string;content:string}[]; slideId?:string; profileId:string; model?:string };
export class ToolContext {
  completed = false;
  outlineSet = false;
  corrected = new Map<string,number>();
  touched = new Set<string>();
  constructor(public document: Deck, public request: AgentRequest, public fonts: Fonts, public activeRules = rules) {}
  instructions() { return `${designInstructions}\nVERBINDLICHE REGELN:\n${JSON.stringify(this.activeRules)}\nAUFTRAGSTYP: ${this.request.mode}\nExakte Folienanzahl: ${this.request.count || 'vom Modell zu bestimmen (1-30)'}\nSchrift-IDs: ${[...this.fonts.keys()].join(', ')}\nBevorzugte Schrift: ${this.document.fontId}`; }
  getSlide(id:string) { const slide = this.document.slides.find(s => s.id === id); if (!slide) throw new Error('Unbekannte Folien-ID. get_context verwenden.'); return slide; }
  assertEditable(id:string) { if (this.request.mode === 'revise' && id !== this.request.slideId) throw new Error('Nur die beauftragte Folie darf geändert werden.'); }
  replace(raw:unknown) {
    const slide = slideSchema.parse(raw); this.assertEditable(slide.id);
    const previous = this.getSlide(slide.id);
    for (const locked of previous.elements.filter(e => e.locked)) {
      if (JSON.stringify(locked) !== JSON.stringify(slide.elements.find(e => e.id === locked.id))) throw new Error('Gesperrtes Element darf nicht geändert oder entfernt werden.');
    }
    for (const e of slide.elements) {
      if (e.x + e.width > 1920 || e.y + e.height > 1080) throw new Error('Element außerhalb der Folie.');
      if (e.type === 'text' && !this.fonts.has(e.fontId)) throw new Error('Unbekannte Schriftart.');
    }
    const rounds = this.corrected.get(slide.id) || 0;
    if (rounds >= this.activeRules.agent.maxCorrectionsPerSlide + 1) throw new Error('Korrekturlimit für diese Folie erreicht.');
    this.corrected.set(slide.id,rounds + 1);
    this.document.slides[this.document.slides.findIndex(s => s.id === slide.id)] = slide;
    this.touched.add(slide.id);
    return { slideId:slide.id, issues:validateSlide(slide,this.fonts) };
  }
  async execute(name:string, raw:unknown): Promise<any> {
    if (!Object.hasOwn(schemas,name)) throw new Error('Tool nicht erlaubt.');
    const input:any = schemas[name as keyof typeof schemas].parse(raw);
    switch (name) {
      case 'search_icons': return {icons:findIcons(input.query,10).map(i=>iconInfo(i.id))};
      case 'get_icon_details': return {icons:input.ids.map((id:string)=>{const info=iconInfo(id);if(!info)throw Error('Unbekannte Icon-ID.');return info;})};
      case 'get_context': return { document:this.document, fonts:[...this.fonts.keys()], rules:this.activeRules };
      case 'set_outline': {
        if (this.request.mode !== 'story' || this.outlineSet || this.touched.size) throw new Error('Gliederung kann nur zu Beginn einer Story-Generierung gesetzt werden.');
        if (this.document.slides.some(s=>s.elements.some(e=>e.locked))) throw new Error('Gliederung darf gesperrte Elemente nicht entfernen.');
        if (this.request.count && input.titles.length !== this.request.count) throw new Error('Vorgegebene Folienanzahl einhalten.');
        this.document.title=input.title;
        this.document.slides=input.titles.map((title:string) => newSlide(title));
        this.outlineSet=true;
        return { slides:this.document.slides.map(s => ({ id:s.id,title:s.title })) };
      }
      case 'put_slide': return this.replace(input.slide);
      case 'update_elements': {
        const slide = structuredClone(this.getSlide(input.slideId));
        for (const element of input.elements) { const index=slide.elements.findIndex(e=>e.id===element.id); if(index<0)slide.elements.push(element);else slide.elements[index]=element; }
        return this.replace(slide);
      }
      case 'measure_text': {
        if (!this.fonts.has(input.fontId)) throw new Error('Unbekannte Schriftart.');
        const element=elementSchema.parse({ ...input,id:'measure',type:'text',x:0,y:0,height:1080 });
        const lines=linesFor(element,this.fonts);
        return { lines, height:lines.length * element.fontSize * element.lineHeight };
      }
      case 'validate_slide': return { issues:validateSlide(this.getSlide(input.slideId),this.fonts) };
      case 'render_slide': {
        const slide=this.getSlide(input.slideId),svg=renderSvg(slide,this.fonts,true);
        return { slideId:slide.id,svgBytes:Buffer.byteLength(svg),width:1920,height:1080,issues:validateSlide(slide,this.fonts),note:'Rendered to SVG. No visual-model inspection performed.' };
      }
      case 'finish': {
        deckSchema.parse(this.document);
        if (!this.document.slides.length || (this.request.count && this.document.slides.length !== this.request.count)) throw new Error('Folienanzahl nicht erfüllt.');
        if (this.request.mode !== 'revise' && this.document.slides.some(s=>!this.touched.has(s.id))) throw new Error('Jede Folie muss mit put_slide oder update_elements gestaltet werden.');
        if (this.request.mode === 'revise' && !this.touched.has(this.request.slideId!)) throw new Error('Die beauftragte Folie wurde noch nicht bearbeitet.');
        const issues=this.document.slides.flatMap(s=>validateSlide(s,this.fonts));
        const blocking=issues.filter(i=>i.severity==='error' && (this.request.mode!=='revise'||i.slideId===this.request.slideId));
        if (blocking.length) return { completed:false,issues:blocking };
        this.completed=true;
        return { completed:true,summary:input.summary,issues };
      }
    }
  }
}
