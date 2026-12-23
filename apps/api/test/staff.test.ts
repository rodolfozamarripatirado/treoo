import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMockAdapter } from '../src/ai/adapter.js';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedStaff } from '../src/db/seed-staff.js';
import { DEMO_PASSWORD, IDS, seed } from '../src/db/seed.js';
import { loadEnv } from '../src/env.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const { db, pool } = createDb(DB_URL);
let app: FastifyInstance;
type H = { headers: { cookie: string } };
let olivia: H, ana: H, sam: H;
const login = async (email: string, password = DEMO_PASSWORD): Promise<H> => {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });
  return { headers: { cookie: `treoo_sid=${res.cookies.find((x) => x.name === 'treoo_sid')!.value}` } };
};
const call = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object, who = olivia) => {
  const r = await app.inject({ method, url: `/api/staff${url}`, payload, ...who });
  return { status: r.statusCode, body: r.headers['content-type']?.includes('json') ? r.json() : r.body };
};
const line = async (month: string, teacherId: string) => (await call('GET', `/payroll?month=${month}`)).body.lines.find((l: { teacherId: string }) => l.teacherId === teacherId);
/** A finished class of Alex's group in March 2026, far from the demo data. */
const addClass = async (on: string, o: { status?: string; start?: string | null; end?: string | null } = {}) => {
  const start = o.start === undefined ? '10:00' : o.start, end = o.end === undefined ? '11:30' : o.end;
  const r = await db.execute<{ id: string }>(sql`insert into treoo.class_session (academy_id, group_id, teacher_id, scheduled_on, start_time, end_time, status)
    values (${IDS.academyA}, ${IDS.groupB2}, ${IDS.alex}, ${on}, ${start}, ${end}, ${o.status ?? 'delivered'}) returning id`);
  return r.rows[0]!.id;
};

beforeAll(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  await seed(db);
  app = await buildApp({ env: loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '1000' }), db, ai: createMockAdapter() });
  [olivia, ana, sam] = await Promise.all(['olivia', 'ana', 'sam'].map((x) => login(`${x}@northbridge.demo`))) as [H, H, H];
});
afterAll(async () => { await app?.close(); await pool.end(); });

describe('hours and payroll', () => {
  it('only an admin can see pay, teachers of other academies stay hidden', async () => {
    for (const url of ['/overview', '/teachers', `/teachers/${IDS.ana}`, '/payroll?month=2026-03', '/candidates']) {
      expect((await call('GET', url, undefined, ana)).status).toBe(403);
      expect((await call('GET', url, undefined, sam)).status).toBe(403);
    }
    expect((await call('GET', `/teachers/${IDS.bruno}`)).status).toBe(404);
    expect((await call('POST', `/teachers/${IDS.bruno}/rates`, { unit: 'hour', amountCents: 100, effectiveFrom: '2026-01-01' })).status).toBe(404);
  });

  it('pays the hours of classes taught, with the rate in force on each day', async () => {
    await call('POST', `/teachers/${IDS.alex}/rates`, { unit: 'hour', amountCents: 2000, effectiveFrom: '2026-01-01' });
    await call('POST', `/teachers/${IDS.alex}/rates`, { unit: 'hour', amountCents: 3000, effectiveFrom: '2026-03-16' });
    await addClass('2026-03-02');
    await addClass('2026-03-16');
    await addClass('2026-03-17', { status: 'cancelled' });
    const forgotten = await addClass('2026-03-18', { status: 'planned' });
    let l = await line('2026-03', IDS.alex);
    expect(l).toMatchObject({ classes: 2, classMinutes: 180, totalCents: 3000 + 4500 });
    expect(l.warnings.join()).toContain('1 past class is waiting to be confirmed');
    // Confirming it with fewer minutes adds exactly those.
    expect((await call('PUT', `/attendance/${forgotten}`, { status: 'late', minutes: 60 })).status).toBe(200);
    l = await line('2026-03', IDS.alex);
    expect(l).toMatchObject({ classes: 3, totalCents: 3000 + 4500 + 3000, warnings: [] });
  });

  it('a substitute is paid instead of the class teacher, and an absence pays nobody', async () => {
    const covered = await addClass('2026-04-01'), missed = await addClass('2026-04-02');
    await call('POST', `/teachers/${IDS.ana}/rates`, { unit: 'class', amountCents: 2500, effectiveFrom: '2026-01-01' });
    await call('PUT', `/attendance/${covered}`, { status: 'present', teacherId: IDS.ana });
    await call('PUT', `/attendance/${missed}`, { status: 'absent' });
    expect(await line('2026-04', IDS.alex)).toMatchObject({ classes: 0, totalCents: 0 });
    expect(await line('2026-04', IDS.ana)).toMatchObject({ classes: 1, totalCents: 2500 });
    expect((await call('PUT', `/attendance/${covered}`, { status: 'present', teacherId: IDS.bruno })).status).toBe(404);
    expect((await call('PUT', `/attendance/${covered}`, { status: 'present', teacherId: IDS.sam })).status).toBe(404);
  });

  it('splits monthly pay by days and warns about what it cannot price', async () => {
    await call('POST', `/teachers/${IDS.ana}/rates`, { unit: 'month', amountCents: 300000, effectiveFrom: '2026-06-16' });
    await call('POST', '/work-entries', { teacherId: IDS.ana, workedOn: '2026-06-20', minutes: 90, description: 'Meeting' });
    const june = await line('2026-06', IDS.ana);
    expect(june.totalCents).toBe(150000);
    expect(june.warnings.join()).toContain('1.5 h of other work');
    expect((await line('2026-07', IDS.ana)).totalCents).toBe(300000);
    await addClass('2026-05-04', { start: null, end: null });
    expect((await line('2026-05', IDS.alex)).warnings.join()).toContain('no start and end time');
  });

  it('approving freezes the month; later corrections are flagged, not applied', async () => {
    await call('POST', '/payroll/adjustments', { teacherId: IDS.alex, month: '2026-03', label: '=HYPERLINK("x")', amountCents: -500 });
    const before = (await call('GET', '/payroll?month=2026-03')).body;
    expect((await call('POST', '/payroll/2026-03/approve', { totalCents: before.totalCents + 1 })).status).toBe(409);
    expect((await call('POST', '/payroll/2026-03/approve', { totalCents: before.totalCents })).status).toBe(201);
    expect((await call('POST', '/payroll/2026-03/approve', { totalCents: before.totalCents })).status).toBe(409);
    expect((await call('DELETE', `/payroll/adjustments/${before.adjustments[0].id}`)).status).toBe(409);
    await addClass('2026-03-20');
    const after = (await call('GET', '/payroll?month=2026-03')).body;
    expect(after).toMatchObject({ status: 'approved', totalCents: before.totalCents, changedSince: true, liveTotalCents: before.totalCents + 4500 });
    const csv = (await call('GET', '/payroll?month=2026-03&format=csv')).body as string;
    expect(csv).toContain('"Alex Byrne"');
    expect((await call('POST', '/payroll/2026-03/paid')).body).toEqual({ status: 'paid' });
    expect((await call('POST', '/payroll/2026-03/reopen')).status).toBe(409);
  });
});

