import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMockAdapter } from '../src/ai/adapter.js';
import { closeByWords } from '../src/ai/teacher-tasks.js';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { DEMO_PASSWORD, IDS, seed } from '../src/db/seed.js';
import { loadEnv } from '../src/env.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const env = loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '1000' });
const { db, pool } = createDb(DB_URL);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let app: FastifyInstance;
type Auth = { cookie: string };
let ana: Auth, alex: Auth, lucia: Auth, tomas: Auth, bruno: Auth;

const login = async (email: string): Promise<Auth> => {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEMO_PASSWORD } });
  expect(res.statusCode).toBe(200);
  return { cookie: `treoo_sid=${res.cookies.find((x) => x.name === 'treoo_sid')!.value}` };
};
const call = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, headers: Auth, payload?: object) => {
  const r = await app.inject({ method, url: `/api${url}`, headers, ...(payload ? { payload } : {}) });
  return { status: r.statusCode, headers: r.headers, body: r.headers['content-type']?.toString().includes('json') ? r.json() : r.rawPayload };
};
const photo = async (title: string) => {
  const b = 'treoo-test';
  const payload = Buffer.concat([Buffer.from(`--${b}\r\ncontent-disposition: form-data; name="title"\r\n\r\n${title}\r\n--${b}\r\ncontent-disposition: form-data; name="file"; filename="image.png"\r\ncontent-type: image/png\r\n\r\n`), PNG, Buffer.from(`\r\n--${b}--\r\n`)]);
  const r = await app.inject({ method: 'POST', url: '/api/materials', headers: { ...ana, 'content-type': `multipart/form-data; boundary=${b}` }, payload });
  expect(r.statusCode).toBe(201);
  return r.json().id as string;
};

beforeAll(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  await seed(db);
  app = await buildApp({ env: { ...env, UPLOAD_DIR: await mkdtemp(path.join(os.tmpdir(), 'treoo-library-')) }, db, ai: createMockAdapter() });
  [ana, alex, lucia, tomas, bruno] = await Promise.all(['ana@northbridge.demo', 'alex@northbridge.demo', 'lucia@northbridge.demo', 'tomas@northbridge.demo', 'bruno@westport.demo'].map(login)) as [Auth, Auth, Auth, Auth, Auth];
});
afterAll(async () => { await app?.close(); await pool.end(); });

describe('teacher library', () => {
  it('knows which groups already used a sheet in class', async () => {
    const { body } = await call('GET', '/library', ana);
    expect(body.find((m: { id: string }) => m.id === IDS.material).groups).toMatchObject([{ groupId: IDS.groupB1, shared: true }]);
  });

  it('gives a photo to a group, lets its students download it and takes it back', async () => {
    const id = await photo('Food / vocabulary (1)');
    expect((await call('GET', `/portal/materials/${id}/original`, lucia)).status).toBe(404);
    const given = await call('PUT', `/library/${id}/groups/${IDS.groupB1}`, ana, { shared: true });
    expect(given.body).toMatchObject({ isImage: true, text: null, groups: [{ groupId: IDS.groupB1, shared: true }] });
    const item = (await call('GET', '/portal/library', lucia)).body.find((m: { id: string }) => m.id === id);
    expect(item).toMatchObject({ title: 'Food / vocabulary (1)', isImage: true, hasOriginal: true, text: null, sessionId: null });
    expect(item).not.toHaveProperty('storageKey');
    const file = await call('GET', `/portal/materials/${id}/original?download=1`, lucia);
    expect(file.status).toBe(200);
    expect(file.headers['content-disposition']).toMatch(/^attachment; .*\.png$/);
    expect(Buffer.compare(file.body, PNG)).toBe(0);
    const back = await call('PUT', `/library/${id}/groups/${IDS.groupB1}`, ana, { shared: false });
    expect(back.body.groups).toMatchObject([{ shared: false }]);
    expect((await call('GET', `/portal/materials/${id}/original`, lucia)).status).toBe(404);
  });

  it('takes back a sheet that students also got through a class', async () => {
    expect((await call('GET', '/portal/library', lucia)).body.some((m: { id: string }) => m.id === IDS.material)).toBe(true);
    await call('PUT', `/library/${IDS.material}/groups/${IDS.groupB1}`, ana, { shared: false });
    expect((await call('GET', '/portal/library', lucia)).body.some((m: { id: string }) => m.id === IDS.material)).toBe(false);
    expect((await call('GET', `/library/${IDS.material}`, ana)).body.groups).toMatchObject([{ groupId: IDS.groupB1, shared: false }]);
  });

  it('is private to the teacher and only reaches their own groups', async () => {
    const id = await photo('Mine');
    expect((await call('GET', `/library/${id}`, alex)).status).toBe(404);
    expect((await call('GET', `/library/${id}`, bruno)).status).toBe(404);
    expect((await call('GET', '/library', lucia)).status).toBe(403);
    expect((await call('PUT', `/library/${id}/groups/${IDS.groupB2}`, ana, { shared: true })).status).toBe(403);
    expect((await call('PUT', `/library/${id}/groups/${IDS.groupWestport}`, ana, { shared: true })).status).toBe(404);
    await call('PUT', `/library/${id}/groups/${IDS.groupB1}`, ana, { shared: true });
    expect((await call('DELETE', `/library/${id}`, ana)).status).toBe(200);
    expect((await call('GET', '/library', ana)).body.some((m: { id: string }) => m.id === id)).toBe(false);
    expect((await call('GET', `/portal/materials/${id}/original`, lucia)).status).toBe(404);
  });
});

