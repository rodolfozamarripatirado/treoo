import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMockAdapter } from '../src/ai/adapter.js';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { DEMO_PASSWORD, IDS, seed } from '../src/db/seed.js';
import { loadEnv } from '../src/env.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const env = loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '1000' });
const { db, pool } = createDb(DB_URL);
let app: FastifyInstance;
let ana: { cookie: string }, alex: { cookie: string }, lucia: { cookie: string }, mei: { cookie: string };
const login = async (email: string) => {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEMO_PASSWORD } });
  return { cookie: `treoo_sid=${res.cookies.find((x) => x.name === 'treoo_sid')!.value}` };
};
const call = async (method: 'GET' | 'PUT' | 'DELETE', url: string, headers: { cookie: string }, payload?: object) => {
  const r = await app.inject({ method, url: `/api${url}`, headers, ...(payload ? { payload } : {}) });
  return { status: r.statusCode, body: r.json() };
};

beforeAll(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  await seed(db);
  app = await buildApp({ env, db, ai: createMockAdapter() });
  [ana, alex, lucia, mei] = await Promise.all(['ana', 'alex', 'lucia', 'mei'].map((x) => login(`${x}@northbridge.demo`))) as [typeof ana, typeof ana, typeof ana, typeof ana];
});
afterAll(async () => { await app?.close(); await pool.end(); });

describe('catch-up plan', () => {
  let topicId = '';

  it('finds what a student missed, and nothing for who was there', async () => {
    const { body } = await call('GET', `/catch-up/${IDS.mei}`, ana);
    expect(body.groups).toHaveLength(1);
    expect(body.groups[0]).toMatchObject({ groupId: IDS.groupB1, isNew: true, plan: null, missed: [{ title: 'Present Perfect' }] });
    topicId = body.groups[0].missed[0].id;
    expect((await call('GET', `/catch-up/${IDS.lucia}`, ana)).body.groups[0]).toMatchObject({ isNew: false, missed: [] });
  });

  it('is sent by the teacher and followed by the student', async () => {
    expect((await call('GET', '/portal/catch-up', mei)).body).toEqual({ plans: [] });
    const saved = await call('PUT', `/catch-up/${IDS.mei}`, ana, { groupId: IDS.groupB1, topicIds: [topicId], perWeek: 2, note: 'You can do it!' });
    expect(saved.body.plan).toMatchObject({ note: 'You can do it!', items: [{ topicId, doneOn: null }] });
    const { plans } = (await call('GET', '/portal/catch-up', mei)).body;
    expect(plans[0].items[0]).toMatchObject({ title: 'Present Perfect', sessionId: IDS.pastSession });
    expect((await call('GET', '/portal/catch-up', lucia)).body).toEqual({ plans: [] });
    expect((await call('PUT', `/portal/catch-up/${topicId}`, lucia, { done: true })).status).toBe(404);
    expect((await call('PUT', `/portal/catch-up/${topicId}`, mei, { done: true })).status).toBe(200);
    expect((await call('GET', `/catch-up/${IDS.mei}`, ana)).body.groups[0].plan.items[0].doneOn).toMatch(/^\d{4}-/);
    // Changing the plan keeps what is already done.
    expect((await call('PUT', `/catch-up/${IDS.mei}`, ana, { groupId: IDS.groupB1, topicIds: [topicId], perWeek: 1 })).body.plan.items[0].doneOn).toMatch(/^\d{4}-/);
  });

  it('spreads the topics by week in the order of the course', async () => {
    const goals = (await call('GET', `/outcomes/student/${IDS.mei}`, ana)).body.courses[0].goals.slice(0, 3).map((g: { id: string }) => g.id);
    const { items } = (await call('PUT', `/catch-up/${IDS.mei}`, ana, { groupId: IDS.groupB1, topicIds: [...goals].reverse(), perWeek: 2 })).body.plan;
    expect(items.map((x: { topicId: string }) => x.topicId)).toEqual(goals);
    const days = items.map((x: { dueOn: string }) => Date.parse(x.dueOn) / 86_400_000);
    expect([days[1] - days[0], days[2] - days[0]]).toEqual([0, 7]);
  });

  it('counts a goal the teacher confirms as done', async () => {
    const goal = (await call('GET', `/outcomes/student/${IDS.mei}`, ana)).body.courses[0].goals[1];
    await call('PUT', `/outcomes/student/${IDS.mei}`, ana, { groupId: IDS.groupB1, topicId: goal.id, state: 'reached', evidence: 'Told me about her trip.' });
    expect((await call('GET', '/portal/catch-up', mei)).body.plans[0].items[1].doneOn).toMatch(/^\d{4}-/);
  });

  it('is only for the teacher of the group and stops when the teacher says so', async () => {
    const body = { groupId: IDS.groupB1, topicIds: [topicId], perWeek: 1 };
    expect((await call('GET', `/catch-up/${IDS.mei}`, alex)).status).toBe(404);
    expect((await call('PUT', `/catch-up/${IDS.mei}`, alex, body)).status).toBe(403);
    expect((await call('PUT', `/catch-up/${IDS.mei}`, mei, body)).status).toBe(403);
    expect((await call('PUT', `/catch-up/${IDS.noah}`, ana, body)).status).toBe(404);
    expect((await call('PUT', `/catch-up/${IDS.mei}`, ana, { ...body, topicIds: [IDS.lesson] })).status).toBe(400);
    expect((await call('DELETE', `/catch-up/${IDS.mei}?groupId=${IDS.groupB1}`, ana)).body.plan).toBeNull();
    expect((await call('GET', '/portal/catch-up', mei)).body).toEqual({ plans: [] });
  });
});
