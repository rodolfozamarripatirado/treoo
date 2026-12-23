import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createManualAdapter, createMockAdapter, createOpenRouterAdapter } from '../src/ai/adapter.js';
import { closeByWords, intentByWords, intentTask, matchStudent } from '../src/ai/teacher-tasks.js';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { DEMO_PASSWORD, seed } from '../src/db/seed.js';
import { loadEnv } from '../src/env.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const env = loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '1000' });
const { db, pool } = createDb(DB_URL);
let app: FastifyInstance;
let manual: FastifyInstance;
let ana: { cookie: string };

const login = async (email: string) => {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEMO_PASSWORD } });
  expect(res.statusCode).toBe(200);
  return { cookie: `treoo_sid=${res.cookies.find((x) => x.name === 'treoo_sid')!.value}` };
};
const ask = async (text: string, a = app) => (await a.inject({ method: 'POST', url: '/api/assistant/ask', headers: ana, payload: { text } })).json();

beforeAll(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  await seed(db);
  const UPLOAD_DIR = await mkdtemp(path.join(os.tmpdir(), 'treoo-assistant-'));
  app = await buildApp({ env: { ...env, UPLOAD_DIR }, db, ai: createMockAdapter() });
  manual = await buildApp({ env: { ...env, UPLOAD_DIR }, db, ai: createManualAdapter() });
  ana = await login('ana@northbridge.demo');
});
afterAll(async () => { await app?.close(); await manual?.close(); await pool.end(); });

