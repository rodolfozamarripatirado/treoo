import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AiUnavailableError, createMockAdapter, type AiAdapter } from '../src/ai/adapter.js';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { assignment, attempt, classSession, exercise, practiceItem, practiceSession } from '../src/db/schema.js';
import { DEMO_PASSWORD, IDS, seed } from '../src/db/seed.js';
import { loadEnv } from '../src/env.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const env = loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '1000' });
const { db, pool } = createDb(DB_URL);
let app: FastifyInstance;
/** The same server with an AI that never answers. */
let offline: FastifyInstance;
type Auth = { headers: { cookie: string } };
const login = async (email: string): Promise<Auth> => {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEMO_PASSWORD } });
  return { headers: { cookie: `treoo_sid=${res.cookies.find((x) => x.name === 'treoo_sid')!.value}` } };
};
interface Q { id: string; type: string; skill: string; again: boolean; prompt: string; correctAnswer?: unknown }
interface S { id: string; topic: string; status: string; total: number; answered: number; items: Q[]; daily: null | { right: number; total: number; fixed: number; fixedSkills: string[]; again: string[] } }
const daily = async (who: Auth, a = app): Promise<S> => {
  const r = await a.inject({ method: 'POST', url: '/api/portal/practice/daily', ...who });
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
};
const home = async (who: Auth) => (await app.inject({ url: '/api/portal/home', ...who })).json().daily;
const key = async (id: string) => (await db.select().from(practiceItem).where(eq(practiceItem.id, id)))[0]!;
const reply = async (who: Auth, s: S, q: Q, right: boolean) => {
  const k = await key(q.id);
  const answer = k.type === 'gap_fill' ? (k.correctAnswer as string[][]).map((g) => (right ? g[0] : 'zzz')) : right ? k.correctAnswer : ((k.correctAnswer as number) + 1) % k.options!.length;
  const r = await app.inject({ method: 'POST', url: `/api/portal/practice/${s.id}/items/${q.id}/answer`, payload: { answer }, ...who });
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
};
const nextDay = () => db.update(practiceSession).set({ dailyOn: sql`${practiceSession.dailyOn} - 1` });
let sam: Auth, lucia: Auth, tomas: Auth, noah: Auth, ana: Auth;

beforeAll(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  await seed(db);
  // Start without any work done, so each test decides the mistakes.
  await db.delete(attempt);
  const dir = await mkdtemp(path.join(os.tmpdir(), 'treoo-daily-'));
  const mock = createMockAdapter();
  const down: AiAdapter = { ...mock, generatePractice: async () => { throw new AiUnavailableError('The AI is resting.'); } };
  app = await buildApp({ env: { ...env, UPLOAD_DIR: dir }, db, ai: mock });
  offline = await buildApp({ env: { ...env, UPLOAD_DIR: dir }, db, ai: down });
  [sam, lucia, tomas, noah, ana] = await Promise.all(['sam@northbridge.demo', 'lucia@northbridge.demo', 'tomas@northbridge.demo', 'noah@westport.demo', 'ana@northbridge.demo'].map(login)) as [Auth, Auth, Auth, Auth, Auth];
});
afterAll(async () => { await app?.close(); await offline?.close(); await pool.end(); });

