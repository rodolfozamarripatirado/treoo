import { describe, expect, it } from 'vitest';
import { AiUnavailableError, createAiAdapter } from '../src/ai/adapter.js';
import { createFailoverAdapter, type AiLogEntry } from '../src/ai/failover.js';
import { homeworkTask } from '../src/ai/homework.js';
import { closeTask, intentTask } from '../src/ai/teacher-tasks.js';
import { loadEnv } from '../src/env.js';
import { hideContacts, hideNames } from '../src/lib/privacy.js';

const MAIN = 'main-key-not-real', BACKUP = 'backup-key-not-real';
const vars = {
  NODE_ENV: 'test', AI_MODE: 'api', AI_TIMEOUT_MS: '80', AI_QUICK_TIMEOUT_MS: '80',
  AI_PRIMARY_PROVIDER: 'openai', AI_PRIMARY_API_KEY: MAIN, AI_PRIMARY_MODEL: 'main-model', AI_PRIMARY_VISION_MODEL: '', AI_PRIMARY_BASE_URL: '',
  AI_BACKUP_PROVIDER: 'custom', AI_BACKUP_API_KEY: BACKUP, AI_BACKUP_MODEL: 'backup-model', AI_BACKUP_BASE_URL: 'https://backup.test/v1/',
} as const;
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
const says = (content: string | null, finish_reason = 'stop') => json({ choices: [{ finish_reason, message: { content } }] });
const intent = JSON.stringify({ action: 'mark', topic: null, student: null, reply: null });
const good = () => says(intent);
const never = (init: RequestInit) => new Promise<Response>((_, no) => init.signal!.addEventListener('abort', () => no(init.signal!.reason)));

type Answer = (init: RequestInit) => Response | Promise<Response>;
/** Simulated services: each provider answers with its own function. */
function setup(main: Answer, backup: Answer, env: Partial<Record<string, string>> = {}) {
  const calls: { who: 'main' | 'backup'; url: string; init: RequestInit; body: any }[] = [];
  const log: AiLogEntry[] = [];
  const waits: number[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const who = url.startsWith('https://backup.test') ? 'backup' : 'main';
    calls.push({ who, url, init, body: init.body ? JSON.parse(String(init.body)) : null });
    return (who === 'main' ? main : backup)(init);
  }) as unknown as typeof fetch;
  const ai = createFailoverAdapter(loadEnv({ ...vars, ...env }), { fetchImpl, log: (e) => log.push(e), sleep: async (ms) => { waits.push(ms); } });
  return { ai, calls, log, waits, who: () => calls.map((c) => c.who) };
}
const ask = (ai: ReturnType<typeof createFailoverAdapter>) => ai.runTask(intentTask('mark the answers'));

