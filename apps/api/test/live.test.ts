import { mkdtemp } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMockAdapter } from '../src/ai/adapter.js';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { classLive } from '../src/db/schema.js';
import { DEMO_PASSWORD, IDS, seed } from '../src/db/seed.js';
import { loadEnv } from '../src/env.js';
import { makeTeams } from '../src/routes/live.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const { db, pool } = createDb(DB_URL);
let app: FastifyInstance;
type Auth = { headers: { cookie: string } };
const login = async (email: string): Promise<Auth> => {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEMO_PASSWORD } });
  return { headers: { cookie: `treoo_sid=${res.cookies.find((x) => x.name === 'treoo_sid')!.value}` } };
};
let ana: Auth, sam: Auth, noah: Auth, alex: Auth;
const id = IDS.todaySession;
const board = (payload: object, who = ana) => app.inject({ method: 'POST', url: `/api/live/${id}/board`, payload, ...who });
const put = (what: string, payload: object, who = ana) => app.inject({ method: 'PUT', url: `/api/live/${id}/${what}`, payload, ...who });
const seen = async (who = sam, query = '') => (await app.inject({ url: `/api/portal/live${query}`, ...who })).json().live;
const stroke = (c = 0) => ({ id: randomUUID(), c, p: [10, 10, 500, 500] });

beforeAll(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  await seed(db);
  app = await buildApp({ env: loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '1000', UPLOAD_DIR: await mkdtemp(path.join(os.tmpdir(), 'treoo-live-')) }), db, ai: createMockAdapter() });
  [ana, sam, noah, alex] = await Promise.all(['ana@northbridge.demo', 'sam@northbridge.demo', 'noah@westport.demo', 'alex@northbridge.demo'].map(login)) as [Auth, Auth, Auth, Auth];
});
afterAll(async () => { await app?.close(); await pool.end(); });

describe('class tools', () => {
  it('shows students of the group what the teacher writes, and nobody else', async () => {
    expect(await seen()).toBeNull();
    const a = stroke(), word = { id: randomUUID(), c: 1, t: 'have been', y: 40 };
    expect((await board({ v: 0, add: [a, word] })).json()).toEqual({ v: 1 });
    expect((await seen()).board).toEqual({ v: 1, items: [a, word] });
    expect(await seen(noah)).toBeNull();
    // Another teacher of the same school, a student and another school cannot open or change it.
    expect((await board({ v: 1, add: [stroke()] }, alex)).statusCode).toBe(403);
    expect((await board({ v: 1, add: [stroke()] }, sam)).statusCode).toBe(403);
    expect((await app.inject({ url: `/api/live/${id}`, ...noah })).statusCode).toBeGreaterThanOrEqual(403);
  });

  it('sends the board again only when it changed, and repeating a change does nothing twice', async () => {
    const s = stroke(2);
    expect((await seen(sam, `?v=1&sessionId=${id}`)).board).toEqual({ v: 1 });
    await board({ v: 1, add: [s] });
    // A phone that missed a change gets the whole board back.
    const again = (await board({ v: 1, add: [s] })).json();
    expect(again.items).toHaveLength(3);
    await board({ v: 3, remove: [s.id] });
    expect((await seen()).board.items).toHaveLength(2);
  });

  it('two devices writing at the same time lose nothing', async () => {
    const list = Array.from({ length: 8 }, () => stroke());
    await Promise.all(list.map((s) => board({ v: 0, add: [s] })));
    const have = (await seen()).board.items.map((x: { id: string }) => x.id);
    expect(list.every((s) => have.includes(s.id))).toBe(true);
  });

  it('refuses drawings outside the board and boards that are too big', async () => {
    expect((await board({ v: 0, add: [{ id: randomUUID(), c: 0, p: [1, 2, 3] }] })).statusCode).toBe(400);
    expect((await board({ v: 0, add: [{ id: randomUUID(), c: 9, p: [1, 2] }] })).statusCode).toBe(400);
    expect((await board({ v: 0, add: [{ id: randomUUID(), c: 0, p: [1, 5000] }] })).statusCode).toBe(400);
    const full = await board({ v: 0, add: Array.from({ length: 795 }, () => stroke()) });
    expect(full.statusCode).toBe(400);
    expect(full.json().error.message).toMatch(/full/);
  });

  it('runs, pauses, extends and stops a timer', async () => {
    expect((await put('timer', { do: 'start', seconds: 60 })).json().timer).toMatchObject({ running: true });
    const t = (await seen()).timer;
    expect(t.running).toBe(true); expect(t.leftMs).toBeGreaterThan(55_000); expect(t.leftMs).toBeLessThanOrEqual(60_000);
    const paused = (await put('timer', { do: 'pause' })).json().timer;
    expect(paused.running).toBe(false);
    expect((await put('timer', { do: 'add' })).json().timer.leftMs).toBe(paused.leftMs + 60_000);
    expect((await put('timer', { do: 'resume' })).json().timer.running).toBe(true);
    await db.update(classLive).set({ timerEndsAt: new Date(Date.now() - 5000) }).where(eq(classLive.sessionId, id));
    expect((await seen()).timer).toEqual({ leftMs: 0, running: true });
    await db.update(classLive).set({ timerEndsAt: new Date(Date.now() - 90_000) }).where(eq(classLive.sessionId, id));
    expect((await seen()).timer).toBeNull();
    expect((await put('timer', { do: 'stop' })).json().timer).toBeNull();
    expect((await put('timer', { do: 'start', seconds: 60 }, sam)).statusCode).toBe(403);
  });

  it('pairs the students in class and tells each one only their partner', async () => {
    const { teams } = (await put('teams', { size: 2 })).json();
    expect(teams.every((t: string[]) => t.length >= 2)).toBe(true);
    const { team } = await seen();
    expect(team.length).toBeGreaterThan(0);
    expect(team).not.toContain('Sam');
    expect((await put('teams', { size: null })).json().teams).toBeNull();
    expect((await seen()).team).toBeNull();
    for (let n = 2; n < 14; n++) for (const size of [2, 3, 4]) {
      const made = makeTeams(Array.from({ length: n }, (_, i) => `${i}`), size);
      expect(made.flat().length).toBe(n);
      expect(Math.min(...made.map((t) => t.length))).toBeGreaterThanOrEqual(2);
    }
  });

  it('closes with the class', async () => {
    expect(await seen()).not.toBeNull();
    await app.inject({ method: 'POST', url: `/api/sessions/${id}/deliver`, payload: { sharedNotes: null, privateNotes: null }, ...ana });
    expect(await seen()).toBeNull();
    expect((await put('timer', { do: 'start', seconds: 60 })).statusCode).toBe(409);
    expect((await app.inject({ url: `/api/live/${id}`, ...ana })).json().open).toBe(false);
  });
});
