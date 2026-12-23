import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMockAdapter } from '../src/ai/adapter.js';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { attendance, attendanceCheckIn } from '../src/db/schema.js';
import { DEMO_PASSWORD, IDS, seed } from '../src/db/seed.js';
import { loadEnv } from '../src/env.js';
import { classMoment, distanceM, locate, suggestedStatus } from '../src/lib/check-in.js';
import { localToday } from '../src/lib/schedule.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const env = loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '1000' });
const { db, pool } = createDb(DB_URL);
let app: FastifyInstance;
type Auth = { headers: { cookie: string } };
const login = async (email: string): Promise<Auth> => {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEMO_PASSWORD } });
  return { headers: { cookie: `treoo_sid=${res.cookies.find((x) => x.name === 'treoo_sid')!.value}` } };
};
const SITE = '80000000-0000-4000-8000-000000000001';
const SCHOOL = { latitude: 53.3438, longitude: -6.2546 };
const north = (metres: number) => ({ latitude: SCHOOL.latitude + metres / 111_195, longitude: SCHOOL.longitude, accuracyM: 20 });
let ana: Auth, sam: Auth, lucia: Auth, noah: Auth, olivia: Auth;
/** A class of the B1+ group today without times, so it is open for check-in at any hour the tests run. */
let classId: string;
const checkIn = (who: Auth, position?: object, id = classId) => app.inject({ method: 'POST', url: `/api/portal/sessions/${id}/check-in`, payload: { position }, ...who });
const newClass = async (scheduledOn = localToday('Europe/Dublin')) =>
  (await app.inject({ method: 'POST', url: '/api/sessions', payload: { groupId: IDS.groupB1, scheduledOn, topic: 'Check-in' }, ...ana })).json().id as string;

beforeAll(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  await seed(db);
  app = await buildApp({ env: { ...env, UPLOAD_DIR: await mkdtemp(path.join(os.tmpdir(), 'treoo-ci-')) }, db, ai: createMockAdapter() });
  [ana, sam, lucia, noah, olivia] = await Promise.all(['ana@northbridge.demo', 'sam@northbridge.demo', 'lucia@northbridge.demo', 'noah@westport.demo', 'olivia@northbridge.demo'].map(login)) as [Auth, Auth, Auth, Auth, Auth];
  classId = await newClass();
});
afterAll(async () => { await app?.close(); await pool.end(); });

describe('check-in rules', () => {
  const place = { ...SCHOOL, radiusM: 150 };
  it('measures distance and allows for GPS drift', () => {
    expect(distanceM(SCHOOL, north(1000))).toBeCloseTo(1000, -1);
    expect(locate(north(100), place)).toBe('at_school');
    expect(locate(north(5000), place)).toBe('away');
    expect(locate({ ...north(180), accuracyM: 60 }, place)).toBe('unsure');
    expect(locate({ ...north(0), accuracyM: 3000 }, place)).toBe('unsure');
  });
  it('opens 15 minutes before the class and closes at the end, in the academy time zone', () => {
    const s = { scheduledOn: '2026-07-01', startTime: '09:00:00', endTime: '11:00:00' };
    const at = (utc: string) => new Date(`2026-07-01T${utc}:00Z`); // Dublin is UTC+1 in July
    expect(classMoment(s, 'Europe/Dublin', at('07:44'))).toBe('later');
    expect(classMoment(s, 'Europe/Dublin', at('07:45'))).toBe('open');
    expect(classMoment(s, 'Europe/Dublin', at('09:59'))).toBe('open');
    expect(classMoment(s, 'Europe/Dublin', at('10:00'))).toBe('over');
    expect(suggestedStatus(s, 'Europe/Dublin', at('08:10'))).toBe('present');
    expect(suggestedStatus(s, 'Europe/Dublin', at('08:11'))).toBe('late');
  });
});

