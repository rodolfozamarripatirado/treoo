import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AiUnavailableError, createMockAdapter, type AiAdapter } from '../src/ai/adapter.js';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { appUser, attendance, classQuiz, classSession, enrollment, exercise, lesson } from '../src/db/schema.js';
import { DEMO_PASSWORD, IDS, seed } from '../src/db/seed.js';
import { loadEnv } from '../src/env.js';
import { quizResult } from '../src/lib/class-quiz.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const env = loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '1000' });
const { db, pool } = createDb(DB_URL);
let app: FastifyInstance, offline: FastifyInstance;
type Who = { cookie: string };
const login = async (name: string): Promise<Who> => {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: name, password: DEMO_PASSWORD } });
  return { cookie: `treoo_sid=${res.cookies.find((x) => x.name === 'treoo_sid')!.value}` };
};
const get = (url: string, headers: Who, a = app) => a.inject({ url: `/api${url}`, headers });
const post = (url: string, headers: Who, payload: object = {}, a = app) => a.inject({ method: 'POST', url: `/api${url}`, headers, payload });
let ana: Who, sam: Who, lucia: Who, noah: Who;
let academyId = '';
/** A class of Ana's group with no lesson, so each test decides what it has. */
const newClass = async (v: Partial<typeof classSession.$inferInsert> = {}) => (await db.insert(classSession).values({ academyId, groupId: IDS.groupB1, teacherId: IDS.ana, scheduledOn: '2026-12-23', topic: 'Present perfect', ...v }).returning())[0]!.id;
const stored = async (id: string) => (await db.select().from(classQuiz).where(eq(classQuiz.id, id)))[0]!;

beforeAll(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  await seed(db);
  const mock = createMockAdapter();
  const down: AiAdapter = { ...mock, generatePractice: async () => { throw new AiUnavailableError('The AI is resting.'); } };
  app = await buildApp({ env, db, ai: mock });
  offline = await buildApp({ env, db, ai: down });
  [ana, sam, lucia, noah] = await Promise.all(['ana@northbridge.demo', 'sam@northbridge.demo', 'lucia@northbridge.demo', 'noah@westport.demo'].map(login)) as [Who, Who, Who, Who];
  academyId = (await get('/auth/me', ana)).json().active.academyId;
});
afterAll(async () => { await app?.close(); await offline?.close(); await pool.end(); });

