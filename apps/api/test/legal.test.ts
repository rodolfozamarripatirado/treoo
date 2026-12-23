import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMockAdapter } from '../src/ai/adapter.js';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { DEMO_PASSWORD, IDS, seed } from '../src/db/seed.js';
import { loadEnv } from '../src/env.js';
import { DOCUMENTS } from '../src/legal/documents.js';
import { safeUrl } from '../src/lib/log.js';
import { localToday } from '../src/lib/schedule.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const { db, pool } = createDb(DB_URL);
const DETAILS = { LEGAL_NAME: 'Test Operator', LEGAL_ADDRESS: '1 Test Street', LEGAL_NUMBER: '000', LEGAL_EMAIL: 'privacy@operator.example', LEGAL_HOSTING: 'Testland', LEGAL_BACKUPS: '30 days', LEGAL_LAW: 'Testland', LEGAL_PRICE: 'free', LEGAL_LIABILITY: '1', LEGAL_NOTICE: '30' };
/** The same database seen by two servers: documents still as drafts, and documents in force. */
let draft: FastifyInstance, live: FastifyInstance;
let olivia: string, ana: string, lucia: string, noah: string;

const call = async (app: FastifyInstance, method: 'GET' | 'POST' | 'PUT', url: string, sid: string | null, payload?: object) => {
  const r = await app.inject({ method, url: `/api${url}`, payload, headers: sid ? { cookie: `treoo_sid=${sid}` } : {} });
  return { status: r.statusCode, body: String(r.headers['content-type']).includes('json') ? r.json() : r.body, headers: r.headers, sid: r.cookies.find((x) => x.name === 'treoo_sid')?.value ?? null };
};
const login = async (email: string) => (await call(draft, 'POST', '/auth/login', null, { email, password: DEMO_PASSWORD })).sid!;
const read = async (app: FastifyInstance, sid: string | null, slug: string, lang = 'en') => (await call(app, 'GET', `/legal/documents/${slug}?lang=${lang}`, sid)).body;
const sign = async (app: FastifyInstance, sid: string, document: string, decision = 'signed', lang = 'en') =>
  call(app, 'POST', '/legal/sign', sid, { document, lang, decision, name: 'Full Name', hash: (await read(app, sid, document, lang)).hash });
const mine = async (app: FastifyInstance, sid: string) => (await call(app, 'GET', '/legal/mine', sid)).body as { askAge: boolean; docs: { slug: string; signer: string; current: { id: string; decision: string } | null }[] };
const must = async (app: FastifyInstance, sid: string) => (await call(app, 'GET', '/auth/me', sid)).body.mustSign as boolean;
const age = (sid: string, band: string) => call(live, 'PUT', '/legal/age', sid, { band });
const SCHOOL = { legalName: 'North School Ltd', address: '2 Test Street', privacyEmail: 'privacy@north.example', retentionYears: 3 };
const readySchool = async () => { await call(live, 'PUT', '/legal/school', olivia, SCHOOL); for (const d of ['school-agreement', 'dpa']) expect((await sign(live, olivia, d)).status).toBe(201); };
const guardianLink = async (id: string) => (await call(live, 'POST', `/legal/people/${id}/guardian`, olivia, {})).body.token as string;
const asGuardian = async (token: string, document: string, decision = 'signed', extra: object = { relation: 'Mother' }) => {
  const { hash } = (await call(live, 'POST', '/legal/guardian/document', null, { token, slug: document, lang: 'es' })).body;
  return call(live, 'POST', '/legal/guardian/sign', null, { token, document, lang: 'es', hash, decision, name: 'Parent Name', ...extra });
};

