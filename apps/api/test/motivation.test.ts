import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMockAdapter } from '../src/ai/adapter.js';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { practiceAnswer, practiceItem, practiceSession } from '../src/db/schema.js';
import { DEMO_PASSWORD, seed } from '../src/db/seed.js';
import { loadEnv } from '../src/env.js';
import { rhythm } from '../src/lib/motivation.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const { db, pool } = createDb(DB_URL);
let app: FastifyInstance;
type Auth = { headers: { cookie: string } };
const login = async (email: string): Promise<Auth> => {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEMO_PASSWORD } });
  return { headers: { cookie: `treoo_sid=${res.cookies.find((x) => x.name === 'treoo_sid')!.value}` } };
};
let sam: Auth, lucia: Auth, ana: Auth, noah: Auth, samId: string;
const mine = async (who: Auth) => (await app.inject({ url: '/api/portal/achievements', ...who })).json();
const has = async (id: string) => (await mine(sam)).achievements.find((a: { id: string }) => a.id === id);

/** Practice of one past day: some answers in a set, each one a mistake brought back. */
async function practise(daysAgo: number, answers: number, o: { daily?: boolean; score?: number } = {}) {
  const [{ academyId }] = (await db.execute<{ academyId: string }>(sql`select academy_id as "academyId" from treoo.membership where user_id = ${samId} limit 1`)).rows as [{ academyId: string }];
  const at = new Date(Date.now() - daysAgo * 86_400_000);
  const [s] = await db.insert(practiceSession).values({ academyId, studentId: samId, topic: 'Tenses', total: answers, status: o.daily ? 'completed' : 'active', dailyOn: o.daily ? at.toISOString().slice(0, 10) : null }).returning();
  for (let n = 0; n < answers; n++) {
    const [i] = await db.insert(practiceItem).values({ academyId, sessionId: s!.id, position: n, stage: 'b1_choice', cefr: 'B1', type: 'single_choice', skill: 'Tenses', prompt: `Q${n}`, options: ['a', 'b'], correctAnswer: 0, sourceKey: `item:${daysAgo}-${n}` }).returning();
    await db.insert(practiceAnswer).values({ academyId, sessionId: s!.id, itemId: i!.id, studentId: samId, answer: 0, score: o.score ?? 1, createdAt: at });
  }
}

beforeAll(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  await seed(db);
  await db.delete(practiceSession);
  const env = loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '1000', UPLOAD_DIR: await mkdtemp(path.join(os.tmpdir(), 'treoo-motivation-')) });
  app = await buildApp({ env, db, ai: createMockAdapter() });
  [sam, lucia, ana, noah] = await Promise.all(['sam@northbridge.demo', 'lucia@northbridge.demo', 'ana@northbridge.demo', 'noah@westport.demo'].map(login)) as [Auth, Auth, Auth, Auth];
  samId = (await db.execute<{ id: string }>(sql`select id from treoo.app_user where email = 'sam@northbridge.demo'`)).rows[0]!.id;
});
afterAll(async () => { await app?.close(); await pool.end(); });

describe('practice habit', () => {
  it('keeps a streak alive until the day ends, and counts the week from Monday', () => {
    // 2026-12-23 is a Wednesday.
    expect(rhythm(['2026-12-20', '2026-12-21', '2026-12-22'], '2026-12-23')).toMatchObject({ streak: 3, weekDays: 2 });
    expect(rhythm(['2026-12-20', '2026-12-21'], '2026-12-23')).toMatchObject({ streak: 0, weekDays: 1, lastOn: '2026-12-21' });
    expect(rhythm(['2026-12-31', '2027-01-01'], '2027-01-01')).toMatchObject({ streak: 2, weekDays: 2 });
    expect(rhythm([], '2026-12-23')).toMatchObject({ streak: 0, weekDays: 0, lastOn: null });
  });

  it('starts empty, and a couple of answers are not a day of practice', async () => {
    const a = await mine(sam);
    expect(a.rhythm).toMatchObject({ streak: 0, weekDays: 0, weekGoal: 3 });
    expect(a.achievements.find((x: { id: string }) => x.id === 'first')).toMatchObject({ have: 0, earnedOn: null });
    await practise(0, 2);
    expect((await mine(sam)).rhythm.streak).toBe(0);
  });

  it('earns each achievement on the day it happened and keeps it after a pause', async () => {
    await practise(10, 1, { daily: true });
    await practise(9, 5, { score: 0 });
    expect(await has('first')).toMatchObject({ earnedOn: expect.any(String) });
    expect(await has('row')).toMatchObject({ have: 2, need: 3, earnedOn: null });
    await practise(8, 5);
    const row = await has('row');
    expect(row.earnedOn).toBe((await mine(sam)).rhythm.lastOn);
    // 2 today, 1 and 5 on past days: wrong answers fix nothing.
    expect(await has('fixed')).toMatchObject({ have: 5, earnedOn: expect.any(String) });
    expect((await mine(sam)).rhythm.streak).toBe(0);
  });

  it('counts a course goal only when the teacher confirmed it', async () => {
    const before = await has('goal');
    const course = (await app.inject({ url: `/api/outcomes/student/${samId}`, ...ana })).json().courses.find((c: { total: number }) => c.total > 0);
    const goal = course.goals.find((g: { state: string }) => g.state !== 'reached');
    const r = await app.inject({ method: 'PUT', url: `/api/outcomes/student/${samId}`, payload: { groupId: course.groupId, topicId: goal.id, state: 'reached', evidence: 'Told a story in class.' }, ...ana });
    expect(r.statusCode, r.body).toBe(200);
    expect(before).toBeDefined();
    expect(await has('goal')).toMatchObject({ have: 1, earnedOn: expect.any(String) });
  });

  it('shows the teacher whether the student practises, and nobody else', async () => {
    await practise(0, 5);
    const p = (await app.inject({ url: `/api/students/${samId}`, ...ana })).json();
    expect(p.practice.rhythm).toMatchObject({ weekGoal: 3, streak: 1 });
    expect(p.practice.rhythm.weekDays).toBeGreaterThan(0);
    expect((await app.inject({ url: `/api/students/${samId}`, ...lucia })).statusCode).toBe(403);
    expect((await app.inject({ url: '/api/portal/achievements', ...ana })).statusCode).toBe(403);
    for (const other of [lucia, noah]) expect((await mine(other)).rhythm.streak).toBe(0);
    expect((await app.inject({ url: '/api/portal/home', ...sam })).json().rhythm.streak).toBe(1);
  });
});
