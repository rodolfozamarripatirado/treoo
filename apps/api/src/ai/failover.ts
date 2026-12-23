import { AiUnavailableError } from './errors.js';
import { createChatAdapter, strictSchema, type AiAdapter, type Chat, type ChatMessage } from './adapter.js';
import type { Env } from '../env.js';
import { hideContacts } from '../lib/privacy.js';

/**
 * Two AI providers: when the main one fails, is too slow, reaches its limit or answers something
 * we cannot use, the same question goes to the backup. Any OpenAI-compatible API works.
 */

type Kind = 'limit' | 'auth' | 'timeout' | 'down' | 'bad_answer' | 'config';
export interface AiLogEntry { task: string; slot: string; model: string; ok: boolean; reason?: Kind; ms: number }
/** Never receives keys, prompts or answers. */
export type AiLog = (e: AiLogEntry) => void;

class ProviderError extends AiUnavailableError {
  constructor(public kind: Kind, message: string, public retryAfterMs?: number) { super(message); }
}

const PROVIDERS: Record<string, { url: string; body?: object; modelsHeaders?: (key: string) => Record<string, string> }> = {
  // Never let the providers behind OpenRouter store or train on what students write.
  openrouter: { url: 'https://openrouter.ai/api/v1', body: { provider: { data_collection: 'deny' } } },
  openai: { url: 'https://api.openai.com/v1' },
  anthropic: { url: 'https://api.anthropic.com/v1', body: { max_tokens: 8192 }, modelsHeaders: (key) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }) },
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  groq: { url: 'https://api.groq.com/openai/v1' },
  mistral: { url: 'https://api.mistral.ai/v1' },
  deepseek: { url: 'https://api.deepseek.com' },
  custom: { url: '' },
};

interface Slot { name: 'main' | 'backup'; label: string; model: string; adapter: AiAdapter; restUntil: number }
interface Options { fetchImpl?: typeof fetch; log?: AiLog; sleep?: (ms: number) => Promise<void> }

function retryAfter(res: Response): number | undefined {
  const v = res.headers.get('retry-after');
  if (!v) return undefined;
  const ms = Number.isFinite(Number(v)) ? Number(v) * 1000 : Date.parse(v) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : undefined;
}

/** Working with one provider is a choice, not a mistake. */
export const NO_BACKUP = 'No backup AI. The main one works alone.';

