import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createMockAdapter } from '../src/ai/adapter.js';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { DEMO_PASSWORD, IDS, seed } from '../src/db/seed.js';
import { loadEnv } from '../src/env.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const { db, pool } = createDb(DB_URL);
let app: FastifyInstance;
const login = async (email: string) => {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEMO_PASSWORD } });
  return { headers: { cookie: `treoo_sid=${res.cookies.find((x) => x.name === 'treoo_sid')!.value}` } };
};
const rate = async (email: string, payload: object, id = IDS.pastSession) =>
  app.inject({ method: 'PUT', url: `/api/teacher-feedback/${id}`, payload, ...(await login(email)) });

beforeAll(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  await seed(db);
  app = await buildApp({ env: loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '1000' }), db, ai: createMockAdapter() });
});
afterAll(async () => { await app?.close(); await pool.end(); });

it('offers the latest class attended and lets the student change the opinion the same day only', async () => {
  const sam = await login('sam@northbridge.demo');
  const before = (await app.inject({ url: '/api/teacher-feedback', ...sam })).json();
  expect(before.pending).toMatchObject({ sessionId: IDS.pastSession, teacherName: 'Ana Ruiz', canEdit: true });
  expect(before.recent.every((r: { sessionId: string }) => r.sessionId !== IDS.todaySession)).toBe(true); // not taught yet
  expect((await rate('sam@northbridge.demo', { rating: 6 })).statusCode).toBe(400);
  expect((await rate('sam@northbridge.demo', { rating: 5, comment: 'Great class' })).statusCode).toBe(200);
  expect((await rate('sam@northbridge.demo', { rating: 4, comment: 'Good class' })).statusCode).toBe(200);
  await db.execute(sql`update treoo.teacher_feedback set created_at = now() - interval '2 days'`);
  expect((await rate('sam@northbridge.demo', { rating: 1 })).statusCode).toBe(409);
});

it('rejects classes the student missed, does not attend or cannot see', async () => {
  expect((await rate('mei@northbridge.demo', { rating: 1 })).statusCode).toBe(404); // absent
  expect((await rate('noah@westport.demo', { rating: 1 })).statusCode).toBe(404); // another academy
  expect((await rate('sam@northbridge.demo', { rating: 1 }, IDS.todaySession)).statusCode).toBe(404); // not taught
  expect((await rate('ana@northbridge.demo', { rating: 5 })).statusCode).toBe(403);
});

it('keeps opinions hidden until three students answered and never names them', async () => {
  const ana = await login('ana@northbridge.demo');
  const read = async () => (await app.inject({ url: '/api/teacher-feedback/about-me', ...ana })).json().feedback;
  await rate('lucia@northbridge.demo', { rating: 5 });
  expect(await read()).toMatchObject({ students: 2, average: null, distribution: null, comments: [] });
  await rate('tomas@northbridge.demo', { rating: 3, comment: 'A bit fast' });
  const done = await read();
  expect(done).toMatchObject({ students: 3, average: 4, distribution: [0, 0, 1, 1, 1], comments: ['A bit fast', 'Good class'] });
  expect(JSON.stringify(done)).not.toMatch(/Sam|Lucía|Tomás|30000000/);
});