describe('main and backup AI', () => {
  it('uses only the main one while it works', async () => {
    const s = setup(good, good);
    expect(await ask(s.ai)).toEqual({ result: { action: 'mark', topic: null, student: null, reply: null }, origin: 'api' });
    expect(s.who()).toEqual(['main']);
    expect(s.calls[0]!.url).toBe('https://api.openai.com/v1/chat/completions');
    expect((s.calls[0]!.init.headers as Record<string, string>).authorization).toBe(`Bearer ${MAIN}`);
    expect(s.calls[0]!.body.model).toBe('main-model');
  });

  const failures: [string, Answer, string][] = [
    ['fails', () => json({}, 500), 'down'],
    ['cannot be reached', () => { throw new TypeError('fetch failed'); }, 'down'],
    ['takes too long', never, 'timeout'],
    ['reaches its limit', () => json({}, 429, { 'retry-after': '30' }), 'limit'],
    ['has no credit', () => json({}, 402), 'limit'],
    ['rejects the key', () => json({}, 401), 'auth'],
    ['returns a web page', () => new Response('<html>'), 'down'],
    ['reports an error inside a 200', () => json({ error: { code: 429, message: 'x' } }), 'limit'],
    ['answers with broken JSON', () => says('{"action": "ma'), 'bad_answer'],
    ['answers with another shape', () => says('{"hello":1}'), 'bad_answer'],
    ['answers nothing', () => says(null), 'bad_answer'],
    ['is cut short', () => says(intent, 'length'), 'bad_answer'],
  ];
  it.each(failures)('goes to the backup when the main one %s', async (_name, main, reason) => {
    const s = setup(main, good);
    expect((await ask(s.ai)).result.action).toBe('mark');
    expect(s.who()).toEqual(['main', 'backup']);
    expect(s.log).toMatchObject([{ slot: 'main', ok: false, reason }, { slot: 'backup', ok: true }]);
    expect((s.calls[1]!.init.headers as Record<string, string>).authorization).toBe(`Bearer ${BACKUP}`);
    expect(JSON.stringify(s.log)).not.toMatch(/not-real|answers/);
  });

  it('rests a main one that reached its limit, and comes back to it later', async () => {
    let up = false;
    const s = setup(() => (up ? good() : json({}, 429, { 'retry-after': '0.05' })), good);
    await ask(s.ai); await ask(s.ai);
    expect(s.who()).toEqual(['main', 'backup', 'backup']);
    up = true;
    await new Promise((r) => setTimeout(r, 70));
    await ask(s.ai);
    expect(s.who().at(-1)).toBe('main');
  });

  it('tries once more after a hiccup in both, then stops with a clear message', async () => {
    const s = setup(() => json({}, 503), () => json({}, 500));
    const e = await ask(s.ai).catch((x) => x);
    expect(e).toBeInstanceOf(AiUnavailableError);
    expect(e.message).toBe('The AI is not answering right now.');
    expect(s.who()).toEqual(['main', 'backup', 'main', 'backup']);
    expect(s.waits).toHaveLength(1);
  });

  it('does not insist when both are at their limit', async () => {
    const s = setup(() => json({}, 429), () => json({}, 429, { 'retry-after': '60' }));
    await expect(ask(s.ai)).rejects.toThrow('very busy');
    expect(s.who()).toEqual(['main', 'backup']);
  });

  it('asks for plain JSON when a model does not take a schema, and remembers it', async () => {
    const s = setup((init) => (JSON.parse(String(init.body)).response_format ? json({}, 400) : good()), good);
    await ask(s.ai); await ask(s.ai);
    expect(s.calls.map((c) => [c.who, !!c.body.response_format])).toEqual([['main', true], ['main', false], ['main', false]]);
    expect(s.calls[1]!.body.messages[0].content).toContain('JSON Schema');
  });

  it('closes every object of the schema, also inside alternatives', async () => {
    const s = setup(() => says('{}'), () => says('{}'));
    await s.ai.planClass({ topic: 'x', goal: null, level: null, totalMinutes: 60, request: null, current: null }).catch(() => {});
    const plan = s.calls[0]!.body.response_format.json_schema.schema.properties.plan.anyOf[0];
    expect(plan.additionalProperties).toBe(false);
    expect(plan.properties.steps.items.additionalProperties).toBe(false);
  });

  it('treats an empty exercise set as a failure', async () => {
    const item = { type: 'gap_fill', cefr: 'B1', skill: 'x', prompt: 'I {{am}} here.', options: null, correctAnswer: null, modelAnswer: null, explanation: null };
    const s = setup(() => says('{"items":[]}'), () => says(JSON.stringify({ items: [item] })));
    const r = await s.ai.generatePractice({ topic: 'x', stage: 'b1_gaps', cefr: 'B1', type: 'gap_fill', count: 1, difficulty: 'easy' });
    expect(r.items).toHaveLength(1);
    expect(s.who()).toEqual(['main', 'backup']);
  });

  it('writes homework with the backup, with the long time limit, and drops a broken question', async () => {
    const slow = async () => { await new Promise((r) => setTimeout(r, 60)); return says(JSON.stringify({ items: [
      { type: 'gap_fill', prompt: 'She {{went}} home. (go)', options: null, answer: null }, { type: 'gap_fill', prompt: 'No gap here.', options: null, answer: null },
      { type: 'single_choice', prompt: 'Pick', options: ['a', 'b', 'c'], answer: 2 }] })); };
    const s = setup(() => says('{"items":[]}'), slow, { AI_QUICK_TIMEOUT_MS: '20', AI_TIMEOUT_MS: '2000' });
    const r = await s.ai.runTask(homeworkTask({ topic: 'Past simple', level: 'A2', goal: null }));
    expect(r).toMatchObject({ origin: 'api', result: { items: [{ type: 'gap_fill' }, { type: 'single_choice', answer: 2 }] } });
    expect(s.who()).toEqual(['main', 'backup']);
  });

  it('sends photos to the vision model, or to the text model when there is none', async () => {
    const s = setup(() => json({}, 500), () => says('Unit 4'), { AI_BACKUP_VISION_MODEL: 'backup-eyes' });
    expect((await s.ai.extract({ base64: 'AAAA', mime: 'image/jpeg' })).text).toBe('Unit 4');
    expect(s.calls.map((c) => c.body.model)).toEqual(['main-model', 'backup-eyes']);
    expect(s.calls[1]!.body.messages[0].content[1].image_url.url).toBe('data:image/jpeg;base64,AAAA');
  });

  it('works with one provider, and says what is missing without showing keys', async () => {
    const s = setup(good, good, { AI_BACKUP_API_KEY: '' });
    expect((await ask(s.ai)).origin).toBe('api');
    const st = await s.ai.status();
    expect(st).toMatchObject({ mode: 'api', available: true });
    expect(st.detail).toContain('AI_BACKUP_API_KEY is not set');
    expect(st.detail).not.toContain(MAIN);
    const none = createAiAdapter(loadEnv({ ...vars, AI_PRIMARY_PROVIDER: 'nope', AI_BACKUP_MODEL: '' }));
    expect((await none.status()).available).toBe(false);
    await expect(ask(none)).rejects.toBeInstanceOf(AiUnavailableError);
  });

  describe('with only the main one', () => {
    const only = { AI_BACKUP_PROVIDER: '', AI_BACKUP_API_KEY: '', AI_BACKUP_MODEL: '', AI_BACKUP_BASE_URL: '' };
    it('works and does not complain about a missing backup', async () => {
      const s = setup(good, good, only);
      expect((await ask(s.ai)).origin).toBe('api');
      expect(await s.ai.status()).toMatchObject({ available: true, detail: 'Main AI ready (main-model).' });
      expect(s.who()).not.toContain('backup');
    });
    it.each([['a hiccup', () => json({}, 502)], ['an unusable answer', () => says('{"action": "ma')], ['a busy moment', () => json({}, 429)]] as [string, Answer][])('tries again after %s', async (_n, first) => {
      let n = 0;
      const s = setup((i) => (n++ ? good() : first(i)), good, only);
      expect((await ask(s.ai)).result.action).toBe('mark');
      expect(s.who()).toEqual(['main', 'main']);
    });
    it('stops with a clear message, and works again as soon as the service does', async () => {
      let up = false;
      const s = setup(() => (up ? good() : json({}, 500)), good, only);
      await expect(ask(s.ai)).rejects.toThrow('The AI is not answering right now.');
      expect(s.who()).toEqual(['main', 'main']);
      up = true;
      expect((await ask(s.ai)).result.action).toBe('mark');
    });
    it('does not make people wait twice for a slow one or a bad key', async () => {
      for (const f of [never, () => json({}, 401)] as Answer[]) {
        const s = setup(f, good, only);
        await expect(ask(s.ai)).rejects.toThrow('not answering');
        expect(s.who()).toEqual(['main']);
      }
    });
  });

  it('never sends contacts, and puts them back in the answer', async () => {
    const s = setup((init) => {
      const m = /Contact_\d/.exec(JSON.parse(String(init.body)).messages[0].content.split('<<<')[1])![0];
      return says(JSON.stringify({ action: 'other', topic: null, student: null, reply: `I can't write to ${m}` }));
    }, good);
    const r = await s.ai.runTask(intentTask('write to sam@school.example'));
    expect(r.result.reply).toBe("I can't write to sam@school.example");
    expect(String(s.calls[0]!.init.body)).not.toContain('sam@');
  });
});