describe('daily practice', () => {
  it('starts with one call about the latest class, without written answers, and is the same set all day', async () => {
    expect(await home(sam)).toMatchObject({ status: 'new', mistakes: 0, topic: 'Present Perfect' });
    // Two taps at once still make one set.
    const [one, two] = await Promise.all([daily(sam), daily(sam)]);
    expect(two.id).toBe(one.id);
    // Either of them may be answered before the last questions are written.
    const a = await daily(sam);
    expect(a.id).toBe(one.id);
    expect(a).toMatchObject({ topic: 'Present Perfect', status: 'active', total: 8, answered: 0, daily: null });
    expect(a.items).toHaveLength(8);
    expect(new Set(a.items.map((i) => i.type))).toEqual(new Set(['single_choice', 'gap_fill']));
    expect(a.items.every((i) => !i.again && i.correctAnswer === undefined)).toBe(true);
    expect(JSON.stringify(a.items)).not.toContain('[[');
  });

  it('finishes after its own total, says what to repeat, and stays out of the long sets', async () => {
    const s = await daily(sam);
    for (const [n, q] of s.items.entries()) expect((await reply(sam, s, q, n > 1)).completed).toBe(n === 7);
    const end = await daily(sam);
    expect(end).toMatchObject({ id: s.id, status: 'completed', daily: { right: 6, total: 8, fixed: 0 } });
    expect(end.daily!.again.length).toBeGreaterThan(0);
    expect(await home(sam)).toMatchObject({ status: 'done', answered: 8, total: 8 });
    expect((await app.inject({ url: '/api/portal/practice', ...sam })).json()).toEqual([]);
    const profile = (await app.inject({ url: '/api/portal/practice/profile', ...sam })).json();
    expect(profile.totals).toMatchObject({ sessions: 0, answered: 8 });
  });

  it('brings yesterday’s mistakes back first, until they are answered well', async () => {
    const first = await daily(sam);
    await nextDay();
    expect(await home(sam)).toMatchObject({ status: 'new', mistakes: 2 });
    const second = await daily(sam);
    expect(second.items.map((i) => i.again)).toEqual([true, true, ...Array(6).fill(false)]);
    const wrong = first.items.slice(0, 2).map((i) => i.prompt).sort();
    expect(second.items.slice(0, 2).map((i) => i.prompt).sort()).toEqual(wrong);
    for (const [n, q] of second.items.entries()) await reply(sam, second, q, n !== 1);
    expect((await daily(sam)).daily).toMatchObject({ right: 7, fixed: 1 });
    await nextDay();
    // The fixed one is gone; the one missed twice comes back once.
    const third = await daily(sam);
    expect(third.items.filter((i) => i.again).map((i) => i.prompt)).toEqual([second.items[1]!.prompt]);
  });

  it('includes homework mistakes, with true or false as a choice', async () => {
    const [group] = await db.select().from(assignment).where(eq(assignment.groupId, IDS.groupB1)).limit(1);
    const add = async (v: Partial<typeof exercise.$inferInsert> & { type: 'true_false' | 'short_answer' }, autoScore: number | null) => {
      const [e] = await db.insert(exercise).values({ academyId: group!.academyId, ownerId: IDS.ana, topic: 'Tenses', prompt: 'Ever goes with experiences.', points: 1, ...v }).returning();
      const [a] = await db.insert(assignment).values({ academyId: group!.academyId, groupId: IDS.groupB1, exerciseId: e!.id }).returning();
      const [me] = (await db.execute<{ id: string }>(sql`select id from treoo.app_user where email = 'lucia@northbridge.demo'`)).rows;
      await db.insert(attempt).values({ academyId: group!.academyId, assignmentId: a!.id, studentId: me!.id, answer: false, autoScore });
    };
    await add({ type: 'true_false', correctAnswer: true }, 0);
    await add({ type: 'short_answer', correctAnswer: null }, 0);
    const s = await daily(lucia);
    const again = s.items.filter((i) => i.again);
    expect(again).toHaveLength(1);
    expect(again[0]).toMatchObject({ type: 'single_choice', skill: 'Tenses', prompt: 'True or false? Ever goes with experiences.' });
    expect((await reply(lucia, s, again[0]!, true)).score).toBe(1);
  });

  it('works without the AI from questions already written, and says so when there are none', async () => {
    // Nothing of Treoo's own about this topic.
    await db.update(classSession).set({ topic: 'Zebras' });
    const none = await offline.inject({ method: 'POST', url: '/api/portal/practice/daily', ...tomas });
    expect(none.statusCode).toBe(503);
    expect(none.json().error.message).toContain('Try again');
    await app.inject({ method: 'POST', url: '/api/portal/practice', payload: { topic: 'travel words' }, ...tomas });
    const s = await daily(tomas, offline);
    expect(s.items).toHaveLength(8);
    expect(s.items.some((i) => i.again)).toBe(false);
  });

  it('opens at once and writes the rest while the student answers, also when the AI stops', async () => {
    const mock = createMockAdapter();
    let release!: () => void, down = false, calls = 0;
    const gate = new Promise<void>((r) => { release = r; });
    const slow: AiAdapter = { ...mock, mode: 'api', generatePractice: async (r) => { calls++; await gate; if (down) throw new AiUnavailableError('down'); return { ...(await mock.generatePractice(r)), origin: 'api' }; } };
    const live = await buildApp({ env, db, ai: slow });
    const settled = async (who: Auth, id: string): Promise<S> => { for (let i = 0; i < 100; i++) { const d = (await live.inject({ url: `/api/portal/practice/${id}`, ...who })).json(); if (!d.writing) return d; await new Promise((r) => setTimeout(r, 30)); } throw new Error('still writing'); };
    const fresh = async (who: Auth, topic: string) => {
      await db.update(classSession).set({ topic });
      const [me] = (await db.execute<{ id: string }>(sql`select id from treoo.app_user where email = ${who === lucia ? 'lucia@northbridge.demo' : 'tomas@northbridge.demo'}`)).rows;
      await db.delete(attempt).where(eq(attempt.studentId, me!.id));
      await db.delete(practiceSession).where(eq(practiceSession.studentId, me!.id));
    };

    await fresh(lucia, 'Comparatives');
    const [a, b] = await Promise.all([daily(lucia, live), daily(lucia, live)]);
    expect(b.id).toBe(a.id);
    expect(a).toMatchObject({ total: 8, answered: 0, writing: true });
    expect(a.items).toHaveLength(3);
    expect(a.items.every((i) => i.skill === 'Comparing' && i.type === 'single_choice')).toBe(true);
    // Answering all that is there does not end the set.
    for (const q of a.items) expect((await reply(lucia, a, q, true)).completed).toBe(false);
    release();
    const full = await settled(lucia, a.id);
    expect(full.items).toHaveLength(8);
    expect(calls).toBe(2);
    expect(new Set(full.items.map((i) => i.prompt + JSON.stringify((i as { options?: string[] }).options ?? ''))).size).toBe(8);
    for (const [n, q] of full.items.slice(3).entries()) expect((await reply(lucia, full, q, true)).completed).toBe(n === 4);

    // Without the AI the set is completed with Treoo's own questions.
    down = true;
    await fresh(tomas, 'Comparatives');
    const own = await daily(tomas, live);
    const rest = await settled(tomas, own.id);
    expect(rest.items.length).toBe(rest.total);
    expect(rest.total).toBeGreaterThan(5);
    for (const [n, q] of rest.items.entries()) expect((await reply(tomas, rest, q, true)).completed).toBe(n === rest.total - 1);
    await live.close();
  });

  it('is private to each student', async () => {
    const s = await daily(sam);
    expect((await app.inject({ url: `/api/portal/practice/${s.id}`, ...lucia })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/api/portal/practice/daily', ...ana })).statusCode).toBe(403);
    const other = await daily(noah);
    expect(other.items.length).toBeGreaterThan(0);
    const rows = await db.select().from(practiceItem).where(and(eq(practiceItem.sessionId, other.id))).orderBy(asc(practiceItem.position));
    expect(new Set(rows.map((r) => r.academyId)).size).toBe(1);
  });
});
