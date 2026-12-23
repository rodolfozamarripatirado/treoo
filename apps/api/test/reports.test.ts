import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMockAdapter } from '../src/ai/adapter.js';
import { intentByWords } from '../src/ai/teacher-tasks.js';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { DEMO_PASSWORD, IDS, seed } from '../src/db/seed.js';
import { loadEnv } from '../src/env.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const env = loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '1000' });
const { db, pool } = createDb(DB_URL);
let app: FastifyInstance;
const login = async (email: string) => {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEMO_PASSWORD } });
  return { cookie: `treoo_sid=${res.cookies.find((x) => x.name === 'treoo_sid')!.value}` };
};
const report = async (email: string, group: string, days = 14) => app.inject({ method: 'GET', url: `/api/reports/group/${group}?days=${days}`, headers: await login(email) });

beforeAll(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  await seed(db);
  app = await buildApp({ env, db, ai: createMockAdapter() });
});
afterAll(async () => { await app?.close(); await pool.end(); });

describe('school report', () => {
  it('writes itself from the classes already closed', async () => {
    const r = (await report('ana@northbridge.demo', IDS.groupB1)).json();
    expect(r).toMatchObject({ teacher: 'Ana Ruiz', group: { id: IDS.groupB1 }, course: { taught: 1, total: 8 } });
    const last = r.classes.find((c: { id: string }) => c.id === IDS.pastSession);
    expect(last).toMatchObject({ topic: 'Present Perfect', came: 3, taken: 4, homework: 4 });
    const of = (id: string) => r.students.find((s: { id: string }) => s.id === id);
    expect(of(IDS.lucia)).toMatchObject({ tasksDone: 2, tasks: 4, score: 100, goalsReached: 0, newGoals: [] });
    expect(of(IDS.mei).came).toBeLessThan(of(IDS.lucia).came);
    expect(of(IDS.tomas).tasksDone).toBe(2);
  });

  it('adds the goals confirmed in the period and never the private notes', async () => {
    await app.inject({ method: 'PUT', url: `/api/outcomes/session/${IDS.pastSession}`, headers: await login('ana@northbridge.demo'), payload: { records: [{ studentId: IDS.lucia, state: 'reached' }] } });
    const res = await report('ana@northbridge.demo', IDS.groupB1);
    expect(res.json().students.find((s: { id: string }) => s.id === IDS.lucia)).toMatchObject({ goalsReached: 1, newGoals: ['Present Perfect'] });
    expect(res.body).not.toContain('struggled');
    expect(res.body).not.toContain('irregular past participles');
  });

  it('leaves out classes outside the period', async () => {
    expect((await report('ana@northbridge.demo', IDS.groupB1, 1)).json().classes.some((c: { id: string }) => c.id === IDS.pastSession)).toBe(false);
  });

  it('is only for the teacher of the group and the school', async () => {
    expect((await report('alex@northbridge.demo', IDS.groupB1)).statusCode).toBe(403);
    expect((await report('lucia@northbridge.demo', IDS.groupB1)).statusCode).toBe(403);
    expect((await report('bruno@westport.demo', IDS.groupB1)).statusCode).toBe(404);
    expect((await report('olivia@northbridge.demo', IDS.groupB1)).statusCode).toBe(200);
  });

  it('is understood from the start page', () => {
    expect(intentByWords('Write the report for school').action).toBe('report');
    expect(intentByWords('Hazme el informe de mi grupo').action).toBe('report');
  });
});
