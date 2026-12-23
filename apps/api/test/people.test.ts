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
const { db, pool } = createDb(DB_URL);
let app: FastifyInstance;
let olivia: string, ana: string;
const NEW_PASSWORD = 'a-long-password';
const call = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, sid: string | null = olivia, payload?: object) => {
  const r = await app.inject({ method, url: `/api${url}`, payload, headers: sid ? { cookie: `treoo_sid=${sid}` } : {} });
  return { status: r.statusCode, body: r.json(), sid: r.cookies.find((x) => x.name === 'treoo_sid')?.value ?? '' };
};
const login = (email: string, password = DEMO_PASSWORD) => call('POST', '/auth/login', null, { email, password });
const add = async (name: string, role: string) => (await call('POST', '/people', olivia, { displayName: name, email: `${name.toLowerCase()}@northbridge.demo`, role, password: NEW_PASSWORD })).body.id as string;
const names = async (url: string) => (await call('GET', url)).body.map((p: { displayName: string }) => p.displayName);
const count = async (table: string, col: string, id: string) =>
  (await db.execute<{ n: number }>(sql`select count(*)::int as n from ${sql.raw(`treoo.${table}`)} where ${sql.raw(col)} = ${id}`)).rows[0]!.n;

beforeAll(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  await seed(db);
  app = await buildApp({ env: loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '1000', DEMO_TRY: 'true' }), db, ai: createMockAdapter() });
  olivia = (await login('olivia@northbridge.demo')).sid;
  ana = (await login('ana@northbridge.demo')).sid;
});
afterAll(async () => { await app?.close(); await pool.end(); });

describe('removing a person', () => {
  it('only an admin can remove, correct or bring back, and only in their own school', async () => {
    for (const [m, url] of [['GET', '/people/former'], ['PUT', `/people/${IDS.sam}`], ['DELETE', `/people/${IDS.sam}`], ['POST', `/people/${IDS.sam}/restore`]] as const) {
      expect((await call(m, url, ana, m === 'GET' ? undefined : {})).status).toBe(403);
    }
    expect((await call('DELETE', `/people/${IDS.bruno}`)).status).toBe(404);
    expect((await call('PUT', `/people/${IDS.bruno}`, olivia, { displayName: 'X', email: 'x@x.com' })).status).toBe(404);
    expect((await call('POST', `/people/${IDS.bruno}/restore`)).status).toBe(404);
  });

  it('a student loses access and comes back with history and groups', async () => {
    const sam = (await login('sam@northbridge.demo')).sid;
    const before = { groups: await count('enrollment', 'student_id', IDS.sam), attendance: await count('attendance', 'student_id', IDS.sam), attempts: await count('attempt', 'student_id', IDS.sam), notes: await count('student_note', 'student_id', IDS.sam) };
    expect(before.groups).toBeGreaterThan(0);
    expect((await call('DELETE', `/people/${IDS.sam}`)).status).toBe(200);
    expect((await call('GET', '/groups', sam)).status).toBe(401);
    expect((await call('GET', '/auth/me', (await login('sam@northbridge.demo')).sid)).body.active).toBeNull();
    expect((await call('GET', '/people')).body.some((p: { id: string }) => p.id === IDS.sam)).toBe(false);
    expect((await call('GET', '/people/former')).body).toMatchObject([{ id: IDS.sam, role: 'student' }]);
    expect(await count('enrollment', 'student_id', IDS.sam)).toBe(0);
    expect(await count('attendance', 'student_id', IDS.sam)).toBe(before.attendance);
    expect(await count('attempt', 'student_id', IDS.sam)).toBe(before.attempts);
    expect(await count('student_note', 'student_id', IDS.sam)).toBe(before.notes);

    expect((await call('POST', `/people/${IDS.sam}/restore`)).status).toBe(200);
    expect((await call('GET', '/people/former')).body).toEqual([]);
    expect(await count('enrollment', 'student_id', IDS.sam)).toBe(before.groups);
    expect((await call('GET', '/auth/me', (await login('sam@northbridge.demo')).sid)).body.active).toMatchObject({ role: 'student' });
    expect((await call('POST', `/people/${IDS.sam}/restore`)).status).toBe(404);
  });

  it('a teacher hands over the groups first, and is still paid afterwards', async () => {
    const busy = await call('DELETE', `/people/${IDS.ana}`);
    expect(busy.status).toBe(409);
    expect(busy.body.error?.message ?? busy.body.message).toContain('still teaches');
    const tom = await add('Tomasz', 'teacher');
    const month = new Date().toISOString().slice(0, 7);
    await call('POST', `/staff/teachers/${tom}/rates`, olivia, { unit: 'hour', amountCents: 2000, effectiveFrom: `${month}-01` });
    await call('POST', '/staff/work-entries', olivia, { teacherId: tom, workedOn: `${month}-01`, minutes: 90, description: 'Placement tests' });
    expect((await call('DELETE', `/people/${tom}`)).status).toBe(200);
    expect((await call('GET', '/staff/teachers')).body.some((t: { id: string }) => t.id === tom)).toBe(false);
    expect((await call('POST', '/staff/payroll/adjustments', olivia, { teacherId: tom, month, label: 'Holiday owed', amountCents: 500 })).status).toBe(201);
    expect((await call('GET', `/staff/payroll?month=${month}`)).body.lines.find((l: { teacherId: string }) => l.teacherId === tom)).toMatchObject({ totalCents: 3500 });
    expect((await call('POST', `/people/${tom}/restore`)).status).toBe(200);
    expect((await call('GET', `/staff/payroll?month=${month}`)).body.lines.filter((l: { teacherId: string }) => l.teacherId === tom)).toMatchObject([{ totalCents: 3500 }]);
  });

  it('nobody removes themselves, so a school always keeps an admin', async () => {
    expect((await call('DELETE', `/people/${IDS.admin}`)).status).toBe(400);
    const eva = await add('Eva', 'admin');
    const evaSid = (await login('eva@northbridge.demo', NEW_PASSWORD)).sid;
    const both = await Promise.all([call('DELETE', `/people/${eva}`), call('DELETE', `/people/${IDS.admin}`, evaSid)]);
    expect(both.filter((r) => r.status === 200)).toHaveLength(1);
    if (both[1]!.status === 200) { await call('POST', `/people/${IDS.admin}/restore`, evaSid); olivia = (await login('olivia@northbridge.demo')).sid; }
  });
});

