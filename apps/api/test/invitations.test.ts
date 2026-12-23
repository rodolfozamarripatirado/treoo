import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createMockAdapter } from '../src/ai/adapter.js';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { seed } from '../src/db/seed.js';
import { loadEnv } from '../src/env.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const { db, pool } = createDb(DB_URL);
let app: FastifyInstance;
const call = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, sid: string | null, payload?: object) => {
  const r = await app.inject({ method, url: `/api${url}`, payload, headers: sid ? { cookie: `treoo_sid=${sid}` } : {} });
  return { status: r.statusCode, body: r.json(), sid: r.cookies.find((x) => x.name === 'treoo_sid')?.value ?? null };
};
const DEMO = 'Treoo-demo-2026', NEW = 'only-bruno-knows-1';
const login = async (email: string, password = DEMO) => (await call('POST', '/auth/login', null, { email, password })).sid;
const me = async (sid: string | null) => (await call('GET', '/auth/me', sid)).body;
const BRUNO = 'bruno@westport.example';
let olivia: string;
const add = () => call('POST', '/people', olivia, { displayName: 'B', email: 'Bruno@Westport.example', role: 'teacher', password: 'a-long-password' });

beforeAll(async () => {
  app = await buildApp({ env: loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '1000', UPLOAD_DIR: await mkdtemp(path.join(os.tmpdir(), 'treoo-inv-')) }), db, ai: createMockAdapter() });
});
beforeEach(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  await seed(db);
  await db.execute(sql`update treoo.app_user set email = ${BRUNO} where email = 'bruno@westport.demo'`);
  olivia = (await login('olivia@northbridge.demo'))!;
});
afterAll(async () => { await app.close(); await pool.end(); });

it('an existing account joins only when its owner accepts with the link, and changes its first password', async () => {
  const r = await add();
  expect(r.status).toBe(201);
  expect(Object.keys(r.body).sort()).toEqual(['email', 'invited', 'token']); // nothing about who they are
  expect((await call('GET', '/people', olivia)).body.some((p: { email: string }) => p.email === BRUNO)).toBe(false);
  const { token } = r.body;

  const bruno = await login(BRUNO), elsewhere = await login(BRUNO), sam = await login('sam@northbridge.demo');
  expect((await me(bruno)).memberships).toHaveLength(1);
  expect((await call('POST', '/invitations/open', null, { token })).body).toMatchObject({ signedIn: false, mine: false, role: 'teacher' });
  expect((await call('POST', '/invitations/open', bruno, { token })).body).toMatchObject({ mine: true, newPassword: true });
  expect((await call('POST', '/invitations/accept', null, { token, password: NEW })).status).toBe(401);
  expect((await call('POST', '/invitations/accept', sam, { token, password: NEW })).status).toBe(403);
  expect((await call('POST', '/invitations/accept', olivia, { token, password: NEW })).status).toBe(403);
  expect((await call('POST', '/invitations/accept', bruno, { token })).status).toBe(400);
  expect((await call('POST', '/invitations/accept', bruno, { token, password: DEMO })).status).toBe(400);
  expect((await me(bruno)).memberships).toHaveLength(1);

  expect((await call('POST', '/invitations/accept', bruno, { token, password: NEW })).status).toBe(200);
  expect(await me(bruno)).toMatchObject({ active: { role: 'teacher' }, memberships: [{}, {}] });
  expect((await call('GET', '/auth/me', elsewhere)).status).toBe(401); // whoever knew the first password is out
  expect(await login(BRUNO)).toBeNull();
  expect(await login(BRUNO, NEW)).not.toBeNull();
  expect((await call('POST', '/invitations/accept', bruno, { token })).status).toBe(404); // used once
  expect((await add()).status).toBe(409);
});

it('a new link replaces the old one, and a cancelled or expired one stops working', async () => {
  const first = (await add()).body.token, second = (await add()).body.token;
  const bruno = await login(BRUNO);
  expect((await call('POST', '/invitations/open', bruno, { token: first })).status).toBe(404);
  await db.execute(sql`update treoo.invitation set expires_at = now() - interval '1 minute'`);
  expect((await call('POST', '/invitations/accept', bruno, { token: second, password: NEW })).status).toBe(404);
  const third = (await add()).body.token;
  const list = (await call('GET', '/invitations', olivia)).body;
  expect(list).toMatchObject([{ email: BRUNO, role: 'teacher' }]);
  expect(JSON.stringify(list)).not.toContain('oken');
  expect((await call('GET', '/invitations', bruno)).status).toBe(403); // a teacher
  expect((await call('DELETE', `/invitations/${list[0].id}`, bruno)).status).toBe(403);
  expect((await call('DELETE', `/invitations/${list[0].id}`, olivia)).status).toBe(200);
  expect((await call('POST', '/invitations/accept', bruno, { token: third, password: NEW })).status).toBe(404);
});

