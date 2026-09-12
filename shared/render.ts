import type { Font } from 'opentype.js';
import type { Slide, Element } from './model.js';
import { iconMarkup } from './icons.js';
import { iconLicense } from './icons-data.js';
export type Fonts = Map<string, Font>;
export type Issue = { slideId: string; elementId?: string; message: string; severity: 'error' | 'warning' };
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
const n = (v: number) => Math.round(v * 1000) / 1000;
export function linesFor(e: Element, fonts: Fonts) {
  const font = fonts.get(e.fontId);
  const widthOf = (s: string) => font ? font.getAdvanceWidth(s, e.fontSize, { kerning: true }) : s.length * e.fontSize * .53;
  const lines: string[] = [];
  for (const paragraph of e.text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && widthOf(next) > e.width) { lines.push(line); line = word; }
      else line = next;
    }
    lines.push(line);
  }
  return lines.map(text => ({ text, width: widthOf(text) }));
}
export function validateSlide(slide: Slide, fonts: Fonts): Issue[] {
  const issues: Issue[] = [];
  for (const e of slide.elements) {
    const issue = (message: string, severity: Issue['severity'] = 'error') => issues.push({ slideId: slide.id, elementId: e.id, message, severity });
    if (e.x + e.width > 1920.01 || e.y + e.height > 1080.01) issue('Element liegt außerhalb der Folie.');
    if (e.type === 'text') {
      const font = fonts.get(e.fontId);
      if (!font) { issue('Schriftart ist nicht verfügbar.'); continue; }
      const lines = linesFor(e, fonts);
      if (lines.length * e.fontSize * e.lineHeight > e.height + 1) issue('Text ist höher als das Textfeld.');
      if (lines.some(l => l.width > e.width + 1)) issue('Ein Wort ist breiter als das Textfeld.');
      if (e.text.trim() && Array.from(e.text).some(c => !/\s/.test(c) && font.charToGlyphIndex(c) === 0)) issue('Schrift enthält nicht alle verwendeten Zeichen.');
      if (e.fontSize < 26 && e.y < 940) issue('Kleine Schrift im Inhaltsbereich.', 'warning');
    }
    if (e.type === 'path') issue('Freier Pfad: sichtbare Grenzen und PowerPoint-Konvertierung manuell prüfen.', 'warning');
  }
  const texts = slide.elements.filter(e => e.type === 'text' && e.text.trim());
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
    const a = texts[i], b = texts[j];
    if (a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y)
      issues.push({ slideId: slide.id, elementId: a.id, message: 'Textfelder überlappen. Gestaltung prüfen.', severity: 'warning' });
  }
  if (!texts.length) issues.push({ slideId: slide.id, message: 'Folie enthält keinen Text.', severity: 'error' });
  return issues;
}
export function elementSvg(e: Element, fonts: Fonts, outline: boolean): string {
  if(e.type==='icon')return `<svg x="${e.x}" y="${e.y}" width="${e.width}" height="${e.height}" viewBox="0 0 16 16" preserveAspectRatio="xMidYMid meet" fill="${e.fill}"><!-- Bootstrap Icons 1.13.1\n${iconLicense.replaceAll('--','- -')} -->${iconMarkup(e.iconId!)}</svg>`;
  const stroke = `stroke="${e.stroke || 'none'}" stroke-width="${e.strokeWidth}"`;
  if (e.type === 'rect') return `<rect x="${e.x}" y="${e.y}" width="${e.width}" height="${e.height}" fill="${e.fill}" ${stroke}/>`;
  if (e.type === 'ellipse') return `<ellipse cx="${e.x + e.width / 2}" cy="${e.y + e.height / 2}" rx="${e.width / 2}" ry="${e.height / 2}" fill="${e.fill}" ${stroke}/>`;
  if (e.type === 'line') return `<line x1="${e.x}" y1="${e.y}" x2="${e.x + e.width}" y2="${e.y + e.height}" ${stroke}/>`;
  if (e.type === 'path') return `<path transform="translate(${e.x} ${e.y})" d="${esc(e.d)}" fill="${e.fill}" ${stroke}/>`;
  const font = fonts.get(e.fontId);
  if (!font) throw new Error(`Schrift fehlt: ${e.fontId}`);
  return linesFor(e, fonts).map((line, i) => {
    const x = e.x + (e.align === 'center' ? (e.width - line.width) / 2 : e.align === 'right' ? e.width - line.width : 0);
    const y = e.y + font.ascender / font.unitsPerEm * e.fontSize + i * e.fontSize * e.lineHeight;
    if (outline) return font.getPath(line.text, x, y, e.fontSize, { kerning: true }).toSVG(3).replace(' d=', ` fill="${e.fill}" d=`);
    const family = font.names.fontFamily?.en || 'Carlito';
    const bold = /bold/i.test(font.names.fontSubfamily?.en || '');
    const italic = /italic|oblique/i.test(font.names.fontSubfamily?.en || '');
    return `<text x="${n(x)}" y="${n(y)}" font-family="${esc(family)}" font-weight="${bold ? 700 : 400}" font-style="${italic ? 'italic' : 'normal'}" font-size="${e.fontSize}" fill="${e.fill}" xml:space="preserve">${esc(line.text)}</text>`;
  }).join('');
}
export function renderSvg(slide: Slide, fonts: Fonts, outline = true) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080" role="img" aria-label="${esc(slide.title)}"><title>${esc(slide.title)}</title><rect width="1920" height="1080" fill="${slide.background}"/>${slide.elements.map(e => `<g id="${esc(e.id)}">${elementSvg(e, fonts, outline)}</g>`).join('')}</svg>`;
}