describe('hiding people', () => {
  it('hides known names however they are written, and restores them', () => {
    const h = hideNames(['Lucía Pérez', 'Tomás de la Cruz', 'Will Young', "Mei Lin O'Neil"]);
    const text = "Lucía Pérez got it, tomas didn’t. Lucia's homework is late. Will was absent. They will come.";
    const sent = h.hide(text);
    expect(sent).not.toMatch(/luc|perez|pérez|tomas|Will was/i);
    expect(sent).toContain('They will come');
    expect(h.show({ a: [sent] })).toEqual({ a: [text] });
    expect(closeTask(text, null, sent).prompt).not.toMatch(/Luc/);
  });

  it('keeps more than nine people apart', () => {
    const names = 'Ana Bea Cleo Dino Eva Fito Gael Hugo Ines Juana Kiko'.split(' ');
    const h = hideNames(names);
    const text = names.join(', ');
    expect(h.show(h.hide(text))).toBe(text);
  });

  it('hides emails, links and phones but leaves dates and numbers', () => {
    const h = hideContacts();
    expect(h.hide('a.b@c.example https://x.example/y +52 55 1234 5678, 612 345 678')).toBe('Contact_1 Contact_2 Contact_3, Contact_4');
    const plain = 'On 2026-12-23 at 14:20, 1. 10 20 30 40 50 and 1 2 3 4 5 6 7 8 9 10';
    expect(h.hide(plain)).toBe(plain);
  });
});