it('hiring somebody who already has an account finishes when they accept', async () => {
  const c = (await call('POST', '/staff/candidates', olivia, { name: 'Bruno', email: BRUNO, englishLevel: 'C2' })).body;
  const r = await call('POST', `/staff/candidates/${c.id}/hire`, olivia, { hiredOn: '2026-12-01' });
  expect(r.body).toMatchObject({ invited: true });
  const stage = async () => (await call('GET', '/staff/candidates', olivia)).body.find((x: { id: string }) => x.id === c.id);
  expect((await stage()).stage).toBe('applied');
  const bruno = await login(BRUNO);
  expect((await call('POST', '/invitations/accept', bruno, { token: r.body.token, password: NEW })).status).toBe(200);
  const id = (await me(bruno)).user.id;
  expect(await stage()).toMatchObject({ stage: 'hired', hiredUserId: id });
  expect((await call('GET', `/staff/teachers/${id}`, olivia)).body.profile).toMatchObject({ hiredOn: '2026-12-01', englishLevel: 'C2' });
});

it('an account waiting for an answer cannot be renamed from its first school, and somebody removed is restored, not added again', async () => {
  const bruno = (await me(await login(BRUNO))).user.id;
  await add();
  await db.execute(sql`update treoo.membership set role = 'admin' where user_id = ${bruno}`);
  const [{ id: other }] = (await db.execute<{ id: string }>(sql`insert into treoo.app_user (email, display_name, password_hash) values ('new@westport.example', 'New', '!') returning id`)).rows as [{ id: string }];
  const [{ academy_id: west }] = (await db.execute<{ academy_id: string }>(sql`select academy_id from treoo.membership where user_id = ${bruno}`)).rows as [{ academy_id: string }];
  await db.execute(sql`insert into treoo.membership (academy_id, user_id, role) values (${west}, ${other}, 'student')`);
  await call('POST', '/people', olivia, { displayName: 'N', email: 'new@westport.example', role: 'student' });
  const boss = await login(BRUNO);
  expect((await call('PUT', `/people/${other}`, boss, { displayName: 'X', email: 'mine@westport.example' })).status).toBe(409);
  expect((await call('DELETE', `/people/${other}`, boss)).status).toBe(200);
  const again = await call('POST', '/people', boss, { displayName: 'N', email: 'new@westport.example', role: 'admin', password: 'a-long-password' });
  expect([again.status, again.body.token]).toEqual([409, undefined]);
  expect((await call('POST', `/people/${other}/restore`, boss)).status).toBe(200);
});

it('each person changes their own password, which signs out their other devices', async () => {
  const bruno = await login(BRUNO), phone = await login(BRUNO);
  const change = (sid: string | null, current: string, next: string) => call('POST', '/auth/password', sid, { current, next });
  expect((await me(bruno)).user.canChangePassword).toBe(true);
  expect((await change(null, DEMO, NEW)).status).toBe(401);
  expect((await change(bruno, 'wrong-password', NEW)).status).toBe(400);
  expect((await change(bruno, DEMO, 'short')).status).toBe(400);
  expect((await change(bruno, DEMO, DEMO)).status).toBe(400);
  expect((await call('GET', '/auth/me', phone)).status).toBe(200);
  expect((await change(bruno, DEMO, NEW)).status).toBe(200);
  expect((await call('GET', '/auth/me', bruno)).status).toBe(200);
  expect((await call('GET', '/auth/me', phone)).status).toBe(401);
  expect([await login(BRUNO), !!await login(BRUNO, NEW)]).toEqual([null, true]);
  // The password is already their own, so an invitation does not ask for another.
  const { token } = (await add()).body;
  expect((await call('POST', '/invitations/open', bruno, { token })).body.newPassword).toBe(false);
  expect((await call('POST', '/invitations/accept', bruno, { token })).status).toBe(200);
});

it('nobody can take a shared demo account away from the others', async () => {
  const sam = await login('sam@northbridge.demo');
  const who = (await me(sam)).user;
  expect(who.canChangePassword).toBe(false);
  expect((await call('POST', '/auth/password', sam, { current: DEMO, next: NEW })).status).toBe(403);
  expect((await call('PUT', `/people/${who.id}`, olivia, { displayName: 'Sam', email: 'mine@school.example' })).status).toBe(400);
  const boss = await login(BRUNO);
  await db.execute(sql`update treoo.membership set role = 'admin' where user_id = (select id from treoo.app_user where email = ${BRUNO})`);
  const { token } = (await call('POST', '/people', boss, { displayName: 'S', email: 'sam@northbridge.demo', role: 'student' })).body;
  expect((await call('POST', '/invitations/open', sam, { token })).body.newPassword).toBe(false);
  expect((await call('POST', '/invitations/accept', sam, { token, password: NEW })).status).toBe(200);
  expect(await login('sam@northbridge.demo')).not.toBeNull();
});
