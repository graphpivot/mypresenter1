import { deckSchema, newSlide, elementSchema, uid, type Slide } from './model.js';
const text = (x: number, y: number, width: number, height: number, value: string, size = 36, color = '#222222', bold = false) => elementSchema.parse({ id: uid(), type: 'text', x, y, width, height, text: value, fontSize: size, fill: color, fontId: bold ? 'carlito-bold' : 'carlito' });
export function exampleDeck() {
  const s = newSlide('Aus einer guten Idee wird eine klare Geschichte.');
  s.elements.push(text(80, 340, 1040, 190, 'Strategie braucht Klarheit.\nGestaltung gibt ihr eine Form.', 58));
  s.elements.push(text(80, 670, 920, 100, 'Ihr Arbeitsraum für präzise Argumente,\nstarke Aussagen und editierbare SVG-Folien.', 32, '#737373'));
  s.elements.push(elementSchema.parse({ id: uid(), type: 'rect', x: 1250, y: 330, width: 590, height: 500, fill: '#FFF0F0' }));
  s.elements.push(text(1310, 395, 480, 180, '01', 140, '#FF0000', true));
  s.elements.push(text(1310, 600, 440, 140, 'Eine Aussage.\nEine überzeugende Folie.', 42, '#222222', true));
  const s2 = newSlide('Drei Schritte von der Story zur Präsentation.');
  ['Inhalt schärfen', 'Folien gestalten', 'Gezielt verfeinern'].forEach((label, i) => {
    const x = 80 + i * 600;
    s2.elements.push(text(x, 355, 500, 100, `0${i + 1}`, 84, '#FF0000', true));
    s2.elements.push(text(x, 495, 510, 80, label, 44, '#222222', true));
    s2.elements.push(text(x, 610, 500, 180, ['Story eingeben oder Anzahl und Inhalte der Folien selbst festlegen.', 'Die KI plant Layout und Positionen innerhalb Ihrer Designregeln.', 'Texte, Elemente und einzelne Folien bearbeiten. Anschließend als SVG exportieren.'][i], 34, '#737373'));
  });
  const s3 = newSlide('Ihre Gestaltung bleibt in Ihrer Hand.');
  s3.elements.push(text(80, 360, 780, 220, 'Klare Regeln.\nFreie Gestaltung.', 78, '#FF0000', true));
  s3.elements.push(text(1050, 370, 770, 370, '16:9 als verlässliche Grundlage\nEigene Schriftarten und Farben\nVersionen für jeden Entwurf\nSVG mit Text oder Vektorpfaden', 44));
  return deckSchema.parse({ title: 'Klarheit schafft Wirkung', story: 'Beispielpräsentation — Inhalte dienen nur zur Demonstration.', slides: [s, s2, s3] });
}
export function demoFromInput(prompt: string, count: number, specs: {title: string; content: string}[]): Slide[] {
  return Array.from({ length: count }, (_, i) => {
    const spec = specs[i];
    const slide = newSlide(spec?.title || (i === 0 ? 'Ihr Präsentationsentwurf' : `Perspektive ${i + 1}`));
    slide.elements.push(text(80, 345, 1500, 510, (spec?.content || prompt || 'Inhalte ergänzen').slice(0, 600), 38));
    slide.elements.push(text(80, 1000, 1600, 40, 'DEMO · Layoutbeispiel ohne LLM-Aufruf', 20, '#737373'));
    return slide;
  });
}