describe('teacher card, evaluation and hiring', () => {
  it('compares first and latest assessment, and says how many students it covers', async () => {
    const card = (await call('GET', `/teachers/${IDS.ana}`)).body;
    expect(card).toMatchObject({ groups: 1, students: 4, growth: 9, growthStudents: 1 }); // Sam: 65% to 74%
    expect(card.studentList.find((s: { displayName: string }) => s.displayName === 'Sam Kelly')).toMatchObject({ first: 65, last: 74, change: 9 });
    expect(card.studentList.find((s: { displayName: string }) => s.displayName === 'Mei Tanaka')).toMatchObject({ first: null, change: null });
    expect(card.groupList[0]).toMatchObject({ topicsTaught: 1, topicsTotal: 8 });
  });

  it('teachers see an observation only after it is shared', async () => {
    const scores = { planning: 4, clarity: 5, participation: 3, correction: 4, classroom: 4 };
    expect((await call('POST', `/teachers/${IDS.ana}/observations`, { observedOn: '2099-01-01', scores })).status).toBe(400);
    const o = (await call('POST', `/teachers/${IDS.ana}/observations`, { observedOn: '2026-03-01', scores, strengths: 'Clear' })).body;
    const mine = async () => (await app.inject({ url: '/api/teacher-feedback/about-me', ...ana })).json().observations;
    expect(await mine()).toHaveLength(0);
    await call('PUT', `/observations/${o.id}/share`, { shared: true });
    expect(await mine()).toMatchObject([{ average: 4, strengths: 'Clear' }]);
  });

  it('hiring creates the account, the access and the profile once', async () => {
    const p = (await call('POST', '/candidates', { name: 'Nora Quinn', email: 'nora@example.com', englishLevel: 'C2', certifications: ['CELTA'], experienceYears: 5 })).body;
    expect((await call('PUT', `/candidates/${p.id}/stage`, { stage: 'hired' })).status).toBe(400); // only through /hire
    expect((await call('POST', `/candidates/${p.id}/hire`, { hiredOn: '2026-09-01' })).status).toBe(400); // needs a password
    const april = (await call('GET', '/payroll?month=2026-04')).body;
    await call('POST', '/payroll/2026-04/approve', { totalCents: april.totalCents });
    const hired = await call('POST', `/candidates/${p.id}/hire`, { hiredOn: '2026-09-01', password: 'first-password-1' });
    expect(hired.status).toBe(201);
    expect((await call('GET', '/payroll?month=2026-04')).body).toMatchObject({ status: 'approved', changedSince: false }); // a new teacher with nothing to pay
    expect((await call('POST', `/candidates/${p.id}/hire`, { hiredOn: '2026-09-01', password: 'first-password-1' })).status).toBe(409);
    expect((await call('GET', `/teachers/${hired.body.teacherId}`)).body.profile).toMatchObject({ hiredOn: '2026-09-01', englishLevel: 'C2', certifications: ['CELTA'] });
    expect((await app.inject({ url: '/api/auth/me', ...(await login('nora@example.com', 'first-password-1')) })).json().active.role).toBe('teacher');
  });
});