describe('teacher assistant', () => {
  it('recognises requests in English and Spanish', () => {
    const cases: [string, string][] = [
      ['Plan a speaking class', 'plan'], ['Prepárame una clase para que hablen más', 'plan'], ['Quiero empezar la clase', 'teach'], ['Take attendance', 'teach'],
      ['Califica lo pendiente', 'mark'], ['How is Mei?', 'student'], ['¿Cómo va Lucía?', 'student'], ['Mei was absent today', 'close'], ['Hoy vimos comida y faltó Mei', 'close'], ['Book a flight', 'other'],
    ];
    for (const [text, action] of cases) expect(intentByWords(text).action, text).toBe(action);
    expect(intentByWords('Plan a class about food for tomorrow').topic).toBe('food');
    expect(intentByWords('Plan my class on Monday').topic).toBeNull();
  });

  it('separates who was absent from who was late', () => {
    expect(closeByWords('Mei was absent and Tomás came late. We didn’t finish the interviews. Homework: page 12.'))
      .toMatchObject({ absent: ['Mei'], late: ['Tomás'], nextTime: 'We didn’t finish the interviews.', forStudents: 'Homework: page 12.' });
    expect(closeByWords('Hoy vimos comida. Faltaron Mei y Lucía.')).toMatchObject({ absent: ['Mei', 'Lucía'], late: [] });
  });

  it('only matches a name that fits one student', () => {
    const roster = [{ displayName: 'Ana Ruiz' }, { displayName: 'Ana Costa' }, { displayName: 'Tomás Silva' }];
    expect(matchStudent('ana', roster)).toBeNull();
    expect(matchStudent('Ana Costa', roster)).toBe(roster[1]);
    expect(matchStudent('tomas', roster)).toBe(roster[2]);
    expect(matchStudent('To', roster)).toBeNull();
  });

  it('answers with a place to go, with or without AI', async () => {
    const plan = await ask('Prepárame una clase');
    expect(plan.to).toMatch(/^\/plan\?/);
    expect(plan.origin).toBe('mock');
    expect(await ask('Plan a class about food', manual)).toMatchObject({ origin: null, to: expect.stringContaining('about=food') });
    expect((await ask('Book a flight')).to).toBeNull();
    expect((await ask('No entiendo')).reply).toMatch(/^Puedo/);
  });

  it('closes the class of today even when it was taught before its time', async () => {
    await db.execute(sql`update treoo.class_session s set status = 'delivered' from treoo.student_group g, treoo.app_user t
      where g.id = s.group_id and t.id = g.teacher_id and t.email = 'ana@northbridge.demo' and s.status = 'planned' and s.scheduled_on < current_date`);
    const s = (await db.execute<{ id: string }>(sql`update treoo.class_session set scheduled_on = (now() at time zone a.timezone)::date, start_time = '23:58', end_time = '23:59'
      from treoo.academy a where a.id = class_session.academy_id and class_session.id = (select s.id from treoo.class_session s join treoo.student_group g on g.id = s.group_id
      join treoo.app_user t on t.id = g.teacher_id where t.email = 'ana@northbridge.demo' and s.status = 'planned' order by s.scheduled_on limit 1) returning class_session.id`)).rows[0]!;
    expect((await ask('Mei was absent today')).to).toBe(`/classes/${s.id}/close`);
  });

  it('never reaches students of other teachers and refuses students', async () => {
    const other = (await db.execute<{ name: string }>(sql`select u.display_name as name from treoo.membership m join treoo.app_user u on u.id = m.user_id
      where m.role = 'student' and not exists (select 1 from treoo.enrollment e join treoo.student_group g on g.id = e.group_id join treoo.app_user t on t.id = g.teacher_id
      where e.student_id = u.id and t.email = 'ana@northbridge.demo') limit 1`)).rows[0];
    if (other) expect((await ask(`How is ${other.name}?`)).to).toBe('/students');
    const lucia = await login('lucia@northbridge.demo');
    for (const [method, url] of [['POST', '/api/assistant/ask'], ['GET', '/api/assistant/marking']] as const) {
      expect((await app.inject({ method, url, headers: lucia, ...(method === 'POST' ? { payload: { text: 'hi' } } : {}) })).statusCode).toBe(403);
    }
  });

  it('drafts the close of a class without saving, and offers it for the next plan once saved', async () => {
    const s = (await db.execute<{ id: string; groupId: string; student: string; name: string }>(sql`select s.id, s.group_id as "groupId", u.id as student, u.display_name as name
      from treoo.class_session s join treoo.student_group g on g.id = s.group_id join treoo.app_user t on t.id = g.teacher_id
      join treoo.enrollment e on e.group_id = g.id join treoo.app_user u on u.id = e.student_id
      where t.email = 'ana@northbridge.demo' and s.status = 'planned' order by s.scheduled_on desc limit 1`)).rows[0]!;
    const url = `/api/assistant/close/${s.id}`;
    const r = await app.inject({ method: 'POST', url, headers: ana, payload: { text: `${s.name.split(' ')[0]} was absent. Zelda was absent. We didn't finish the interviews.` } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ attendance: { [s.student]: 'absent' }, unknown: ['Zelda'], nextTime: "We didn't finish the interviews.", origin: 'mock' });
    expect((await db.execute(sql`select 1 from treoo.attendance where session_id = ${s.id}`)).rows).toHaveLength(0);
    expect((await manual.inject({ method: 'POST', url, headers: ana, payload: { text: 'x' } })).statusCode).toBe(503);
    await app.inject({ method: 'POST', url: `/api/sessions/${s.id}/deliver`, headers: ana, payload: { privateNotes: 'Good.\nNext time: interviews' } });
    const last = await app.inject({ method: 'GET', url: `/api/assistant/last-class?groupId=${s.groupId}`, headers: ana });
    expect(last.json().last).toMatchObject({ id: s.id, privateNotes: 'Good.\nNext time: interviews' });
  });

  it('suggests a mark the student cannot see until the teacher saves it', async () => {
    const find = () => app.inject({ method: 'GET', url: '/api/assistant/marking', headers: ana }).then((r) => r.json().items as { id: string; points: number }[]);
    const items = await find();
    expect(items.length).toBeGreaterThan(0);
    const it0 = items[0]!;
    const r = (await app.inject({ method: 'POST', url: `/api/assistant/marking/${it0.id}`, headers: ana })).json();
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(r.score).toBeLessThanOrEqual(it0.points);
    expect(r.comment).toBeTruthy();
    expect((await find()).length).toBe(items.length);
    await app.inject({ method: 'PUT', url: `/api/attempts/${it0.id}/review`, headers: ana, payload: { teacherScore: r.score, feedback: r.comment } });
    expect((await find()).length).toBe(items.length - 1);
  });

  it('rejects a model answer with the wrong shape', async () => {
    const reply = (content: string) => (async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 })) as unknown as typeof fetch;
    const real = loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'openrouter', OPENROUTER_API_KEY: 'test' });
    const good = createOpenRouterAdapter(real, reply('{"action":"mark","topic":null,"student":null,"reply":null}'));
    expect(await good.runTask(intentTask('mark'))).toMatchObject({ result: { action: 'mark' }, origin: 'openrouter' });
    await expect(createOpenRouterAdapter(real, reply('{"action":"delete"}')).runTask(intentTask('x'))).rejects.toThrow(/expected shape/);
  });
});
