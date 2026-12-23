import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createManualAdapter, createMockAdapter, createOpenRouterAdapter } from '../src/ai/adapter.js';
import { readClassPlan, splitMinutes, type ClassPlan, type ClassPlanRequest } from '../src/ai/class-plan.js';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { DEMO_PASSWORD, IDS, seed } from '../src/db/seed.js';
import { loadEnv } from '../src/env.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const env = loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '1000' });
const { db, pool } = createDb(DB_URL);
let app: FastifyInstance;
let manual: FastifyInstance;

const login = async (email: string, a = app) => {
  const res = await a.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEMO_PASSWORD } });
  expect(res.statusCode).toBe(200);
  return { headers: { cookie: `treoo_sid=${res.cookies.find((x) => x.name === 'treoo_sid')!.value}` } };
};
const total = (p: ClassPlan) => p.steps.reduce((s, x) => s + x.minutes, 0);
const req: ClassPlanRequest = { topic: 'Past simple', goal: null, level: 'B1+', totalMinutes: 90, request: null, current: null };
const steps = (m: number[]) => m.map((minutes, i) => ({ title: `S${i}`, instructions: 'Do it', minutes }));

beforeAll(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  await seed(db);
  const UPLOAD_DIR = await mkdtemp(path.join(os.tmpdir(), 'treoo-plan-'));
  app = await buildApp({ env: { ...env, UPLOAD_DIR }, db, ai: createMockAdapter() });
  manual = await buildApp({ env: { ...env, UPLOAD_DIR }, db, ai: createManualAdapter() });
});
afterAll(async () => { await app?.close(); await manual?.close(); await pool.end(); });

describe('class plan', () => {
  it('splits any class length without losing minutes', () => {
    expect(splitMinutes(120)).toEqual([15, 20, 30, 40, 15]);
    for (const t of [30, 45, 50, 60, 75, 90, 120, 180]) {
      const m = splitMinutes(t);
      expect(m.reduce((a, b) => a + b, 0), String(t)).toBe(t);
      expect(Math.min(...m), String(t)).toBeGreaterThan(0);
    }
  });

  it('corrects minutes that do not add up and rejects any other shape', () => {
    const r = readClassPlan({ reply: 'ok', totalMinutes: 90, plan: { goalCheck: 'c', steps: steps([10, 15, 20, 20, 10]) } }, req);
    expect(r!.plan!.steps.map((s) => s.minutes)).toEqual([10, 15, 20, 35, 10]);
    expect(total(readClassPlan({ reply: 'ok', totalMinutes: 90, plan: { goalCheck: 'c', steps: steps([60, 60, 60, 10, 60]) } }, req)!.plan!)).toBe(90);
    expect(readClassPlan({ reply: 'ok', totalMinutes: 90, plan: { goalCheck: 'c', steps: steps([45, 45]) } }, req)).toBeNull();
    expect(readClassPlan({ reply: 'Nothing', totalMinutes: 90, plan: null }, req)).toBeNull();
    expect(readClassPlan({ reply: 'An answer', totalMinutes: 90, plan: null }, { ...req, request: 'Why?' })!.plan).toBeNull();
  });

  it('proposes five steps, changes them on request and never stores anything', async () => {
    const ana = await login('ana@northbridge.demo');
    const before = (await app.inject({ url: '/api/lessons', headers: ana.headers })).json().length;
    const ask = (payload: object) => app.inject({ method: 'POST', url: '/api/ai/class-plan', headers: ana.headers, payload: { topic: 'Past simple', goal: 'Talk about finished time', level: 'B1+', totalMinutes: 120, ...payload } });
    const first = (await ask({})).json();
    expect(first).toMatchObject({ origin: 'mock', totalMinutes: 120 });
    expect(first.plan.steps).toHaveLength(5);
    expect(total(first.plan)).toBe(120);
    const shorter = (await ask({ request: 'Solo tengo 90 minutos', current: first.plan })).json();
    expect(shorter.totalMinutes).toBe(90);
    expect(total(shorter.plan)).toBe(90);
    expect((await ask({ request: 'Tell me a joke', current: first.plan })).json().plan).toBeNull();
    expect((await app.inject({ url: '/api/lessons', headers: ana.headers })).json()).toHaveLength(before);
  });

  it('is only for teachers and says so when AI is off', async () => {
    const payload = { topic: 'Past simple', totalMinutes: 60 };
    const sam = await login('sam@northbridge.demo');
    expect((await app.inject({ method: 'POST', url: '/api/ai/class-plan', headers: sam.headers, payload })).statusCode).toBe(403);
    const ana = await login('ana@northbridge.demo', manual);
    const off = await manual.inject({ method: 'POST', url: '/api/ai/class-plan', headers: ana.headers, payload });
    expect(off.statusCode).toBe(503);
    expect(off.json().error.code).toBe('ai_unavailable');
  });

  it('keeps the goal check, the topic and a real AI origin when saved as a lesson', async () => {
    const ana = await login('ana@northbridge.demo');
    const topicId = (await app.inject({ url: `/api/curriculum/coverage?groupId=${IDS.groupB1}`, headers: ana.headers })).json().units[0].topics[1].id;
    const res = await app.inject({ method: 'POST', url: '/api/lessons', headers: ana.headers, payload: {
      title: 'Past simple vs present perfect', curriculumTopicId: topicId, aiOrigin: 'openrouter', status: 'ready',
      teacherGuide: { goalCheck: 'Two true sentences' }, activities: [{ kind: 'Start', title: 'Warm up', durationMinutes: 10 }],
    } });
    expect(res.statusCode, res.body).toBe(201);
    const saved = (await app.inject({ url: `/api/lessons/${res.json().id}`, headers: ana.headers })).json();
    expect(saved.teacherGuide.goalCheck).toBe('Two true sentences');
    const listed = (await app.inject({ url: '/api/lessons', headers: ana.headers })).json().find((l: { id: string }) => l.id === saved.id);
    expect(listed).toMatchObject({ curriculumTopicId: topicId, aiOrigin: 'openrouter' });
  });

  it('reads a class plan from OpenRouter', async () => {
    const answer = { reply: 'Listo', totalMinutes: 90, plan: { goalCheck: 'c', steps: steps([10, 15, 20, 35, 10]) } };
    let sent = '';
    const fake = (async (_u: unknown, init: RequestInit) => { sent = String(init.body); return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }), { status: 200 }); }) as typeof fetch;
    const ai = createOpenRouterAdapter(loadEnv({ NODE_ENV: 'test', OPENROUTER_API_KEY: 'test-key' }), fake);
    const r = await ai.planClass({ ...req, request: 'más conversación', current: answer.plan });
    expect(r).toMatchObject({ origin: 'openrouter', reply: 'Listo' });
    expect(sent).toContain('más conversación');
  });
});
