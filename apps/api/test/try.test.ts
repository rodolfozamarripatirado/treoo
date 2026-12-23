import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMockAdapter } from '../src/ai/adapter.js';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { classAround, readTrial } from '../src/db/seed-trial.js';
import { DEMO_PASSWORD, IDS, seed } from '../src/db/seed.js';
import { loadEnv } from '../src/env.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const { db, pool } = createDb(DB_URL);
let app: FastifyInstance;
let closed: FastifyInstance;
type Who = string | null;
const call = async (method: 'GET' | 'POST' | 'PUT', url: string, who: Who = null, payload?: object) => {
  const r = await app.inject({ method, url: `/api${url}`, payload, headers: who ? { cookie: `treoo_sid=${who}` } : {} });
  return { status: r.statusCode, body: r.json(), sid: r.cookies.find((x) => x.name === 'treoo_sid')?.value ?? null };
};
const enter = async (role: string, name: string | null = null) => (await call('POST', '/try', null, { role, name, timezone: 'America/Mexico_City' })).sid!;

beforeAll(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  await seed(db);
  const make = (DEMO_TRY: string) => buildApp({ env: loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '1000', DEMO_TRY }), db, ai: createMockAdapter() });
  app = await make('true'); closed = await make('false');
});
afterAll(async () => { await app?.close(); await closed?.close(); await pool.end(); });

describe('trying Treoo without an account', () => {
  it('is off unless the installation allows it', async () => {
    expect((await closed.inject({ url: '/api/try' })).json()).toEqual({ enabled: false, trial: null });
    expect((await closed.inject({ method: 'POST', url: '/api/try', payload: { role: 'teacher' } })).statusCode).toBe(404);
  });

  it('recognises only its own addresses and always finds an hour for the class', () => {
    expect(readTrial('ana@abcdefghjkmn.try')).toEqual({ who: 'ana', code: 'abcdefghjkmn' });
    expect(readTrial('ana@northbridge.demo')).toBeNull();
    expect(classAround('UTC', new Date('2026-12-23T14:02:00Z'))).toEqual({ from: '14:15', to: '15:15' });
    expect(classAround('UTC', new Date('2026-12-23T23:58:00Z'))).toEqual({ from: '22:55', to: '23:55' });
  });

  it('gives each person a separate school, with a class today, and no password', async () => {
    const [a, b] = await Promise.all([enter('teacher', 'Marta'), enter('teacher')]);
    const [meA, meB] = [(await call('GET', '/auth/me', a)).body, (await call('GET', '/auth/me', b)).body];
    expect(meA.user.displayName).toBe('Marta');
    expect(meA.active.role).toBe('teacher');
    expect(meA.active.academyId).not.toBe(meB.active.academyId);
    expect(meA.memberships).toHaveLength(1);
    const mine = (await call('GET', '/groups', a)).body as { id: string }[];
    expect(mine.length).toBeGreaterThan(0);
    // Neither the other copy nor the shared demo can be reached.
    const theirs = (await call('GET', '/groups', b)).body as { id: string }[];
    for (const id of [theirs[0]!.id, IDS.groupB1]) expect((await call('GET', `/groups/${id}`, a)).status).toBe(404);
    expect((await call('POST', '/auth/login', null, { email: meA.user.email, password: '!' })).status).toBe(401);
    expect((await call('POST', '/auth/login', null, { email: meA.user.email, password: DEMO_PASSWORD })).status).toBe(401);
  });

  it('lets only the person who opened the school change side', async () => {
    const teacher = await enter('teacher');
    const { trial } = (await call('GET', '/try', teacher)).body;
    expect(trial.host).toBe(true);
    const guest = await call('POST', '/try/join', null, { code: trial.code, name: 'Pablo' });
    expect(guest.status).toBe(201);
    const pablo = (await call('GET', '/auth/me', guest.sid)).body;
    expect([pablo.user.displayName, pablo.active.role]).toEqual(['Pablo', 'student']);
    expect((await call('GET', '/try', guest.sid)).body.trial).toEqual({ host: false, code: null });
    expect((await call('POST', '/try/switch', guest.sid, { role: 'admin' })).status).toBe(403);
    expect((await call('POST', '/try/switch', null, { role: 'admin' })).status).toBe(403);

    const admin = await call('POST', '/try/switch', teacher, { role: 'admin' });
    expect((await call('GET', '/auth/me', admin.sid)).body.active.role).toBe('admin');
    expect((await call('GET', '/auth/me', teacher)).status).toBe(401);
  });

  it('makes every guest a new student with nothing answered yet and says when the class is full', async () => {
    const { trial } = (await call('GET', '/try', await enter('teacher'))).body;
    const all = await Promise.all(Array.from({ length: 9 }, (_, n) => n + 1).map((n) => call('POST', '/try/join', null, { code: trial.code, name: `Guest ${n}` })));
    expect(all.map((x) => x.status).sort()).toEqual([...Array(8).fill(201), 409]);
    const people = await Promise.all(all.filter((x) => x.sid).map(async (x) => (await call('GET', '/auth/me', x.sid)).body.user.id));
    expect(new Set(people).size).toBe(8);
    expect((await call('GET', '/portal/home', all.find((x) => x.sid)!.sid)).body).toMatchObject({ class: { canCheckIn: true, checkIn: null } });
    expect((await call('POST', '/try/join', null, { code: 'aaaaaaaaaaaa', name: null })).status).toBe(404);
  });
});