describe('class quiz', () => {
  it('plays five questions from start to result, and keeps each answer private', async () => {
    const id = await newClass();
    expect((await get(`/sessions/${id}/quiz`, ana)).json()).toEqual({ quiz: null });
    expect((await get('/portal/quiz', sam)).json()).toEqual({ id: null });
    // Two taps at once start one game.
    const [a, b] = (await Promise.all([post(`/sessions/${id}/quiz`, ana), post(`/sessions/${id}/quiz`, ana)])).map((r) => r.json().quiz);
    expect(a).toMatchObject({ id: b.id, total: 5, position: 0, phase: 'question', answered: 0 });
    expect(a.reveal).toBeUndefined();
    expect((await get('/portal/quiz', sam)).json()).toEqual({ id: a.id });
    const { questions } = await stored(a.id);
    expect(new Set(questions.map((q) => q.prompt + q.options.join())).size).toBe(5);

    for (let position = 0; position < 5; position++) {
      const { answer, options } = questions[position]!;
      const seen = (await get(`/portal/quiz/${a.id}`, sam)).json();
      expect(seen).toMatchObject({ position, phase: 'question', choice: null });
      expect(JSON.stringify(seen)).not.toMatch(/answer|explanation/);
      const wrong = (answer + 1) % options.length;
      // Sam changes his mind in time; Lucía only knows the first two.
      expect((await post(`/portal/quiz/${a.id}/answer`, sam, { position, choice: wrong })).statusCode).toBe(200);
      expect((await post(`/portal/quiz/${a.id}/answer`, sam, { position, choice: answer })).statusCode).toBe(200);
      expect((await post(`/portal/quiz/${a.id}/answer`, lucia, { position, choice: position < 2 ? answer : wrong })).statusCode).toBe(200);
      expect((await post(`/portal/quiz/${a.id}/answer`, sam, { position, choice: 99 })).statusCode).toBe(404);
      expect((await get(`/sessions/${id}/quiz`, ana)).json().quiz).toMatchObject({ answered: 2 });

      const at = { quizId: a.id, position, phase: 'question' };
      const shown = (await post(`/sessions/${id}/quiz/next`, ana, at)).json().quiz;
      expect(shown).toMatchObject({ phase: 'answer', reveal: { answer } });
      expect(shown.reveal.counts[answer]).toBe(position < 2 ? 2 : 1);
      // The same tap twice stays on the answer, and it is too late to change.
      expect((await post(`/sessions/${id}/quiz/next`, ana, at)).json().quiz).toMatchObject({ position, phase: 'answer' });
      expect((await post(`/portal/quiz/${a.id}/answer`, lucia, { position, choice: answer })).statusCode).toBe(409);
      const mine = (await get(`/portal/quiz/${a.id}`, lucia)).json();
      expect(mine).toMatchObject({ phase: 'answer', reveal: { answer }, choice: position < 2 ? answer : wrong });
      expect(JSON.stringify(mine)).not.toMatch(/counts|Sam|students/);
      await post(`/sessions/${id}/quiz/next`, ana, { ...at, phase: 'answer' });
    }

    const { result } = (await get(`/sessions/${id}/quiz`, ana)).json().quiz;
    expect(result.known).toHaveLength(2);
    expect(result.review).toHaveLength(3);
    expect(result.review[0]).toMatchObject({ right: 1, answered: 2 });
    expect(result.students.map((s: { right: number }) => s.right).sort()).toEqual([2, 5]);
    expect((await get(`/portal/quiz/${a.id}`, lucia)).json()).toEqual({ id: a.id, position: 4, phase: 'done', total: 5, result: { answered: 5, right: 2 } });
    expect((await get('/portal/quiz', sam)).json()).toEqual({ id: null });

    // A second game brings other questions.
    const again = await stored((await post(`/sessions/${id}/quiz`, ana)).json().quiz.id);
    const old = new Set(questions.map((q) => q.prompt + q.options.join()));
    expect(again.questions.some((q) => old.has(q.prompt + q.options.join()))).toBe(false);
    await post(`/sessions/${id}/quiz/next`, ana, { quizId: again.id, position: 0, phase: 'question', stop: true });
    expect((await get(`/sessions/${id}/quiz`, ana)).json().quiz).toMatchObject({ phase: 'done', result: { known: [], review: [], students: [] } });
  });

  it('uses the exercises of the lesson first, and works with them alone when the AI is down', async () => {
    const [l] = await db.insert(lesson).values({ academyId, ownerId: IDS.ana, title: 'Travel' }).returning();
    await db.insert(exercise).values([
      { type: 'true_false' as const, prompt: 'A return ticket is for one way.', correctAnswer: false },
      { type: 'single_choice' as const, prompt: 'Turn left ___ the lights.', options: ['in', 'at'], correctAnswer: 1 },
      { type: 'short_answer' as const, prompt: 'Describe a trip.', correctAnswer: null },
    ].map((e) => ({ ...e, academyId, ownerId: IDS.ana, lessonId: l!.id })));
    const q = await stored((await post(`/sessions/${await newClass({ lessonId: l!.id })}/quiz`, ana)).json().quiz.id);
    expect(q.questions).toHaveLength(5);
    // Their right answers survive the new order.
    const own = q.questions.filter((x) => /return ticket|the lights/.test(x.prompt));
    expect(own.map((x) => x.options[x.answer]).sort()).toEqual(['False', 'at']);
    expect((await post(`/sessions/${await newClass({ lessonId: l!.id })}/quiz`, ana, {}, offline)).json().quiz.total).toBe(2);
    expect((await post(`/sessions/${await newClass()}/quiz`, ana, {}, offline)).statusCode).toBe(503);
  });

  it('is only for the students of that group and its teacher', async () => {
    await db.update(classQuiz).set({ phase: 'done' });
    const id = await newClass();
    const quiz = (await post(`/sessions/${id}/quiz`, ana)).json().quiz.id;
    // Same school, another group.
    const [me] = await db.select({ id: appUser.id }).from(appUser).where(eq(appUser.email, 'lucia@northbridge.demo'));
    const was = await db.delete(enrollment).where(and(eq(enrollment.studentId, me!.id), eq(enrollment.groupId, IDS.groupB1))).returning();
    for (const who of [lucia, noah]) {
      expect((await get('/portal/quiz', who)).json()).toEqual({ id: null });
      expect((await get(`/portal/quiz/${quiz}`, who)).statusCode).toBe(404);
      expect((await post(`/portal/quiz/${quiz}/answer`, who, { position: 0, choice: 0 })).statusCode).toBe(404);
    }
    await db.insert(enrollment).values(was);
    expect((await get(`/sessions/${id}/quiz`, sam)).statusCode).toBe(403);
    expect((await post(`/sessions/${id}/quiz`, sam)).statusCode).toBe(403);
    // Someone marked as away is not called.
    await db.insert(attendance).values({ academyId, sessionId: id, studentId: me!.id, status: 'absent' });
    expect((await get('/portal/quiz', lucia)).json()).toEqual({ id: null });
    expect((await get('/portal/quiz', sam)).json()).toEqual({ id: quiz });
    // Nor is anyone once the class is closed.
    await db.update(classSession).set({ status: 'delivered' }).where(eq(classSession.id, id));
    expect((await get('/portal/quiz', sam)).json()).toEqual({ id: null });
    expect((await post(`/sessions/${await newClass({ status: 'delivered' })}/quiz`, ana)).statusCode).toBe(409);
  });

  it('puts what fewest people knew first', () => {
    const q = (skill: string) => ({ skill, prompt: skill, options: ['a', 'b'], answer: 0, explanation: null });
    const r = quizResult([q('one'), q('two'), q('three'), q('not asked')], [[0, 0], [0, 1], [1, 1], [1, 1], [2, 0], [2, 0]].map(([position, choice]) => ({ position: position!, choice: choice! })));
    expect(r.known.map((x) => x.skill)).toEqual(['three']);
    expect(r.review.map((x) => x.skill)).toEqual(['two', 'one']);
  });
});
