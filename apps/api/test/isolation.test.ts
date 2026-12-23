import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMockAdapter } from '../src/ai/adapter.js';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { loadEnv } from '../src/env.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const { db, pool } = createDb(DB_URL);
let app: FastifyInstance;
let routes: { method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; url: string }[] = [];
/** Every id that belongs to the first school, by table. */
const ids: string[] = [];
let tables: string[] = [];
let school = '';
/** One id for each filter the lists accept. */
const filters: string[] = [''];
const who: Record<string, string> = {};

const call = (method: string, url: string, sid?: string, payload?: object) =>
  app.inject({ method: method as 'GET', url, payload, headers: sid ? { cookie: `treoo_sid=${sid}` } : {} });
const enter = async (role: string) => (await call('POST', '/api/try', undefined, { role, timezone: 'Europe/London' })).cookies.find((x) => x.name === 'treoo_sid')!.value;
/** The content of every table, for the first school only. */
const fingerprint = async () => Object.fromEntries(await Promise.all(tables.map(async (t) => [t, (await db.execute<{ h: string }>(sql`select md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from treoo.${sql.identifier(t)} x where academy_id = ${school}`)).rows[0]!.h])));
const params = (url: string) => (url.match(/:\w+/g) ?? []).length;

/** Reads the routes from Fastify itself, so a new one is covered without touching this file. */
function readRoutes(tree: string) {
  const out: typeof routes = [], path: string[] = [];
  for (const line of tree.split('\n')) {
    const m = /^((?:│ {3}| {4})*)[├└]── (\S*)(?: \(([A-Z, ]+)\))?/.exec(line);
    if (!m) continue;
    const depth = m[1]!.length / 4;
    path.length = depth; path[depth] = m[2]!;
    for (const x of m[3]?.split(', ') ?? []) if (x !== 'HEAD' && x !== 'OPTIONS') out.push({ method: x as 'GET', url: path.join('') });
  }
  return out.filter((r) => r.url.startsWith('/api/'));
}

beforeAll(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  app = await buildApp({ env: loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '100000', DEMO_TRY: 'true' }), db, ai: createMockAdapter() });
  await app.ready();
  routes = readRoutes(app.printRoutes({ commonPrefix: false }));
  who.host = await enter('teacher');
  const home = (await call('GET', '/api/auth/me', who.host)).json();
  school = home.active.academyId;
  tables = (await db.execute<{ t: string }>(sql`select c.table_name as t from information_schema.columns c where c.table_schema = 'treoo' and c.column_name = 'academy_id'`)).rows.map((r) => r.t);
  const withId = (await db.execute<{ t: string }>(sql`select table_name as t from information_schema.columns where table_schema = 'treoo' and column_name = 'academy_id' intersect select table_name from information_schema.columns where table_schema = 'treoo' and column_name = 'id'`)).rows;
  for (const { t } of withId) ids.push(...(await db.execute<{ id: string }>(sql`select id::text from treoo.${sql.identifier(t)} where academy_id = ${home.active.academyId} limit 1`)).rows.map((r) => r.id));
  ids.push(...(await db.execute<{ id: string }>(sql`select min(user_id::text) as id from treoo.membership where academy_id = ${home.active.academyId} group by role`)).rows.map((r) => r.id), home.active.academyId);
  const one = async (key: string, q: ReturnType<typeof sql>) => filters.push(`?${key}=${(await db.execute<{ id: string }>(q)).rows[0]!.id}`);
  const a = home.active.academyId;
  await one('groupId', sql`select group_id as id from treoo.class_session where academy_id = ${a} and teacher_id = ${home.user.id} limit 1`);
  await one('sessionId', sql`select id from treoo.class_session where academy_id = ${a} and status = 'delivered' limit 1`);
  await one('lessonId', sql`select id from treoo.lesson where academy_id = ${a} limit 1`);
  await one('studentId', sql`select user_id as id from treoo.membership where academy_id = ${a} and role = 'student' limit 1`);
  await one('teacherId', sql`select user_id as id from treoo.membership where academy_id = ${a} and role = 'teacher' limit 1`);
  for (const role of ['teacher', 'student', 'admin']) who[role] = await enter(role);
}, 60_000);
afterAll(async () => { await app?.close(); await pool.end(); });