describe('goals with evidence', () => {
  const url = `/outcomes/session/${IDS.pastSession}`;
  const course = async (who: Auth) => (await call('GET', '/portal/outcomes', who)).body.courses.find((x: { groupId: string }) => x.groupId === IDS.groupB1);

  it('starts with nothing reached and no invented percentage without a course', async () => {
    expect(await course(lucia)).toMatchObject({ total: 8, reached: 0, practising: 0, notStarted: 8 });
    expect((await call('GET', '/portal/outcomes', lucia)).body.courses.find((x: { groupId: string }) => x.groupId === IDS.groupB2)).toMatchObject({ total: 0, goals: [] });
  });

  it('records who reached the goal of a class and reaches the student', async () => {
    const before = (await call('GET', url, ana)).body;
    expect(before.goal.title).toBe('Present Perfect');
    expect(before.students).toHaveLength(4);
    const records = [{ studentId: IDS.lucia, state: 'reached' }, { studentId: IDS.tomas, state: 'practising' }];
    expect((await call('PUT', url, ana, { records })).body).toEqual({ saved: 2 });
    expect((await call('PUT', url, ana, { records })).body).toEqual({ saved: 0 });
    const c = await course(lucia);
    expect(c).toMatchObject({ reached: 1, notStarted: 7 });
    expect(c.goals[0]).toMatchObject({ state: 'reached', evidence: 'Your teacher saw you do this in class.' });
    expect(c.goals[0].reachedOn).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(await course(tomas)).toMatchObject({ reached: 0, practising: 1 });
    expect((await call('GET', `/outcomes/group/${IDS.groupB1}`, ana)).body).toEqual({ total: 8, reached: { [IDS.lucia]: 1 } });
  });

  it('refuses students who did not come, other teachers and students', async () => {
    expect((await call('PUT', url, ana, { records: [{ studentId: IDS.mei, state: 'reached' }] })).status).toBe(400);
    expect((await call('PUT', url, ana, { records: [{ studentId: IDS.noah, state: 'reached' }] })).status).toBe(400);
    expect((await call('PUT', url, alex, { records: [] })).status).toBe(403);
    expect((await call('PUT', url, lucia, { records: [] })).status).toBe(403);
    expect((await call('PUT', `/outcomes/session/${IDS.todaySession}`, ana, { records: [{ studentId: IDS.lucia, state: 'reached' }] })).status).toBe(400);
  });

  it('needs a reason outside a class and keeps the history when a goal is taken back', async () => {
    const topicId = (await course(lucia)).goals[0].id;
    const put = (b: object) => call('PUT', `/outcomes/student/${IDS.lucia}`, ana, { groupId: IDS.groupB1, topicId, ...b });
    expect((await put({ state: 'not_started', evidence: ' ' })).status).toBe(400);
    expect((await put({ state: 'practising', evidence: 'Needed help in the test.' })).body.courses[0]).toMatchObject({ reached: 0, practising: 1 });
    const { rows } = await db.execute<{ n: number }>(sql`select count(*)::int as n from treoo.student_outcome where student_id = ${IDS.lucia}`);
    expect(rows[0]!.n).toBe(2);
    // Alex teaches Lucía in another group, but not this course.
    expect((await call('GET', `/outcomes/student/${IDS.lucia}`, alex)).body.courses.map((x: { groupId: string }) => x.groupId)).toEqual([IDS.groupB2]);
    expect((await call('GET', `/outcomes/student/${IDS.tomas}`, alex)).status).toBe(404);
  });

  it('understands who got it from the way the teacher tells the class', async () => {
    expect(closeByWords('Everyone got it except Tomás.')).toMatchObject({ allGotIt: true, notYet: ['Tomás'] });
    expect(closeByWords('Todos lo entendieron menos Lucía y Mei')).toMatchObject({ allGotIt: true, notYet: ['Lucía', 'Mei'] });
    expect(closeByWords('Sam can do it. Tomás still needs help.')).toMatchObject({ allGotIt: false, gotIt: ['Sam'], notYet: ['Tomás'] });
    const r = await call('POST', `/assistant/close/${IDS.todaySession}`, ana, { text: 'Mei was absent. Everyone got it except Tomás.' });
    expect([...r.body.gotIt].sort()).toEqual([IDS.sam, IDS.lucia].sort());
    expect(r.body.notYet).toEqual([IDS.tomas]);
  });
});
