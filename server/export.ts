import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import type { Deck } from '../shared/model.js';
import { renderSvg, linesFor, elementSvg, type Fonts } from '../shared/render.js';
export async function exportZip(deck:Deck,fonts:Fonts,outline:boolean) {
  const zip=new JSZip();
  deck.slides.forEach((slide,i)=>zip.file(`folie-${String(i+1).padStart(2,'0')}.svg`,renderSvg(slide,fonts,outline)));
  zip.file('presentation.json',JSON.stringify(deck,null,2));
  zip.file('README.txt',outline?'Text ist als Vektorpfad exportiert. Die editierbaren Quelldaten stehen in presentation.json.':'Text-SVG benötigt die verwendeten Schriftarten auf dem Zielsystem. Schriftdateien werden nicht mitgeliefert. Für fontunabhängige Darstellung den Pfadexport verwenden.');
  return zip.generateAsync({type:'nodebuffer'});
}
export async function exportPptx(deck:Deck,fonts:Fonts,native:boolean) {
  const pptx=new PptxGenJS();pptx.layout='LAYOUT_WIDE';pptx.title=deck.title;pptx.author='Folio SVG Studio';pptx.subject='SVG-Präsentation';
  const unit=1/144, point=.5;
  for(const source of deck.slides) {
    const slide=pptx.addSlide();slide.background={color:source.background.slice(1)};slide.addNotes(source.notes);
    if(!native) {
      slide.addImage({data:'data:image/svg+xml;base64,'+Buffer.from(renderSvg(source,fonts,true)).toString('base64'),x:0,y:0,w:13.333333,h:7.5});continue;
    }
    for(const e of source.elements) {
      const pos={x:e.x*unit,y:e.y*unit,w:e.width*unit,h:e.height*unit};
      if(e.type==='text') {
        const font=fonts.get(e.fontId);if(!font)throw new Error('Schrift fehlt.');
        slide.addText(linesFor(e,fonts).map(l=>l.text).join('\n'),{...pos,fontFace:font.names.fontFamily?.en||'Carlito',bold:/bold/i.test(font.names.fontSubfamily?.en||''),italic:/italic|oblique/i.test(font.names.fontSubfamily?.en||''),fontSize:e.fontSize*point,color:e.fill.slice(1),margin:0,breakLine:false,valign:'top',align:e.align,lineSpacingMultiple:e.lineHeight,paraSpaceAfter:0});
      } else if(e.type==='path'||e.type==='icon') {
        const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">${elementSvg(e,fonts,true)}</svg>`;
        slide.addImage({data:'data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64'),x:0,y:0,w:13.333333,h:7.5});
      } else {
        slide.addShape(e.type==='rect'?pptx.ShapeType.rect:e.type==='ellipse'?pptx.ShapeType.ellipse:pptx.ShapeType.line,{...pos,fill:{color:e.fill.slice(1),transparency:e.type==='line'?100:0},line:{color:(e.stroke||e.fill).slice(1),width:e.strokeWidth*point,transparency:e.strokeWidth?0:100}});
      }
    }
  }
  return await pptx.write({outputType:'nodebuffer'}) as Buffer;
}