function readSlot(env: Env, name: Slot['name'], fetchImpl: typeof fetch): Slot | { name: Slot['name']; problem: string } {
  const p = name === 'main' ? 'AI_PRIMARY' : 'AI_BACKUP';
  const v = (k: string) => (env as unknown as Record<string, string | undefined>)[`${p}_${k}`];
  const provider = v('PROVIDER')?.toLowerCase(), key = v('API_KEY'), model = v('MODEL');
  const bad = (problem: string) => ({ name, problem });
  if (name === 'backup' && !provider && !key && !model) return { name, problem: NO_BACKUP };
  if (!provider) return bad(`${p}_PROVIDER is not set.`);
  const preset = Object.hasOwn(PROVIDERS, provider) ? PROVIDERS[provider]! : null;
  if (!preset) return bad(`${p}_PROVIDER must be one of: ${Object.keys(PROVIDERS).join(', ')}.`);
  if (!key) return bad(`${p}_API_KEY is not set.`);
  if (!model) return bad(`${p}_MODEL is not set.`);
  const base = (v('BASE_URL') ?? preset.url).replace(/\/+$/, '');
  if (!/^https?:\/\/\S+$/.test(base)) return bad(`${p}_BASE_URL is not a valid URL.`);
  const label = name === 'main' ? 'Main AI' : 'Backup AI';
  /** Question types this model refuses as structured output, so we stop asking twice. */
  const plainOnly = new Set<string>();

  const post = async (body: object, ms: number): Promise<{ res: Response; json: Record<string, any> | null }> => {
    try {
      const res = await fetchImpl(`${base}/chat/completions`, {
        method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms),
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* handled below: a web page instead of an answer */ }
      return { res, json };
    } catch (e) {
      if (['TimeoutError', 'AbortError'].includes((e as Error).name)) throw new ProviderError('timeout', `${label} took too long.`);
      throw new ProviderError('down', `${label} could not be reached.`);
    }
  };
  const fail = (status: number, wait?: number): ProviderError => {
    if (status === 429 || status === 402) return new ProviderError('limit', `${label} reached its limit.`, wait);
    if (status === 401 || status === 403) return new ProviderError('auth', `${label} rejected the API key.`);
    if (status >= 500 || status === 408) return new ProviderError(status === 408 ? 'timeout' : 'down', `${label} returned ${status}.`, wait);
    return new ProviderError('config', `${label} did not accept the request (${status}). Check the model name.`);
  };

  const chat: Chat = async (mdl, messages, schema, quick) => {
    const ms = quick ? Math.min(env.AI_QUICK_TIMEOUT_MS, env.AI_TIMEOUT_MS) : env.AI_TIMEOUT_MS;
    const contacts = hideContacts();
    // The schema also goes in the text: some APIs accept a schema and then ignore it.
    const text = (t: string) => contacts.hide(t) + (schema ? `\n\nReply with JSON only, matching this JSON Schema:\n${JSON.stringify(schema.schema)}` : '');
    const sent: ChatMessage[] = messages.map((m) => ({
      ...m, content: typeof m.content === 'string' ? text(m.content) : m.content.map((c) => (c.type === 'text' ? { ...c, text: text(c.text) } : c)),
    }));
    const send = (structured: boolean) => post({
      model: mdl, messages: sent, ...preset.body,
      ...(structured && schema ? { response_format: { type: 'json_schema', json_schema: { name: schema.name, strict: true, schema: strictSchema(schema.schema) } } } : {}),
    }, ms);
    const structured = !!schema && !plainOnly.has(schema.name);
    let { res, json } = await send(structured);
    if (structured && [400, 404, 422].includes(res.status)) {
      ({ res, json } = await send(false));
      if (res.ok) plainOnly.add(schema.name);
    }
    if (!res.ok) throw fail(res.status, retryAfter(res));
    if (!json) throw new ProviderError('down', `${label} returned something that is not an answer.`);
    const error = json.error ?? json.choices?.[0]?.error;
    if (error) throw fail(Number(error.code) || 502);
    const content = json.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim() || json.choices[0].finish_reason === 'length') throw new ProviderError('bad_answer', `${label} gave an empty or unfinished answer.`);
    return contacts.show(content);
  };

  const visionModel = v('VISION_MODEL') ?? model;
  const models = { text: model, vision: visionModel };
  return {
    name, label, model, restUntil: 0,
    adapter: createChatAdapter({
      mode: 'api', textModel: model, visionModel, chat,
      async status() {
        const say = (available: boolean, detail: string) => ({ mode: 'api' as const, available, detail, models });
        try {
          const headers = preset.modelsHeaders?.(key) ?? { authorization: `Bearer ${key}` };
          // OpenRouter lists its models without looking at the key.
          const res = await fetchImpl(`${base}/${provider === 'openrouter' ? 'key' : 'models'}`, { headers, signal: AbortSignal.timeout(5000) });
          if (res.status === 401 || res.status === 403) return say(false, `${label} rejected the API key.`);
          if (res.status >= 500) return say(false, `${label} returned ${res.status}.`);
          return say(true, `${label} ready (${model}).`);
        } catch { return say(false, `${label} could not be reached.`); }
      },
    }),
  };
}

/** Each configured provider on its own, for the check command. */
export function apiSlots(env: Env, fetchImpl: typeof fetch = fetch) {
  return [readSlot(env, 'main', fetchImpl), readSlot(env, 'backup', fetchImpl)];
}

/** How long a provider is left for last after a failure, so people do not wait for it again and again. */
const REST_MS: Record<Kind, number> = { limit: 60_000, auth: 300_000, config: 60_000, timeout: 60_000, down: 30_000, bad_answer: 0 };
const MAX_REST_MS = 600_000;

