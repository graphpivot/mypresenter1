import { z } from 'zod';
import { iconMap } from './icons.js';

export const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const number = z.number().finite();
export const elementSchema = z.object({
  id: z.string().min(1).max(100),
  type: z.enum(['text', 'rect', 'ellipse', 'line', 'path', 'icon']),
  iconId: z.string().max(100).optional(),
  x: number.min(0).max(1920), y: number.min(0).max(1080),
  width: number.min(0).max(1920), height: number.min(0).max(1080),
  fill: colorSchema.default('#222222'),
  stroke: colorSchema.optional(), strokeWidth: number.min(0).max(20).default(0),
  text: z.string().max(8000).default(''),
  fontId: z.string().max(100).default('carlito'),
  fontSize: number.min(16).max(180).default(36),
  align: z.enum(['left', 'center', 'right']).default('left'),
  lineHeight: number.min(1).max(2).default(1.2),
  locked: z.boolean().default(false),
  d: z.string().max(20000).regex(/^[MmLlHhVvCcSsQqTtAaZz0-9eE+.,\s-]*$/).default(''),
}).superRefine((element,ctx)=>{
  if(element.type==='icon'&&(!element.iconId||!iconMap.has(element.iconId)))ctx.addIssue({code:'custom',message:'Unbekanntes Bootstrap-Fill-Icon.'});
});
export const slideSchema = z.object({
  id: z.string().min(1).max(100), title: z.string().max(200),
  background: colorSchema.default('#FFFFFF'),
  notes: z.string().max(10000).default(''),
  elements: z.array(elementSchema).max(200),
}).superRefine((slide, ctx) => {
  if (new Set(slide.elements.map(e => e.id)).size !== slide.elements.length)
    ctx.addIssue({ code: 'custom', message: 'Element-IDs müssen eindeutig sein.' });
});
export const deckSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  title: z.string().min(1).max(200),
  story: z.string().max(50000).default(''),
  fontId: z.string().max(100).default('carlito'),
  slides: z.array(slideSchema).max(30),
}).superRefine((deck, ctx) => {
  if (new Set(deck.slides.map(s => s.id)).size !== deck.slides.length)
    ctx.addIssue({ code: 'custom', message: 'Folien-IDs müssen eindeutig sein.' });
});
export type Element = z.infer<typeof elementSchema>;
export type Slide = z.infer<typeof slideSchema>;
export type Deck = z.infer<typeof deckSchema>;
export type DeckRecord = { id: string; revision: number; updated_at: string; document: Deck };
export type FontInfo = { id: string; name: string; url: string; builtin?: boolean };
export const uid = () => crypto.randomUUID();
export function newSlide(title = 'Neue Folie'): Slide {
  return slideSchema.parse({ id: uid(), title, elements: [
    { id: uid(), type: 'rect', x: 80, y: 80, width: 70, height: 8, fill: '#FF0000' },
    { id: uid(), type: 'text', x: 80, y: 125, width: 1740, height: 155, text: title, fontId: 'carlito-bold', fontSize: 62 },
    { id: uid(), type: 'line', x: 80, y: 980, width: 1760, height: 0, stroke: '#DDDDDD', strokeWidth: 2 },
  ] });
}
