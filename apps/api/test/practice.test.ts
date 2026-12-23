import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { asc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createManualAdapter, createMockAdapter, type AiAdapter } from '../src/ai/adapter.js';
import { AiUnavailableError } from '../src/ai/errors.js';
import { createFailoverAdapter } from '../src/ai/failover.js';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { practiceItem } from '../src/db/schema.js';
import { DEMO_PASSWORD, seed } from '../src/db/seed.js';
import { loadEnv } from '../src/env.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const env = loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '1000' });
const { db, pool } = createDb(DB_URL);
let app: FastifyInstance;

const login = async (email: string, a = app) => {
  const res = await a.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEMO_PASSWORD } });
  expect(res.statusCode).toBe(200);
  return { headers: { cookie: `treoo_sid=${res.cookies.find((x) => x.name === 'treoo_sid')!.value}` } };
};
const createSession = async (student: { headers: Record<string, string> }, topic: string) => {
  const res = await app.inject({ method: 'POST', url: '/api/portal/practice', payload: { topic }, headers: student.headers });
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { id: string; topic: string; status: string; origin: string; total: number; answered: number };
};
const itemsOf = (sessionId: string) => db.select().from(practiceItem).where(eq(practiceItem.sessionId, sessionId)).orderBy(asc(practiceItem.position));
const correctGapAnswer = (item: { correctAnswer: unknown }) => (item.correctAnswer as string[][]).map((alts) => alts[0]);

beforeAll(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  await seed(db);
  app = await buildApp({ env: { ...env, UPLOAD_DIR: await mkdtemp(path.join(os.tmpdir(), 'treoo-practice-')) }, db, ai: createMockAdapter() });
});
afterAll(async () => { await app?.close(); await pool.end(); });