describe('correcting a name or an email', () => {
  it('the person signs in with the new email and the same password', async () => {
    const id = await add('Marai', 'student');
    expect((await call('PUT', `/people/${id}`, olivia, { displayName: 'Maria', email: 'maria@northbridge.demo' })).body).toMatchObject({ displayName: 'Maria', email: 'maria@northbridge.demo' });
    expect(await names('/people')).toContain('Maria');
    expect((await login('marai@northbridge.demo', NEW_PASSWORD)).status).toBe(401);
    expect((await login('maria@northbridge.demo', NEW_PASSWORD)).status).toBe(200);
    const taken = await call('PUT', `/people/${id}`, olivia, { displayName: 'Maria', email: 'SAM@northbridge.demo' });
    expect(taken.status).toBe(409);
    expect(JSON.stringify(taken.body)).not.toContain('Sam ');
  });

  it('an account that another school knows, now or before, is not changed from here', async () => {
    const id = await add('Shared', 'teacher');
    const other = (await db.execute<{ id: string }>(sql`select academy_id as id from treoo.membership where user_id = ${IDS.bruno}`)).rows[0]!.id;
    const change = () => call('PUT', `/people/${id}`, olivia, { displayName: 'Mine', email: 'mine@northbridge.demo' });
    await db.execute(sql`insert into treoo.membership (academy_id, user_id, role) values (${other}, ${id}, 'teacher')`);
    expect((await change()).status).toBe(409);
    await db.execute(sql`delete from treoo.membership where academy_id = ${other} and user_id = ${id}`);
    await db.execute(sql`insert into treoo.former_member (academy_id, user_id, role) values (${other}, ${id}, 'teacher')`);
    expect((await change()).status).toBe(409);
    await db.execute(sql`delete from treoo.former_member where academy_id = ${other} and user_id = ${id}`);
    expect((await change()).status).toBe(200);
  });

  it('a trial school keeps its made-up people and its own addresses', async () => {
    const boss = (await call('POST', '/try', null, { role: 'admin', timezone: 'Europe/London' })).sid;
    const people = (await call('GET', '/people', boss)).body as { id: string; email: string; displayName: string }[];
    const sam = people.find((p) => p.email.startsWith('sam@'))!;
    expect((await call('DELETE', `/people/${sam.id}`, boss)).status).toBe(400);
    expect((await call('PUT', `/people/${sam.id}`, boss, { displayName: 'Samuel', email: sam.email })).status).toBe(200);
    expect((await call('PUT', `/people/${sam.id}`, boss, { displayName: 'Samuel', email: 'real@person.com' })).status).toBe(400);
    const p = (await call('POST', '/people', boss, { displayName: 'New', email: 'new@person.com', role: 'student', password: NEW_PASSWORD })).body;
    const code = sam.email.split('@')[1]!;
    expect((await call('PUT', `/people/${p.id}`, boss, { displayName: 'New', email: `guest1@${code}` })).status).toBe(400);
    expect((await call('PUT', `/people/${p.id}`, boss, { displayName: 'New', email: 'other@person.com' })).body.email).toBe(`other@person.com.${code}`);
  });
});