export function createFailoverAdapter(env: Env, { fetchImpl = fetch, log = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: Options = {}): AiAdapter {
  const all = apiSlots(env, fetchImpl);
  const slots = all.filter((s): s is Slot => 'adapter' in s);
  const problems = all.flatMap((s) => ('problem' in s && s.problem !== NO_BACKUP ? [`${s.name === 'main' ? 'Main AI' : 'Backup AI'}: ${s.problem}`] : []));

  const run = async <R>(task: string, fn: (a: AiAdapter) => Promise<R>, usable: (r: R) => boolean = () => true): Promise<R> => {
    const attempt = async (list: Slot[]): Promise<{ done: true; value: R } | { done: false; failed: { slot: Slot; kind: Kind; wait?: number }[] }> => {
      const failed: { slot: Slot; kind: Kind; wait?: number }[] = [];
      for (const slot of list) {
        const t = Date.now();
        const note = (ok: boolean, reason?: Kind) => log({ task, slot: slot.name, model: slot.model, ok, reason, ms: Date.now() - t });
        try {
          const value = await fn(slot.adapter);
          if (!usable(value)) throw new ProviderError('bad_answer', 'Empty answer.');
          slot.restUntil = 0;
          note(true);
          return { done: true, value };
        } catch (e) {
          if (!(e instanceof AiUnavailableError)) throw e;
          const kind = e instanceof ProviderError ? e.kind : 'bad_answer';
          const wait = e instanceof ProviderError ? e.retryAfterMs : undefined;
          if (REST_MS[kind]) slot.restUntil = Date.now() + Math.min(wait ?? REST_MS[kind], MAX_REST_MS);
          failed.push({ slot, kind, wait });
          note(false, kind);
        }
      }
      return { done: false, failed };
    };
    if (!slots.length) throw new AiUnavailableError('The AI is not set up yet.');
    const now = Date.now();
    const first = await attempt([...slots].sort((a, b) => Number(a.restUntil > now) - Number(b.restUntil > now)));
    if (first.done) return first.value;
    // Both failed. A short hiccup deserves one more try; a spent limit, a bad key or a slow service does not.
    // With one provider there is nobody else to ask, so an unusable answer or a busy moment gets a second try too.
    const alone = slots.length === 1;
    const hiccup = first.failed.filter((f) => (alone && (f.kind === 'bad_answer' || (f.kind === 'limit' && f.wait === undefined))) || (f.kind === 'down' || f.kind === 'limit') && (f.wait ?? (f.kind === 'down' ? 0 : Infinity)) <= 3000);
    let failed = first.failed;
    if (hiccup.length) {
      await sleep(Math.max(700, ...hiccup.map((f) => f.wait ?? 0)) + Math.random() * 300);
      const second = await attempt(hiccup.map((f) => f.slot));
      if (second.done) return second.value;
      failed = second.failed;
    }
    throw new AiUnavailableError(failed.every((f) => f.kind === 'limit') ? 'The AI is very busy right now. Try again in a few minutes.' : 'The AI is not answering right now.');
  };

  let known: { at: number; value: ReturnType<AiAdapter['status']> } | null = null;
  const check = async (): ReturnType<AiAdapter['status']> => {
    const all = await Promise.all(slots.map((s) => s.adapter.status()));
    return { mode: 'api', available: all.some((s) => s.available), detail: [...all.map((s) => s.detail), ...problems].join(' '), models: (all.find((s) => s.available) ?? all[0])?.models };
  };
  return {
    mode: 'api',
    // Several screens ask for this when they open, so one answer serves a minute.
    status: () => { if (!known || Date.now() - known.at > 60_000) known = { at: Date.now(), value: check() }; return known.value; },
    extract: (r) => run('extract', (a) => a.extract(r)),
    draftLesson: (r) => run('draft_lesson', (a) => a.draftLesson(r), (x) => x.draft.activities.length > 0),
    suggestVocab: (r) => run('vocabulary', (a) => a.suggestVocab(r)),
    planClass: (r) => run('class_plan', (a) => a.planClass(r)),
    runTask: (t) => run(t.name, (a) => a.runTask(t)),
    generatePractice: (r) => run('practice_batch', (a) => a.generatePractice(r), (x) => x.items.length > 0),
    evaluatePracticeAnswer: (r) => run('practice_evaluation', (a) => a.evaluatePracticeAnswer(r)),
    summarisePractice: (r) => run('practice_summary', (a) => a.summarisePractice(r), (x) => x.summary.advice !== ''),
  };
}