describe('student AI practice', () => {
  it('creates 100 exercises in five rising stages from a natural-language request', async () => {
    const sam = await login('sam@northbridge.demo');
    const topic = 'I want to practise conditionals for job interviews';
    const s = await createSession(sam, topic);
    expect(s).toMatchObject({ topic, status: 'active', origin: 'mock', answered: 0, total: 100 });

    const detail = (await app.inject({ url: `/api/portal/practice/${s.id}`, headers: sam.headers })).json();
    expect(detail.items).toHaveLength(100);
    expect(detail.items.map((i: { position: number }) => i.position)).toEqual(Array.from({ length: 100 }, (_, i) => i));
    const stages = ['b1_choice', 'b1_gaps', 'b2_gaps', 'c1_short', 'c2_short'];
    const expected = [
      { cefr: 'B1', type: 'single_choice' }, { cefr: 'B1', type: 'gap_fill' }, { cefr: 'B2', type: 'gap_fill' },
      { cefr: 'C1', type: 'short_answer' }, { cefr: 'C2', type: 'short_answer' },
    ];
    stages.forEach((stage, n) => {
      const part = detail.items.filter((i: { stage: string }) => i.stage === stage);
      expect(part, stage).toHaveLength(20);
      expect(part.every((i: { cefr: string; type: string }) => i.cefr === expected[n]!.cefr && i.type === expected[n]!.type), stage).toBe(true);
    });
    // The set opens with the requested topic and never leaks the key before answering.
    const gaps = detail.items.filter((i: { stage: string }) => i.stage === 'b1_gaps');
    expect(gaps.slice(0, 4).every((i: { skill: string }) => ['Conditionals', 'Work'].includes(i.skill))).toBe(true);
    expect(gaps.every((i: { prompt: string }) => i.prompt.includes('_____') && !i.prompt.includes('{{'))).toBe(true);
    const first = detail.items[0];
    expect(first.options).toHaveLength(3);
    expect(first.correctAnswer).toBeUndefined();
    expect(detail.items[80].modelAnswer).toBeUndefined();
    // No question is repeated inside the set.
    expect(new Set(detail.items.map((i: { prompt: string; options?: string[] }) => [i.prompt, ...(i.options ?? [])].join('|'))).size).toBe(100);

    const list = (await app.inject({ url: '/api/portal/practice', headers: sam.headers })).json();
    expect(list.find((x: { id: string }) => x.id === s.id)).toMatchObject({ answered: 0, total: 100, status: 'active' });
    const tooShort = await app.inject({ method: 'POST', url: '/api/portal/practice', payload: { topic: ' hi ' }, headers: sam.headers });
    expect(tooShort.statusCode).toBe(400);
  });

  it('grades answers, rejects a second answer, and reveals the key only after answering', async () => {
    const lucia = await login('lucia@northbridge.demo');
    const s = await createSession(lucia, 'I want to practise conditionals and travel vocabulary');
    const rows = await itemsOf(s.id);

    const choice = rows[0]!;
    const correctIdx = choice.correctAnswer as number;
    const wrongIdx = (correctIdx + 1) % 3;
    const wrong = await app.inject({ method: 'POST', url: `/api/portal/practice/${s.id}/items/${choice.id}/answer`, payload: { answer: wrongIdx }, headers: lucia.headers });
    expect(wrong.statusCode).toBe(201);
    expect(wrong.json()).toMatchObject({ score: 0, correctAnswer: correctIdx });
    const again = await app.inject({ method: 'POST', url: `/api/portal/practice/${s.id}/items/${choice.id}/answer`, payload: { answer: correctIdx }, headers: lucia.headers });
    expect(again.statusCode).toBe(409);
    const after = (await app.inject({ url: `/api/portal/practice/${s.id}`, headers: lucia.headers })).json();
    expect(after.items[0]).toMatchObject({ answered: true, score: 0, correctAnswer: correctIdx });

    const gaps = rows.filter((r) => r.type === 'gap_fill');
    const goodGap = await app.inject({ method: 'POST', url: `/api/portal/practice/${s.id}/items/${gaps[0]!.id}/answer`, payload: { answer: correctGapAnswer(gaps[0]!) }, headers: lucia.headers });
    expect(goodGap.json().score).toBe(1);
    const badGap = await app.inject({ method: 'POST', url: `/api/portal/practice/${s.id}/items/${gaps[1]!.id}/answer`, payload: { answer: (gaps[1]!.correctAnswer as string[][]).map(() => 'zzz') }, headers: lucia.headers });
    expect(badGap.json().score).toBe(0);
    const multi = gaps.find((g) => (g.correctAnswer as string[][]).length >= 2)!;
    const multiKey = multi.correctAnswer as string[][];
    const partial = await app.inject({ method: 'POST', url: `/api/portal/practice/${s.id}/items/${multi.id}/answer`, payload: { answer: [multiKey[0]![0], ...multiKey.slice(1).map(() => 'nope')] }, headers: lucia.headers });
    expect(partial.statusCode).toBe(201);
    expect(partial.json().score).toBeGreaterThan(0);
    expect(partial.json().score).toBeLessThan(1);

    const open = rows.find((r) => r.type === 'short_answer' && r.cefr === 'C2')!;
    const written = await app.inject({
      method: 'POST', url: `/api/portal/practice/${s.id}/items/${open.id}/answer`,
      payload: { answer: 'Not only does practice improve my conditionals, but it also builds confidence. I use them in travel conversations.' }, headers: lucia.headers,
    });
    expect(written.statusCode).toBe(201);
    expect(written.json().score).toBeGreaterThan(0);
    expect(written.json().feedback).toContain('Simulated');
    expect(Array.isArray(written.json().strengths)).toBe(true);
    expect(written.json().modelAnswer).toBeTruthy();

    const invalid = await app.inject({ method: 'POST', url: `/api/portal/practice/${s.id}/items/${rows[1]!.id}/answer`, payload: { answer: 99 }, headers: lucia.headers });
    expect(invalid.statusCode).toBe(400);

    const profile = (await app.inject({ url: '/api/portal/practice/profile', headers: lucia.headers })).json();
    expect(profile.totals).toMatchObject({ sessions: 1, completed: 0, answered: 5 });
    expect(profile.totals.accuracyPct).toBeGreaterThan(0);
    expect(profile.ranking.length).toBeGreaterThan(0);
    expect(profile.ranking[0]).toHaveProperty('skill');
    expect(profile.weaknesses.length).toBeGreaterThan(0);
    expect(profile.sessions[0]).toMatchObject({ id: s.id, answered: 5, total: 100 });
    // The answer key stays hidden on unanswered items.
    const detail = (await app.inject({ url: `/api/portal/practice/${s.id}`, headers: lucia.headers })).json();
    expect(detail.items[1].correctAnswer).toBeUndefined();
    expect(detail.items[1].answered).toBe(false);
  });

  it('completes a full set, stores the AI recap and keeps the skill ranking', async () => {
    const tomas = await login('tomas@northbridge.demo');
    const s = await createSession(tomas, 'I want to practise conditionals');
    const rows = await itemsOf(s.id);
    let lastCompleted = false;
    for (const item of rows) {
      const answer = item.type === 'single_choice' ? item.correctAnswer
        : item.type === 'gap_fill' ? correctGapAnswer(item)
        : 'I have improved my conditionals and I can use them in complete sentences.';
      const res = await app.inject({ method: 'POST', url: `/api/portal/practice/${s.id}/items/${item.id}/answer`, payload: { answer }, headers: tomas.headers });
      expect(res.statusCode, `item ${item.position}`).toBe(201);
      lastCompleted = res.json().completed;
    }
    expect(lastCompleted).toBe(true);
    const detail = (await app.inject({ url: `/api/portal/practice/${s.id}`, headers: tomas.headers })).json();
    expect(detail).toMatchObject({ status: 'completed', answered: 100 });
    expect(detail.completedAt).toBeTruthy();
    expect(detail.summary.strengths.length).toBeGreaterThan(0);
    expect(detail.summary.advice.length).toBeGreaterThan(0);
    const more = await app.inject({ method: 'POST', url: `/api/portal/practice/${s.id}/items/${rows[0]!.id}/answer`, payload: { answer: 0 }, headers: tomas.headers });
    expect(more.statusCode).toBe(400);

    const profile = (await app.inject({ url: '/api/portal/practice/profile', headers: tomas.headers })).json();
    expect(profile.totals).toMatchObject({ sessions: 1, completed: 1, answered: 100 });
    expect(profile.strengths.length).toBeGreaterThan(0);
    expect(profile.latestSummary.summary.advice.length).toBeGreaterThan(0);
    expect(profile.ranking.reduce((n: number, r: { attempts: number }) => n + r.attempts, 0)).toBe(100);
    // Teachers see the same skill ranking on the student profile.
    const ana = await login('ana@northbridge.demo');
    const studentProfile = (await app.inject({ url: `/api/students/${(await db.execute<{ id: string }>(sql`select id from treoo.app_user where email = 'tomas@northbridge.demo'`)).rows[0]!.id}`, headers: ana.headers })).json();
    expect(studentProfile.practice.answered).toBe(100);
    expect(studentProfile.practice.ranking.length).toBeGreaterThan(0);
  });

  it('keeps practice private and fails clearly when the AI is off', async () => {
    const sam = await login('sam@northbridge.demo');
    const lucia = await login('lucia@northbridge.demo');
    const mine = (await app.inject({ url: '/api/portal/practice', headers: lucia.headers })).json();
    const target = mine[0];
    expect((await app.inject({ url: `/api/portal/practice/${target.id}`, headers: sam.headers })).statusCode).toBe(404);
    const rows = await itemsOf(target.id);
    const open = rows.find((r) => r.type === 'short_answer' && r.cefr === 'C1')!;
    const intrude = await app.inject({ method: 'POST', url: `/api/portal/practice/${target.id}/items/${open.id}/answer`, payload: { answer: 'Trying to answer.' }, headers: sam.headers });
    expect(intrude.statusCode).toBe(404);

    const ana = await login('ana@northbridge.demo');
    expect((await app.inject({ url: '/api/portal/practice', headers: ana.headers })).statusCode).toBe(403);
    const noah = await login('noah@westport.demo');
    expect((await app.inject({ url: '/api/portal/practice', headers: noah.headers })).json()).toEqual([]);
    expect((await app.inject({ url: '/api/portal/practice/profile', headers: noah.headers })).json().totals.answered).toBe(0);

    const manual = await buildApp({ env, db, ai: createManualAdapter() });
    const manualSam = await login('sam@northbridge.demo', manual);
    const off = await manual.inject({ method: 'POST', url: '/api/portal/practice', payload: { topic: 'I want to practise conditionals' }, headers: manualSam.headers });
    expect(off.statusCode).toBe(503);
    expect(off.json().error.code).toBe('ai_unavailable');
    await manual.close();
  });

  it('counts the creation limit per student, so classmates on one connection do not block each other', async () => {
    const shared = await buildApp({ env, db, ai: createManualAdapter() });
    const ask = (headers: Record<string, string>) => shared.inject({ method: 'POST', url: '/api/portal/practice', payload: { topic: 'travel words' }, headers });
    const sam = await login('sam@northbridge.demo', shared);
    const lucia = await login('lucia@northbridge.demo', shared);
    for (let i = 0; i < 6; i++) await ask(sam.headers);
    expect((await ask(sam.headers)).statusCode).toBe(429);
    expect((await ask(lucia.headers)).statusCode).not.toBe(429);
    await shared.close();
  });

  it('lets the student check a written answer alone when both AIs fail, and never sends names or emails', async () => {
    const sent: string[] = [];
    const down = (async (_u: string, init: RequestInit) => { sent.push(String(init.body)); return new Response('{}', { status: 500 }); }) as unknown as typeof fetch;
    const apiEnv = loadEnv({ NODE_ENV: 'test', AI_MODE: 'api', AI_PRIMARY_PROVIDER: 'openai', AI_PRIMARY_API_KEY: 'a', AI_PRIMARY_MODEL: 'm1', AI_BACKUP_PROVIDER: 'groq', AI_BACKUP_API_KEY: 'b', AI_BACKUP_MODEL: 'm2' });
    const broken = await buildApp({ env, db, ai: createFailoverAdapter(apiEnv, { fetchImpl: down, sleep: async () => {} }) });
    const lucia = await login('lucia@northbridge.demo');
    const s = await createSession(lucia, 'talking about my week');
    const item = (await itemsOf(s.id))[60]!;
    const url = `/api/portal/practice/${s.id}/items/${item.id}/answer`;
    const answer = 'My name is Lucía and I sit next to Tomás. Write to me at lucia@northbridge.demo.';

    const failed = await broken.inject({ method: 'POST', url, payload: { answer }, headers: lucia.headers });
    expect(failed.statusCode).toBe(503);
    expect(failed.json().error).toMatchObject({ code: 'ai_unavailable', details: { modelAnswer: item.modelAnswer, explanation: item.explanation } });
    expect(sent.length).toBe(4);
    for (const body of sent) expect(body).not.toMatch(/luc[ií]a|tom[aá]s|northbridge/i);
    expect(sent[0]).toContain('Person_1');

    const own = await broken.inject({ method: 'POST', url, payload: { answer, selfScore: 0.5 }, headers: lucia.headers });
    expect(own.statusCode, own.body).toBe(201);
    expect(own.json()).toMatchObject({ score: 0.5, answer, feedback: 'You checked this answer yourself.' });
    expect((await broken.inject({ method: 'POST', url: '/api/portal/practice', payload: { topic: 'phrasal verbs' }, headers: lucia.headers })).statusCode).toBe(503);

    // The teacher's words go out without names too, and the teacher can carry on by hand.
    sent.length = 0;
    const ana = await login('ana@northbridge.demo');
    const plan = await broken.inject({ method: 'POST', url: '/api/ai/class-plan', payload: { topic: 'Past simple', totalMinutes: 60, request: 'Tomás and lucia need more help' }, headers: ana.headers });
    expect(plan.statusCode).toBe(503);
    expect(plan.json().error.message).toBe('The AI is not answering right now. You can still write the class yourself.');
    expect(sent.length).toBeGreaterThan(0);
    for (const body of sent) expect(body).not.toMatch(/luc[ií]a|tom[aá]s/i);
    const asked = await broken.inject({ method: 'POST', url: '/api/assistant/ask', payload: { text: 'How is Tomás doing?' }, headers: ana.headers });
    expect(asked.json()).toMatchObject({ action: 'Open' });
    await broken.close();
  });

  it('accepts another right word in older gaps, and still marks them without the AI', async () => {
    const mock = createMockAdapter();
    let up = true, asked = 0;
    const second: AiAdapter = { ...mock, runTask: async (t) => {
      if (t.name !== 'answer_check') return mock.runTask(t);
      asked++;
      if (!up) throw new AiUnavailableError('down');
      return { origin: 'api', result: t.schema.parse({ checks: [{ id: 0, right: t.prompt.match(/"travelled"|"better"|"have been living"/) && !t.prompt.includes('summer. (go)') ? [0] : [] }] }) };
    } };
    const live = await buildApp({ env, db, ai: second });
    const lucia = await login('lucia@northbridge.demo');
    const { id } = (await app.inject({ method: 'POST', url: '/api/portal/practice', payload: { topic: 'travel' }, headers: lucia.headers })).json();
    const gaps = (await db.select().from(practiceItem).where(eq(practiceItem.sessionId, id))).filter((i) => i.stage === 'b1_gaps');
    const ask = async (n: number, prompt: string, answer: string) => {
      const item = gaps[n]!;
      await db.update(practiceItem).set({ prompt, correctAnswer: [[/\{\{(.+)\}\}/.exec(prompt)![1]!]] }).where(eq(practiceItem.id, item.id));
      return (await live.inject({ method: 'POST', url: `/api/portal/practice/${id}/items/${item.id}/answer`, payload: { answer: [answer] }, headers: lucia.headers })).json();
    };
    const old = 'She {{went}} to Paris last summer.';
    expect(await ask(0, old, 'travelled')).toMatchObject({ score: 1 });
    expect(await ask(1, old, 'goed')).toMatchObject({ score: 0 });
    expect(asked).toBe(2);
    // The base word is on screen: other forms of it can be right, other words cannot. Long and short forms are the same.
    expect(await ask(2, `${old} (go)`, 'travelled')).toMatchObject({ score: 0 });
    expect(await ask(3, "I {{didn't see}} you. (not see)", 'did not see')).toMatchObject({ score: 1 });
    expect(asked).toBe(3);
    expect(await ask(6, 'We {{have lived}} in this flat since 2019. (live)', 'have been living')).toMatchObject({ score: 1 });
    // A clue that hides part of the answer is an older one too.
    expect(await ask(5, 'It was {{far better}} than I expected. (good)', 'better')).toMatchObject({ score: 1 });
    up = false;
    expect(await ask(4, old, 'travelled')).toMatchObject({ score: 0 });
    await live.close();
  });

  it('writes full sets when some gaps come without their base word', async () => {
    const mock = createMockAdapter();
    let calls = 0;
    // One text of every batch also contradicts itself.
    const odd = 'He {{has worked}} here for decades, and he retired last year. (work)';
    const careless: AiAdapter = { ...mock, runTask: async (t) => {
      const r = await mock.runTask(t);
      if (t.name === 'coherence_check') { const sent = JSON.parse(t.prompt.split('\n').find((l) => l.startsWith('[{"id"'))!) as { text: string }[]; (r.result as { texts: { clash: boolean }[] }).texts.forEach((x, i) => { x.clash = sent[i]!.text.includes('retired'); }); }
      return r;
    }, generatePractice: async (r) => {
      const made = await mock.generatePractice(r);
      if (r.type === 'gap_fill') { calls++; made.items.slice(0, 3).forEach((i, n) => { i.prompt = `She {{went}} to town ${n} last summer.`; }); if (made.items[3]) made.items[3].prompt = odd; }
      return made;
    } };
    const live = await buildApp({ env, db, ai: careless });
    const mei = await login('mei@northbridge.demo');
    const { id } = (await live.inject({ method: 'POST', url: '/api/portal/practice', payload: { topic: 'travel' }, headers: mei.headers })).json();
    const items = await db.select().from(practiceItem).where(eq(practiceItem.sessionId, id));
    expect(items).toHaveLength(100);
    expect(items.some((i) => i.prompt.startsWith('She {{went}} to town'))).toBe(false);
    expect(items.some((i) => i.prompt === odd)).toBe(false);
    expect(calls).toBe(2);
    await live.close();
  });

  it('starts with five checked exercises and writes the rest meanwhile, also after a failure', async () => {
    const mock = createMockAdapter();
    let down = false, open!: () => void;
    const gate = new Promise<void>((r) => { open = r; });
    const slow: AiAdapter = {
      ...mock, mode: 'api',
      generatePractice: async (r) => {
        if (r.count > 7) await gate;
        if (down && r.type === 'gap_fill') throw new AiUnavailableError('down');
        return { ...(await mock.generatePractice(r)), origin: 'api' };
      },
      // The second look rejects one exercise, so another has to be written.
      runTask: async (t) => { const r = await mock.runTask(t); const c = r.result as { checks?: { right: number[] }[] }; if (c.checks && c.checks.length > 5) c.checks[0]!.right = []; return { ...r, origin: 'api' }; },
    };
    const live = await buildApp({ env, db, ai: slow });
    const mei = await login('mei@northbridge.demo');
    const get = async (id: string) => (await live.inject({ url: `/api/portal/practice/${id}`, headers: mei.headers })).json();
    const settled = async (id: string) => { for (let i = 0; i < 100; i++) { const d = await get(id); if (!d.writing) return d; await new Promise((r) => setTimeout(r, 50)); } throw new Error('still writing'); };
    const made = await live.inject({ method: 'POST', url: '/api/portal/practice', payload: { topic: 'food and cooking' }, headers: mei.headers });
    expect(made.statusCode, made.body).toBe(201);
    const { id } = made.json();
    const early = await get(id);
    expect(early).toMatchObject({ writing: true, total: 100, status: 'active' });
    expect(early.items.map((i: { position: number }) => i.position)).toEqual([0, 1, 2, 3, 4]);
    const first = await live.inject({ method: 'POST', url: `/api/portal/practice/${id}/items/${early.items[0].id}/answer`, payload: { answer: 0 }, headers: mei.headers });
    expect(first.json().completed).toBe(false);

    down = true; open();
    const partly = await settled(id);
    expect(partly.items.length).toBeGreaterThan(5);
    expect(partly.items.length).toBeLessThan(100);
    down = false;
    const again = await Promise.all([1, 2].map(() => live.inject({ method: 'POST', url: `/api/portal/practice/${id}/more`, headers: mei.headers })));
    expect(again.map((r) => r.statusCode)).toEqual([202, 202]);
    const full = await settled(id);
    expect(full.items.map((i: { position: number }) => i.position)).toEqual(Array.from({ length: 100 }, (_, i) => i));
    expect(full.items.slice(20, 40).every((i: { stage: string }) => i.stage === 'b1_gaps')).toBe(true);
    const sam = await login('sam@northbridge.demo');
    expect((await live.inject({ method: 'POST', url: `/api/portal/practice/${id}/more`, headers: sam.headers })).statusCode).toBe(404);
    await live.close();
  });
});