describe('student check-in', () => {
  it('only an admin sets the school location, and nobody reads the coordinates back', async () => {
    const put = (who: Auth, payload: object) => app.inject({ method: 'PUT', url: `/api/academy/sites/${SITE}/location`, payload, ...who });
    expect((await put(ana, { ...SCHOOL })).statusCode).toBe(403);
    expect((await put(olivia, { latitude: 53, longitude: null })).statusCode).toBe(400);
    expect((await put(olivia, { ...SCHOOL })).json()).toEqual({ id: SITE, hasLocation: true, checkInRadiusM: 150 });
    const sites = (await app.inject({ url: '/api/academy/sites', ...sam })).json();
    expect(sites.find((s: { id: string }) => s.id === SITE)).toMatchObject({ hasLocation: true });
    expect(JSON.stringify(sites)).not.toContain('53.34');
  });

  it('stores nothing for a student who is somewhere else, and the result without coordinates at school', async () => {
    expect((await checkIn(sam, north(5000))).json()).toEqual({ result: 'away' });
    expect(await db.select().from(attendanceCheckIn)).toHaveLength(0);
    expect((await checkIn(sam, north(40))).json()).toMatchObject({ result: 'at_school' });
    const [row] = await db.select().from(attendanceCheckIn).where(eq(attendanceCheckIn.sessionId, classId));
    expect(Object.keys(row!).sort()).toEqual(['academyId', 'checkedInAt', 'result', 'sessionId', 'studentId', 'suggested']);
  });

  it('an unverified notice can be verified later, but never the other way round', async () => {
    expect((await checkIn(lucia)).json()).toMatchObject({ result: 'unverified' });
    expect((await checkIn(lucia, north(10))).json()).toMatchObject({ result: 'at_school' });
    expect((await checkIn(lucia)).json()).toMatchObject({ result: 'at_school' });
  });

  it('is only a suggestion: the teacher sees it and has the last word', async () => {
    const roster = async () => (await app.inject({ url: `/api/sessions/${classId}`, ...ana })).json().roster as { id: string; status: string | null; checkIn: { result: string; suggested: string } | null }[];
    const before = await roster();
    expect(before.find((r) => r.id === IDS.sam)).toMatchObject({ status: null, checkIn: { result: 'at_school', suggested: 'present' } });
    expect(before.find((r) => r.id === IDS.mei)).toMatchObject({ status: null, checkIn: null });
    expect(await db.select().from(attendance).where(eq(attendance.sessionId, classId))).toHaveLength(0);
    await app.inject({ method: 'PUT', url: `/api/sessions/${classId}/attendance`, payload: { records: [{ studentId: IDS.sam, status: 'absent' }] }, ...ana });
    expect((await roster()).find((r) => r.id === IDS.sam)!.status).toBe('absent');
    expect((await checkIn(sam, north(0))).statusCode).toBe(409);
  });

  it('refuses other groups, other dates, cancelled classes and staff', async () => {
    expect((await checkIn(noah, north(0))).statusCode).toBe(404);
    expect((await checkIn(ana, north(0))).statusCode).toBe(403);
    expect((await checkIn(lucia, north(0), await newClass('2099-01-10'))).statusCode).toBe(409);
    expect((await checkIn(lucia, north(0), IDS.pastSession)).statusCode).toBe(404);
    const cancelled = await newClass();
    await app.inject({ method: 'POST', url: `/api/sessions/${cancelled}/cancel`, payload: { reason: 'Snow' }, ...ana });
    expect((await checkIn(lucia, north(0), cancelled)).statusCode).toBe(404);
  });
});

describe('student home and path', () => {
  it('shows one class, whether check-in is open, and the tasks left, without the school coordinates', async () => {
    const res = await app.inject({ url: '/api/portal/home', ...lucia });
    const home = res.json();
    expect(home.class).toMatchObject({ usesLocation: expect.any(Boolean), canCheckIn: expect.any(Boolean) });
    expect(home.tasksToDo).toBe(2);
    expect(res.body).not.toContain('latitude');
    expect((await app.inject({ url: '/api/portal/home', ...ana })).statusCode).toBe(403);
  });
  it('draws the course from the group curriculum and marks what was taught', async () => {
    const [p] = (await app.inject({ url: '/api/portal/path', ...sam })).json();
    expect(p.topics).toHaveLength(8);
    expect(p.topics.filter((t: { seen: boolean }) => t.seen).map((t: { title: string }) => t.title)).toEqual(['Present Perfect']);
  });
});
