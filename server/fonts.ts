import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import opentype from 'opentype.js';
import { query } from './db.js';
import { dataDir } from './config.js';
import type { Fonts } from '../shared/render.js';
import type { FontInfo } from '../shared/model.js';
const builtin = [
  { id: 'carlito', name: 'Carlito Regular', filename: 'Carlito-Regular.ttf', builtin: true },
  { id: 'carlito-bold', name: 'Carlito Bold', filename: 'Carlito-Bold.ttf', builtin: true },
];
const cache = new Map<string, opentype.Font>();
export async function listFonts(userId: string): Promise<FontInfo[]> {
  const { rows } = await query('SELECT id,name FROM fonts WHERE user_id=$1 ORDER BY created_at', [userId]);
  return [...builtin.map(f => ({ id: f.id, name: f.name, builtin: true })), ...rows].map(f => ({ ...f, url: `/api/fonts/${f.id}/file` }));
}
export async function fontFile(userId: string, id: string) {
  const standard = builtin.find(f => f.id === id);
  if (standard) return resolve('public/fonts', standard.filename);
  const { rows } = await query('SELECT filename FROM fonts WHERE id=$1 AND user_id=$2', [id, userId]);
  if (!rows[0]) throw Object.assign(new Error('Schrift nicht gefunden.'), { statusCode: 404 });
  return join(dataDir, 'fonts', rows[0].filename);
}
export async function loadFonts(userId: string): Promise<Fonts> {
  const fonts: Fonts = new Map();
  for (const info of await listFonts(userId)) {
    if (!cache.has(info.id)) {
      const buffer = await readFile(await fontFile(userId, info.id));
      cache.set(info.id, opentype.parse(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer));
    }
    fonts.set(info.id, cache.get(info.id)!);
  }
  return fonts;
}
export async function addFont(userId: string, bytes: Buffer) {
  let parsed: opentype.Font;
  try { parsed = opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer); }
  catch { throw Object.assign(new Error('Ungültige oder nicht unterstützte TTF-/OTF-Schrift.'), { statusCode: 400 }); }
  const id = crypto.randomUUID();
  const name = (parsed.names.fullName?.en || parsed.names.fontFamily?.en || 'Eigene Schrift').slice(0, 100);
  await mkdir(join(dataDir, 'fonts'), { recursive: true });
  await writeFile(join(dataDir, 'fonts', `${id}.font`), bytes);
  await query('INSERT INTO fonts(id,user_id,name,filename) VALUES($1,$2,$3,$4)', [id, userId, name, `${id}.font`]);
  cache.set(id, parsed);
  return { id, name };
}
