import { z } from 'zod';
import { demoAllowed } from './config.js';
export type AdapterKind = 'responses' | 'openai-compatible' | 'anthropic' | 'gemini' | 'demo';
export type Profile = { id: string; name: string; adapter: AdapterKind; model: string; baseUrl: string; apiKeyEnv?: string; maxOutputTokens: number; temperature?: number; headers?: Record<string, string>; modelParameter?: 'max_tokens' | 'max_completion_tokens'; };
export type ToolDefinition = { name: string; description: string; parameters: Record<string, any> };
export type ToolCall = { id: string; name: string; arguments: unknown };
export type Turn = { calls: ToolCall[]; text: string; usage: number; raw: any };
const profileSchema = z.object({
  id: z.string().regex(/^[a-z0-9_-]+$/), name: z.string().min(1),
  adapter: z.enum(['responses','openai-compatible','anthropic','gemini','demo']),
  model: z.string().default(''), baseUrl: z.string().default(''), apiKeyEnv: z.string().optional(),
  maxOutputTokens: z.number().int().min(256).max(64000).default(12000),
  temperature: z.number().min(0).max(2).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  modelParameter: z.enum(['max_tokens','max_completion_tokens']).optional(),
});
const defaults = { responses: 'https://api.openai.com/v1', 'openai-compatible': 'https://api.openai.com/v1', anthropic: 'https://api.anthropic.com/v1', gemini: 'https://generativelanguage.googleapis.com/v1beta', demo: '' };
export function profiles(): Profile[] {
  const configured = process.env.LLM_PROFILES ? z.array(profileSchema).parse(JSON.parse(process.env.LLM_PROFILES)) : [];
  if (!configured.length && process.env.LLM_PROVIDER) configured.push(profileSchema.parse({ id:'default', name: process.env.LLM_PROVIDER, adapter:process.env.LLM_PROVIDER, model: process.env.LLM_MODEL, baseUrl:process.env.LLM_BASE_URL, apiKeyEnv:'LLM_API_KEY' }));
  if (demoAllowed && !configured.some(p => p.id === 'demo')) configured.push(profileSchema.parse({ id:'demo', name:'Demo · ohne KI', adapter:'demo' }));
  if (new Set(configured.map(p => p.id)).size !== configured.length) throw new Error('LLM-Profil-IDs müssen eindeutig sein.');
  return configured.map(p => {
    if (p.adapter === 'demo' && !demoAllowed) throw new Error('Demoprofil ist deaktiviert.');
    p.baseUrl ||= defaults[p.adapter];
    if (p.adapter !== 'demo') {
      const url = new URL(p.baseUrl);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('LLM-Endpoint muss eine HTTP(S)-Basisadresse ohne Zugangsdaten oder Query sein.');
    }
    return p;
  });
}
export function publicProfiles() {
  return profiles().map(({ id, name, adapter, model, apiKeyEnv }) => ({ id, name, adapter, model, configured: adapter === 'demo' || !apiKeyEnv || !!process.env[apiKeyEnv] }));
}
export function resolveProfile(id: string, model?: string): Profile {
  const profile = profiles().find(p => p.id === id);
  if (!profile) throw new Error('LLM-Profil nicht gefunden.');
  if (profile.apiKeyEnv && !process.env[profile.apiKeyEnv]) throw new Error(`API-Schlüssel für Profil „${profile.name}“ fehlt.`);
  const resolved = { ...profile, model: model?.trim() || profile.model };
  if (profile.adapter !== 'demo' && !resolved.model) throw new Error('Modell-ID fehlt.');
  return resolved;
}
const parseArgs = (value: unknown) => { if (typeof value !== 'string') return value; try { return JSON.parse(value); } catch { return value; } };
export function normalizeTurn(kind: AdapterKind, raw: any): Turn {
  if (kind === 'responses') {
    return { raw, calls: (raw.output || []).filter((x: any) => x.type === 'function_call').map((x: any) => ({ id:x.call_id, name:x.name, arguments:parseArgs(x.arguments) })), text:(raw.output || []).flatMap((x: any) => x.content || []).filter((x: any) => x.type === 'output_text').map((x: any) => x.text).join('\n'), usage:raw.usage?.total_tokens || 0 };
  }
  if (kind === 'anthropic') return { raw, calls:(raw.content || []).filter((x: any) => x.type === 'tool_use').map((x: any) => ({ id:x.id, name:x.name, arguments:x.input })), text:(raw.content || []).filter((x: any) => x.type === 'text').map((x: any) => x.text).join('\n'), usage:(raw.usage?.input_tokens || 0) + (raw.usage?.output_tokens || 0) };
  if (kind === 'gemini') {
    const content = raw.candidates?.[0]?.content;
    return { raw, calls:(content?.parts || []).filter((x: any) => x.functionCall).map((x: any, i: number) => ({ id:x.functionCall.id || `call_${i}`, name:x.functionCall.name, arguments:x.functionCall.args || {} })), text:(content?.parts || []).filter((x: any) => x.text && !x.thought).map((x: any) => x.text).join('\n'), usage:raw.usageMetadata?.totalTokenCount || 0 };
  }
  const message = raw.choices?.[0]?.message;
  return { raw, calls:(message?.tool_calls || []).map((x: any) => ({ id:x.id, name:x.function.name, arguments:parseArgs(x.function.arguments) })), text:message?.content || '', usage:raw.usage?.total_tokens || 0 };
}
export class ProviderSession {
  history: any[];
  constructor(public profile: Profile, public instructions: string, prompt: string, public fetcher: typeof fetch = fetch) {
    this.history = profile.adapter === 'gemini' ? [{ role:'user', parts:[{ text:prompt }] }] : [{ role:'user', content:prompt }];
  }
  request(tools: ToolDefinition[]) {
    const p = this.profile;
    const common: any = { model:p.model };
    if (p.temperature !== undefined) common.temperature = p.temperature;
    if (p.adapter === 'responses') return { path:'/responses', body:{ ...common, store:false, include:['reasoning.encrypted_content'], instructions:this.instructions, input:this.history, tools:tools.map(t => ({ type:'function', ...t, strict:false })), max_output_tokens:p.maxOutputTokens } };
    if (p.adapter === 'anthropic') return { path:'/messages', body:{ ...common, system:this.instructions, messages:this.history, max_tokens:p.maxOutputTokens, tools:tools.map(t => ({ name:t.name, description:t.description, input_schema:t.parameters })) } };
    if (p.adapter === 'gemini') return { path:`/models/${encodeURIComponent(p.model)}:generateContent`, body:{ systemInstruction:{ parts:[{ text:this.instructions }] }, contents:this.history, tools:[{ functionDeclarations:tools.map(t => ({ name:t.name, description:t.description, parametersJsonSchema:t.parameters })) }], generationConfig:{ maxOutputTokens:p.maxOutputTokens, ...(p.temperature === undefined ? {} : { temperature:p.temperature }) } } };
    return { path:'/chat/completions', body:{ ...common, messages:[{ role:'system', content:this.instructions }, ...this.history], tools:tools.map(t => ({ type:'function', function:t })), tool_choice:'auto', [p.modelParameter || 'max_tokens']:p.maxOutputTokens } };
  }
  estimateNextTokens(tools: ToolDefinition[]) {
    // Conservative, provider-independent estimate: reserve one token per UTF-8
    // byte of the complete request, protocol headroom and the full output limit.
    // This is deliberately not an exact tokenizer or a billing guarantee.
    const input=Buffer.byteLength(JSON.stringify(this.request(tools).body),'utf8')+2048;
    return input+this.profile.maxOutputTokens;
  }
  async next(tools: ToolDefinition[], signal: AbortSignal): Promise<Turn> {
    const { path, body } = this.request(tools);
    const p = this.profile;
    const key = p.apiKeyEnv ? process.env[p.apiKeyEnv] : undefined;
    const headers: Record<string,string> = { 'Content-Type':'application/json', ...p.headers };
    if (p.adapter === 'anthropic') { headers['anthropic-version']='2023-06-01'; if (key) headers['x-api-key']=key; }
    else if (p.adapter === 'gemini') { if (key) headers['x-goog-api-key']=key; }
    else if (key) headers.Authorization=`Bearer ${key}`;
    let response: Response | undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
      response = await this.fetcher(p.baseUrl.replace(/\/$/, '') + path, { method:'POST', headers, body:JSON.stringify(body), signal:AbortSignal.any([signal, AbortSignal.timeout(90000)]), redirect:'error' });
      if (![429,502,503,504].includes(response.status) || attempt === 2) break;
      await response.body?.cancel();
      await new Promise<void>((resolve, reject) => {
        const abort = () => { clearTimeout(timer); reject(new Error('Auftrag abgebrochen.')); };
        const timer = setTimeout(() => { signal.removeEventListener('abort',abort); resolve(); }, 1000 * (attempt + 1));
        if (signal.aborted) abort(); else signal.addEventListener('abort',abort,{once:true});
      });
    }
    if (!response?.ok) throw new Error(`LLM-Anfrage fehlgeschlagen (HTTP ${response?.status}). Modell-ID, Tool-Unterstützung, Endpoint und Kontingent prüfen.`);
    const raw = await response.json();
    if (raw.error || raw.status === 'failed') throw new Error('Der Modellanbieter konnte den Auftrag nicht ausführen.');
    const turn = normalizeTurn(p.adapter, raw);
    if (p.adapter === 'responses') this.history.push(...(raw.output || []));
    else if (p.adapter === 'anthropic') this.history.push({ role:'assistant', content:raw.content });
    else if (p.adapter === 'gemini') {
      if (raw.candidates?.[0]?.content) this.history.push(raw.candidates[0].content); // Preserve every part and thoughtSignature verbatim.
    } else if (raw.choices?.[0]?.message) this.history.push(raw.choices[0].message); // Preserve provider-specific reasoning fields.
    return turn;
  }
  results(turn: Turn, results: unknown[]) {
    const p = this.profile.adapter;
    if (p === 'responses') this.history.push(...turn.calls.map((c,i) => ({ type:'function_call_output', call_id:c.id, output:JSON.stringify(results[i]) })));
    else if (p === 'anthropic') this.history.push({ role:'user', content:turn.calls.map((c,i) => ({ type:'tool_result', tool_use_id:c.id, content:JSON.stringify(results[i]) })) });
    else if (p === 'gemini') {
      const originals = (turn.raw.candidates?.[0]?.content?.parts || []).filter((x:any) => x.functionCall);
      this.history.push({ role:'user', parts:turn.calls.map((c,i) => ({ functionResponse:{ name:c.name, ...(originals[i]?.functionCall.id ? { id:originals[i].functionCall.id } : {}), response:{ result:results[i] } } })) });
    } else this.history.push(...turn.calls.map((c,i) => ({ role:'tool', tool_call_id:c.id, content:JSON.stringify(results[i]) })));
  }
}