describe('nobody reaches another school', () => {
  it('finds the routes and the ids to try', () => {
    expect(routes.length).toBeGreaterThan(80);
    expect(ids.length).toBeGreaterThan(15);
  });

  it('asks for a session everywhere except the public pages', async () => {
    // An invitation can be read before signing in, with its secret link. So can a parent's signing page.
    const open = ['/api/legal/documents', '/api/legal/documents/:slug', '/api/legal/guardian/open', '/api/legal/guardian/document', '/api/legal/guardian/sign', '/api/legal/guardian/copy',
      '/api/invitations/open', '/api/health', '/api/try', '/api/try/', '/api/try/join', '/api/auth/login', '/api/auth/logout'];
    const answered: string[] = [];
    for (const r of routes) {
      if (open.includes(r.url)) continue;
      const res = await call(r.method, r.url.replace(/:\w+/g, ids[0]!), undefined, r.method === 'GET' ? undefined : {});
      if (![401, 403].includes(res.statusCode)) answered.push(`${res.statusCode} ${r.method} ${r.url}`);
    }
    expect(answered).toEqual([]);
  });

  it('answers no request that names something of another school', async () => {
    const before = await fingerprint();
    const leaks = new Set<string>();
    for (const r of routes.filter((x) => params(x.url) === 1)) {
      for (const role of ['teacher', 'student', 'admin']) {
        for (const id of ids) {
          const res = await call(r.method, r.url.replace(/:\w+/, id), who[role], r.method === 'GET' ? undefined : {});
          // Removing or listing something that is not in this school does nothing, and says so.
          if (res.statusCode < 300 && !['{"ok":true}', '[]'].includes(res.body)) leaks.add(`${role} ${r.method} ${r.url} ${res.body.slice(0, 80)}`);
          if (res.statusCode >= 500) leaks.add(`${res.statusCode} ${role} ${r.method} ${r.url}`);
        }
      }
    }
    expect([...leaks]).toEqual([]);
    expect(await fingerprint()).toEqual(before);
  }, 60_000);

  it('never lists anything of another school', async () => {
    const leaks: string[] = [];
    for (const r of routes.filter((x) => x.method === 'GET' && !params(x.url))) {
      for (const role of ['teacher', 'student', 'admin']) {
        for (const q of filters) {
          const { body } = await call('GET', r.url + q, who[role]);
          const seen = ids.find((id) => body.includes(id) && !q.includes(id));
          if (seen) { leaks.push(`${role} ${r.url}${q}`); break; }
        }
      }
    }
    expect(leaks).toEqual([]);
  }, 120_000);
});

describe('inside one school', () => {
  const reads = async (sid: string) => {
    const out: { url: string; body: string }[] = [];
    for (const r of routes.filter((x) => x.method === 'GET' && params(x.url) < 2)) {
      for (const id of params(r.url) ? ids : ['']) {
        const res = await call('GET', r.url.replace(/:\w+/, id), sid);
        if (res.statusCode === 200) out.push({ url: r.url, body: res.body });
      }
    }
    return out;
  };
  const as = async (role: string) => (who.host = (await call('POST', '/api/try/switch', who.host, { role })).cookies.find((x) => x.name === 'treoo_sid')!.value);

  it('keeps pay, hiring and other teachers’ figures for the administrator', async () => {
    for (const role of ['teacher', 'student']) {
      const seen = await reads(await as(role));
      expect(seen.length).toBeGreaterThan(15);
      expect(seen.filter((x) => x.url.startsWith('/api/staff')).map((x) => x.url)).toEqual([]);
      expect(seen.filter((x) => /hourlyRate|payRate|baseSalary/i.test(x.body)).map((x) => x.url)).toEqual([]);
    }
  });

  it('never shows a student private notes, the teacher’s guide or other students’ answers', async () => {
    const seen = await reads(await as('student'));
    // The first two are written in the trial school; the third is an answer by another student.
    const secret = /finish the interviews in pairs|Mixes up irregular past participles|I have never ate snails|privateNotes|teacherGuide|goalCheck/;
    expect(seen.filter((x) => secret.test(x.body)).map((x) => x.url)).toEqual([]);
    // The same words are there for the teacher, so the check above looks at real content.
    expect((await reads(await as('teacher'))).some((x) => secret.test(x.body))).toBe(true);
  });
});
