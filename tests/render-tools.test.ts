import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import opentype from 'opentype.js';
import JSZip from 'jszip';
import { exampleDeck } from '../shared/demo.js';
import { deckSchema } from '../shared/model.js';
import { renderSvg,validateSlide } from '../shared/render.js';
import { ToolContext } from '../server/tools.js';
import { exportPptx,exportZip } from '../server/export.js';
const fonts=new Map<string,opentype.Font>();
for(const [id,name] of [['carlito','Carlito-Regular.ttf'],['carlito-bold','Carlito-Bold.ttf']]){const bytes=await readFile(`public/fonts/${name}`);fonts.set(id,opentype.parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer));}
test('SVG has 16:9 viewBox; text export escapes XML; outlines contain no text elements',()=>{
  const slide=exampleDeck().slides[0];slide.elements.find(e=>e.type==='text')!.text='<script>alert("x")</script> & Inhalt';
  const text=renderSvg(slide,fonts,false),outlined=renderSvg(slide,fonts,true);
  assert.match(text,/viewBox="0 0 1920 1080"/);assert.match(text,/&lt;script&gt;/);assert.doesNotMatch(text,/<script>/);assert.doesNotMatch(outlined,/<text[ >]/);assert.match(outlined,/<path/);
});
test('Reference deck passes layout checks and overflow is detected',()=>{
  const deck=exampleDeck();assert.deepEqual(deck.slides.flatMap(s=>validateSlide(s,fonts)).filter(x=>x.severity==='error'),[]);
  const s=deck.slides[0],text=s.elements.find(e=>e.type==='text')!;text.height=1;
  assert.ok(validateSlide(s,fonts).some(x=>x.message.includes('höher')));
});
test('Schema rejects duplicate IDs and invalid numbers',()=>{
  const deck=exampleDeck();deck.slides.push(deck.slides[0]);assert.equal(deckSchema.safeParse(deck).success,false);
  const bad=exampleDeck();bad.slides[0].elements[0].x=NaN;assert.equal(deckSchema.safeParse(bad).success,false);
});
test('Tools enforce target scope, locks and font availability',async()=>{
  const deck=exampleDeck();const target=deck.slides[0];target.elements[0].locked=true;
  const c=new ToolContext(deck,{mode:'revise',slideId:target.id,prompt:'Revise',profileId:'demo'},fonts);
  await assert.rejects(c.execute('put_slide',{slide:deck.slides[1]}),/beauftragte/);
  const changed=structuredClone(target);changed.elements[0].fill='#000000';await assert.rejects(c.execute('put_slide',{slide:changed}),/Gesperrt/);
  await assert.rejects(c.execute('measure_text',{text:'x',fontId:'missing',fontSize:36,width:100}),/Schrift/);
  await assert.rejects(c.execute('execute_shell',{command:'anything'}),/nicht erlaubt/);
  await assert.rejects(c.execute('set_outline',{title:'x',titles:['a']}),/Gliederung/);
});
test('Tool completion requires actual changes and resolves text layout issues',async()=>{
  const deck=exampleDeck(),target=deck.slides[0];
  const c=new ToolContext(deck,{mode:'revise',slideId:target.id,prompt:'Revise',profileId:'demo'},fonts);
  await assert.rejects(c.execute('finish',{summary:'done'}),/noch nicht/);
  const copy=structuredClone(target);copy.notes='Updated';await c.execute('put_slide',{slide:copy});
  assert.equal((await c.execute('finish',{summary:'done'})).completed,true);
});
test('ZIP and both PPTX modes contain all slides and editable native text',async()=>{
  const deck=exampleDeck();
  const zip=await JSZip.loadAsync(await exportZip(deck,fonts,true));assert.ok(zip.file('folie-03.svg'));assert.ok(zip.file('presentation.json'));
  for(const native of [false,true]){
    const pptx=await JSZip.loadAsync(await exportPptx(deck,fonts,native));
    assert.ok(pptx.file('ppt/slides/slide3.xml'));
    const xml=await pptx.file('ppt/slides/slide1.xml')!.async('string');
    assert.match(xml,native?/<a:t>/:/<p:pic>/);
  }
});