beforeAll(async () => {
  const env = { NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', LOGIN_RATE_LIMIT: '1000', DEMO_TRY: 'true', UPLOAD_DIR: await mkdtemp(path.join(os.tmpdir(), 'treoo-legal-')) };
  draft = await buildApp({ env: loadEnv(env), db, ai: createMockAdapter() });
  live = await buildApp({ env: loadEnv({ ...env, ...DETAILS, LEGAL_IN_FORCE: 'true' }), db, ai: createMockAdapter() });
});
beforeEach(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
  await seed(db);
  // Real accounts: the .demo ones are shared and never have to sign.
  await db.execute(sql`update treoo.app_user set email = replace(email, '.demo', '.example') where email not like 'mei@%'`);
  [olivia, ana, lucia, noah] = await Promise.all(['olivia@northbridge.example', 'ana@northbridge.example', 'lucia@northbridge.example', 'noah@westport.example'].map(login)) as [string, string, string, string];
});
afterAll(async () => { await draft.close(); await live.close(); await pool.end(); });

describe('the documents', () => {
  it('can be read without an account, in both languages, and show every gap as a draft', async () => {
    const list = (await call(draft, 'GET', '/legal/documents', null)).body;
    expect(list.inForce).toBe(false);
    expect(list.documents).toHaveLength(DOCUMENTS.length);
    for (const d of DOCUMENTS) for (const lang of ['en', 'es']) {
      const t = await read(draft, null, d.slug, lang);
      expect(t.draft).toBe(true);
      expect(t.body).not.toMatch(/\{\{|undefined/);
      expect(t.summary.length).toBeGreaterThan(1);
    }
    expect((await read(draft, null, 'privacy-students')).body).toContain('[TO COMPLETE:');
    expect((await read(draft, null, 'privacy-students', 'es')).body).toContain('[POR COMPLETAR:');
    expect((await call(draft, 'GET', '/legal/documents/nothing', null)).status).toBe(404);
  });
  it('are never in force with a detail of the company missing', async () => {
    const { LEGAL_NUMBER: _, ...rest } = DETAILS;
    const app = await buildApp({ env: loadEnv({ NODE_ENV: 'test', DATABASE_URL: DB_URL, AI_MODE: 'mock', ...rest, LEGAL_IN_FORCE: 'true' }), db, ai: createMockAdapter() });
    expect((await call(app, 'GET', '/legal/documents', null)).body.inForce).toBe(false);
    await app.close();
    expect((await call(live, 'GET', '/legal/documents', null)).body.inForce).toBe(true);
  });
});

describe('signing', () => {
  it('records each document apart, with the text that was read, and gives a copy to the signer and the school only', async () => {
    expect((await mine(draft, ana)).docs.map((d) => d.slug)).toEqual(['privacy-staff', 'terms', 'ai']);
    const r = await sign(draft, ana, 'terms', 'signed', 'es');
    expect(r.status).toBe(201);
    expect((await mine(draft, ana)).docs.map((d) => !!d.current)).toEqual([false, true, false]);
    const copy = await call(draft, 'GET', `/legal/signatures/${r.body.id}/copy`, ana);
    expect(copy.headers['content-disposition']).toMatch(/^attachment; filename="treoo-terms-/);
    expect(copy.body).toContain('Full Name');
    expect(copy.body).toContain('BORRADOR');
    expect(copy.body).toContain((await read(draft, ana, 'terms', 'es')).hash);
    expect((await call(draft, 'GET', `/legal/signatures/${r.body.id}/copy`, olivia)).status).toBe(200);
    expect((await call(draft, 'GET', `/legal/signatures/${r.body.id}/copy`, lucia)).status).toBe(404);
    expect((await call(draft, 'GET', `/legal/signatures/${r.body.id}/copy`, noah)).status).toBe(404);
    expect((await call(draft, 'GET', `/legal/signatures/${r.body.id}/copy`, null)).status).toBe(401);
  });
  it('refuses a text that changed, a document of somebody else, an empty name and a wrong answer', async () => {
    const { hash } = await read(draft, ana, 'terms');
    const send = (b: object) => call(draft, 'POST', '/legal/sign', ana, { document: 'terms', lang: 'en', hash, decision: 'signed', name: 'Ana', ...b });
    expect((await send({ hash: 'a'.repeat(64) })).status).toBe(409);
    expect((await send({ name: '  ' })).status).toBe(400);
    expect((await send({ decision: 'yes' })).status).toBe(400);
    expect((await sign(draft, ana, 'dpa')).status).toBe(400);
    expect((await sign(draft, ana, 'cookies')).status).toBe(400);
    expect((await mine(draft, ana)).docs.every((d) => !d.current)).toBe(true);
  });
  it('a signed copy keeps the old text when the school changes its details, and escapes what people type', async () => {
    await call(live, 'PUT', '/legal/school', olivia, { ...SCHOOL, legalName: '<b>Old</b> name' });
    const { id } = (await sign(live, olivia, 'dpa')).body;
    await call(live, 'PUT', '/legal/school', olivia, SCHOOL);
    const copy = (await call(live, 'GET', `/legal/signatures/${id}/copy`, olivia)).body;
    expect(copy).toContain('&lt;b&gt;Old&lt;/b&gt; name');
    expect(copy).not.toContain('<b>Old');
  });
  it('one administrator signs for the school, after giving its details', async () => {
    expect((await sign(live, olivia, 'dpa')).status).toBe(409);
    expect((await call(live, 'PUT', '/legal/school', ana, SCHOOL)).status).toBe(403);
    await readySchool();
    const b = (await call(live, 'GET', '/legal/school', olivia)).body;
    expect(b.school).toEqual(SCHOOL);
    expect(b.people.some((p: { id: string }) => p.id === IDS.noah)).toBe(false);
    expect((await call(live, 'GET', '/legal/school', ana)).status).toBe(403);
  });
});

describe('when signing is required', () => {
  it('drafts stop nobody; in force, a real person signs first and a draft signature does not count', async () => {
    for (const d of ['privacy-staff', 'terms', 'ai']) await sign(draft, ana, d);
    expect(await must(draft, ana)).toBe(false);
    expect(await must(draft, lucia)).toBe(false);
    await readySchool();
    expect(await must(live, ana)).toBe(true);
    for (const d of ['privacy-staff', 'terms', 'ai']) await sign(live, ana, d);
    expect(await must(live, ana)).toBe(false);
  });
  it('waits for the school, and leaves the optional location out', async () => {
    await age(lucia, 'adult');
    for (const d of ['privacy-students', 'terms', 'ai']) expect((await sign(live, lucia, d)).status).toBe(201);
    expect(await must(live, lucia)).toBe(true);
    await readySchool();
    // The school's details are now in the text, but the version signed is the same one.
    expect(await must(live, lucia)).toBe(false);
  });
  it('never stops the shared demo accounts or somebody trying Treoo without a password', async () => {
    expect(await must(live, await login('mei@northbridge.demo'))).toBe(false);
    for (const role of ['teacher', 'student', 'admin']) {
      const r = await call(live, 'POST', '/try', null, { role });
      expect(r.status).toBeLessThan(300);
      expect(await must(live, r.sid!)).toBe(false);
    }
  });
});

describe('students under 18', () => {
  it('say their age once, and only the school corrects it', async () => {
    expect((await mine(live, lucia)).askAge).toBe(true);
    expect((await age(lucia, '13to17')).status).toBe(200);
    expect((await age(lucia, 'adult')).status).toBe(400);
    expect((await age(ana, 'adult')).status).toBe(403);
    expect((await call(live, 'PUT', `/legal/people/${IDS.noah}/age`, olivia, { band: 'adult' })).status).toBe(404);
    expect((await call(live, 'PUT', `/legal/people/${IDS.lucia}/age`, olivia, { band: 'under13' })).status).toBe(200);
  });
  it('sign their own version while the parent signs the rest with a link', async () => {
    await readySchool();
    expect((await call(live, 'POST', `/legal/people/${IDS.lucia}/guardian`, olivia, {})).status).toBe(400); // no age yet
    await age(lucia, 'under13');
    expect((await sign(live, lucia, 'privacy-children')).status).toBe(201);
    expect((await sign(live, lucia, 'terms')).status).toBe(400);
    expect((await call(live, 'POST', `/legal/people/${IDS.lucia}/guardian`, ana, {})).status).toBe(403);
    const old = await guardianLink(IDS.lucia), token = await guardianLink(IDS.lucia);
    expect((await call(live, 'POST', '/legal/guardian/open', null, { token: old })).status).toBe(404);
    const open = (await call(live, 'POST', '/legal/guardian/open', null, { token })).body;
    expect(open.docs.map((d: { slug: string }) => d.slug)).toEqual(['privacy-students', 'terms', 'ai', 'location']);
    expect((await asGuardian(token, 'terms', 'signed', {})).status).toBe(400); // who are you?
    expect((await asGuardian(token, 'privacy-children')).status).toBe(400);
    expect(await must(live, lucia)).toBe(true);
    let last = '';
    for (const d of ['privacy-students', 'terms', 'ai']) { const r = await asGuardian(token, d); expect(r.status).toBe(201); last = r.body.id; }
    expect(await must(live, lucia)).toBe(false);
    expect((await call(live, 'POST', '/legal/guardian/copy', null, { token, id: last })).body).toContain('Parent Name (Mother)');
    // The link gives nothing about anybody else.
    const other = (await sign(live, ana, 'terms')).body.id;
    expect((await call(live, 'POST', '/legal/guardian/copy', null, { token, id: other })).status).toBe(404);
    await db.execute(sql`update treoo.legal_guardian_link set expires_at = now() - interval '1 minute'`);
    expect((await call(live, 'POST', '/legal/guardian/open', null, { token })).status).toBe(404);
  });
  it('the secret of the link stays out of the server log', () => {
    expect(safeUrl('/guardian/abc-123?x=1')).toBe('/guardian/…?x=1');
  });
  it('the link stops when the student is an adult or leaves the school', async () => {
    await age(lucia, '13to17');
    const token = await guardianLink(IDS.lucia);
    await call(live, 'PUT', `/legal/people/${IDS.lucia}/age`, olivia, { band: 'adult' });
    expect((await call(live, 'POST', '/legal/guardian/open', null, { token })).status).toBe(404);
    await call(live, 'PUT', `/legal/people/${IDS.lucia}/age`, olivia, { band: '13to17' });
    await db.execute(sql`delete from treoo.membership where user_id = ${IDS.lucia}`);
    expect((await call(live, 'POST', '/legal/guardian/open', null, { token })).status).toBe(404);
  });
});

describe('location', () => {
  const HERE = { latitude: 53.3438, longitude: -6.2546, accuracyM: 20 };
  const arrive = async (app: FastifyInstance) => {
    await call(app, 'PUT', '/academy/sites/80000000-0000-4000-8000-000000000001/location', olivia, { latitude: HERE.latitude, longitude: HERE.longitude });
    const { id } = (await call(app, 'POST', '/sessions', ana, { groupId: IDS.groupB1, scheduledOn: localToday('Europe/Dublin'), topic: 'T' })).body;
    return (await call(app, 'POST', `/portal/sessions/${id}/check-in`, lucia, { position: HERE })).body.result;
  };
  it('in force, is not used without a yes', async () => {
    await age(lucia, 'adult');
    expect(await arrive(live)).toBe('unverified');
    expect((await sign(live, lucia, 'location', 'yes')).status).toBe(201);
    expect(await arrive(live)).toBe('at_school');
    await sign(live, lucia, 'location', 'no');
    expect(await arrive(live)).toBe('unverified');
  });
  it('as a draft, works as before until somebody says no', async () => {
    expect(await arrive(draft)).toBe('at_school');
    await age(lucia, 'adult');
    await sign(draft, lucia, 'location', 'no');
    expect(await arrive(draft)).toBe('unverified');
  });
  it('a child can turn it off alone, but only the parent turns it on', async () => {
    await age(lucia, '13to17');
    expect((await sign(live, lucia, 'location', 'yes')).status).toBe(400);
    const token = await guardianLink(IDS.lucia);
    expect((await asGuardian(token, 'location', 'yes')).status).toBe(201);
    expect(await arrive(live)).toBe('at_school');
    expect((await sign(live, lucia, 'location', 'no')).status).toBe(201);
    expect(await arrive(live)).toBe('unverified');
  });
});