it('demo history loads once and every total matches its parts', async () => {
  expect(await seedStaff(db)).toBe(true);
  expect(await seedStaff(db)).toBe(false);
  const o = (await call('GET', '/overview')).body;
  expect(o.teachers.reduce((s: number, t: { minutes: number }) => s + t.minutes, 0)).toBe(o.totals.minutes);
  expect(o.totals.teachers).toBe(6);
  expect(o.skills).toHaveLength(5);
  const pay = (await call('GET', `/payroll?month=${o.todo.payroll.month}`)).body;
  expect(pay.status).toBe('open');
  for (const l of pay.lines) expect(l.items.reduce((s: number, i: { amountCents: number }) => s + i.amountCents, 0)).toBe(l.totalCents);
});

describe('state of a class in the list of classes', () => {
  it('says the same as the attendance of teachers', async () => {
    const forgotten = await addClass('2026-03-25', { status: 'planned' }), confirmed = await addClass('2026-03-26', { status: 'planned' }), missed = await addClass('2026-03-27', { status: 'planned' });
    await call('PUT', `/attendance/${confirmed}`, { status: 'present' });
    await call('PUT', `/attendance/${missed}`, { status: 'absent' });
    const get = async (url: string) => (await app.inject({ method: 'GET', url, ...olivia })).json();
    const list = await get('/api/sessions?from=2026-03-25&to=2026-03-27') as { id: string; state: string }[];
    expect([forgotten, confirmed, missed].map((id) => list.find((s) => s.id === id)!.state)).toEqual(['to_confirm', 'taught', 'not_taught']);
    expect((await get(`/api/sessions/${forgotten}`)).state).toBe('to_confirm');
    await db.execute(sql`delete from treoo.class_session where id in (${forgotten}, ${confirmed}, ${missed})`);
  });
});

describe('changing the teacher of a group', () => {
  it('moves the classes still to be taught, never the past ones', async () => {
    const past = await addClass('2026-03-24'), next = await addClass('2099-03-24', { status: 'planned' }), off = await addClass('2099-03-25', { status: 'cancelled' }), done = await addClass('2099-03-26', { status: 'planned' });
    await db.execute(sql`insert into treoo.teacher_attendance (session_id, academy_id, teacher_id, status, recorded_by) values (${done}, ${IDS.academyA}, ${IDS.alex}, 'present', ${IDS.alex})`);
    const { rows: [g] } = await db.execute<{ name: string; teacherId: string }>(sql`select name, teacher_id as "teacherId" from treoo.student_group where id = ${IDS.groupB2}`);
    const put = (teacherId: string) => app.inject({ method: 'PUT', url: `/api/groups/${IDS.groupB2}`, payload: { name: g!.name, level: 'B2', schedule: null, teacherId }, ...olivia });
    const teacherOf = async (id: string) => (await db.execute<{ t: string }>(sql`select teacher_id as t from treoo.class_session where id = ${id}`)).rows[0]!.t;
    expect((await put(IDS.ana)).statusCode).toBe(200);
    expect([await teacherOf(past), await teacherOf(next), await teacherOf(off), await teacherOf(done)]).toEqual([IDS.alex, IDS.ana, IDS.alex, IDS.alex]);
    await put(g!.teacherId);
    expect(await teacherOf(next)).toBe(g!.teacherId);
    await db.execute(sql`delete from treoo.class_session where id in (${past}, ${next}, ${off}, ${done})`);
  });
  it('counts the groups of each place', async () => {
    const sites = (await app.inject({ method: 'GET', url: '/api/academy/sites', ...olivia })).json() as { id: string; groups: number }[];
    const { rows } = await db.execute<{ id: string; n: number }>(sql`select s.id, count(g.id)::int as n from treoo.site s left join treoo.student_group g on g.site_id = s.id where s.academy_id = ${IDS.academyA} group by 1`);
    expect(sites.length).toBeGreaterThan(0);
    expect(sites.reduce((s, x) => s + x.groups, 0)).toBeGreaterThan(0);
    for (const s of sites) expect(s.groups).toBe(rows.find((r) => r.id === s.id)!.n);
  });
});