describe('practice after a class', () => {
  it('goes from the teacher to the student and back, once', async () => {
    const teacher = await enter('teacher');
    const { trial } = (await call('GET', '/try', teacher)).body;
    const cls = (await db.execute<{ id: string; other: string }>(sql`
      select s.id, (select x.id from treoo.class_session x where x.academy_id = s.academy_id and x.teacher_id <> s.teacher_id limit 1) as other
      from treoo.class_session s join treoo.app_user u on u.id = s.teacher_id
      where u.email = ${`ana@${trial.code}.try`} and s.topic = 'Past simple vs present perfect' and s.status = 'planned' and s.lesson_id is not null order by s.scheduled_on limit 1`)).rows[0]!;
    const { items } = (await call('POST', `/homework/${cls.id}/suggest`, teacher)).body as { items: { type: string; prompt: string; options?: string[]; answer?: number }[] };
    expect(items).toHaveLength(5);
    const body = { items: items.map((x) => ({ type: x.type, prompt: x.prompt, options: x.options, correctAnswer: x.answer, topic: null, points: 1 })) };
    expect((await call('POST', `/homework/${cls.id}`, teacher, body)).status).toBe(400); // not closed yet
    expect((await call('POST', `/sessions/${cls.id}/deliver`, teacher, { sharedNotes: null, privateNotes: null, shareBoard: false, shareMaterial: false })).status).toBe(200);
    const twice = await Promise.all([1, 2].map(() => call('POST', `/homework/${cls.id}`, teacher, body)));
    expect(twice.map((x) => x.status).sort()).toEqual([201, 409]);
    expect((await call('GET', `/homework/${cls.id}`, teacher)).body.sent).toBe(5);
    expect((await call('GET', `/homework/${cls.other}`, teacher)).status).toBe(403);
    expect((await call('GET', `/homework/${cls.id}`, await enter('teacher'))).status).toBe(404);

    const student = (await call('POST', '/try/switch', teacher, { role: 'student' })).sid;
    expect((await call('GET', `/homework/${cls.id}`, student)).status).toBe(403);
    const tasks = JSON.stringify((await call('GET', '/portal/assignments', student)).body);
    expect(tasks).toContain(items[4]!.prompt);
    expect(tasks).not.toContain('{{');
  });
});
