import { and, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { hashToken, COOKIE_NAME, openSession } from '../auth/context.js';
import { appUser, authSession, enrollment, membership, studentGroup } from '../db/schema.js';
import { createTrial, readTrial, TRIAL_GUESTS, TRIAL_ROLES, trialEmail, type TrialRole } from '../db/seed-trial.js';
import { HttpError, conflict, forbidden, notFound } from '../lib/errors.js';
import { isValidTimeZone } from '../lib/schedule.js';
import { optText, parse } from '../lib/validate.js';

/** Copies in use at once. A copy nobody is signed in to does not count: it has no password, so nobody can return to it. */
const MAX_COPIES = 500;
const HOSTS: readonly string[] = Object.values(TRIAL_ROLES);
const role = z.enum(['teacher', 'student', 'admin']);

/** Trying Treoo without an account: a private copy of the demo school, seen as a teacher, a student or the school. */
export const tryRoutes: FastifyPluginAsync = async (app) => {
  const { db, env } = app.svc;
  const enabled = env.DEMO_TRY === 'true';
  app.addHook('preHandler', async (req) => { if (!enabled && req.method !== 'GET') throw notFound('Page'); });
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: '10 minutes' } } });

  const person = async (who: string, code: string) => {
    const [u] = await db.select({ id: appUser.id, academyId: membership.academyId }).from(appUser)
      .innerJoin(membership, eq(membership.userId, appUser.id)).where(eq(sql`lower(${appUser.email})`, trialEmail(who, code))).limit(1);
    return u;
  };

  /** Whether trying is possible here, and which copy this person is in. Only the person who opened it can change role. */
  app.get('/', async (req) => {
    const t = enabled ? readTrial(req.auth?.email) : null;
    return { enabled, trial: t && (HOSTS.includes(t.who) ? { host: true, code: t.code } : { host: false, code: null }) };
  });

  // Copies opened by each connection today, so one person cannot use up the places of everybody.
  let day = '';
  const opened = new Map<string, number>();
  const today = () => {
    const d = new Date().toISOString().slice(0, 10);
    if (d !== day) { day = d; opened.clear(); }
    return opened;
  };
  const leaveOld = async (req: FastifyRequest) => {
    const old = req.cookies[COOKIE_NAME];
    if (old) await db.delete(authSession).where(eq(authSession.tokenHash, hashToken(old)));
  };

  // A whole class usually shares one connection, so the limit is generous.
  app.post('/', limit(40), async (req, reply) => {
    const b = parse(z.object({ role, name: optText(40), timezone: z.string().max(60).refine(isValidTimeZone).catch('UTC') }), req.body);
    if ((today().get(req.ip) ?? 0) >= env.TRY_DAILY) throw new HttpError(429, 'try_daily', 'You have opened many practice schools today. Come back tomorrow, or go on with one you already have open.');
    const [{ n }] = (await db.select({ n: sql<number>`count(distinct ${authSession.academyId})::int` }).from(authSession).innerJoin(appUser, eq(appUser.id, authSession.userId))
      .where(sql`${appUser.email} like '%.try' and ${authSession.expiresAt} > now()`)) as [{ n: number }];
    if (n >= MAX_COPIES) throw new HttpError(503, 'try_full', 'Too many people have tried Treoo here. Ask whoever invited you to make room.');
    today().set(req.ip, (today().get(req.ip) ?? 0) + 1);
    const t = await createTrial(db, b);
    await openSession(db, env, req, reply, t.userId, t.academyId);
    if (readTrial(req.auth?.email)) await leaveOld(req);
    return reply.status(201).send({ ok: true });
  });

  /** See the same school from another side. */
  app.post('/switch', async (req, reply) => {
    const t = readTrial(req.auth?.email);
    if (!t || !HOSTS.includes(t.who)) throw forbidden();
    const b = parse(z.object({ role }), req.body);
    const u = await person(TRIAL_ROLES[b.role as TrialRole], t.code);
    if (!u) throw notFound('School');
    await openSession(db, env, req, reply, u.id, u.academyId);
    await leaveOld(req);
    return { ok: true };
  });

  /** A second person joins as a student of the same school, with the link its teacher shared. */
  app.post('/join', limit(40), async (req, reply) => {
    const b = parse(z.object({ code: z.string().regex(/^[a-z0-9]{12}$/, 'This link is not complete. Ask for it again.'), name: optText(40) }), req.body);
    const mine = readTrial(req.auth?.email);
    if (mine?.code === b.code) return { ok: true };
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`try:${b.code}`}))`);
      const [g] = await tx.select({ groupId: studentGroup.id, academyId: studentGroup.academyId }).from(studentGroup).innerJoin(appUser, eq(appUser.id, studentGroup.teacherId))
        .where(and(eq(sql`lower(${appUser.email})`, trialEmail('ana', b.code)), eq(studentGroup.level, 'B1+'))).limit(1);
      if (!g) throw new HttpError(404, 'not_found', 'This link doesn’t work any more. Ask your teacher for a new one.');
      const [{ n }] = (await tx.select({ n: sql<number>`count(*)::int` }).from(appUser).where(sql`${appUser.email} like ${`guest%@${b.code}.try`}`)) as [{ n: number }];
      if (n >= TRIAL_GUESTS) throw conflict('This class is full. Ask the teacher to start a new one.');
      const [u] = await tx.insert(appUser).values({ email: trialEmail(`guest${n + 1}`, b.code), displayName: b.name ?? `Student ${n + 1}`, passwordHash: '!' }).returning({ id: appUser.id });
      await tx.insert(membership).values({ academyId: g.academyId, userId: u!.id, role: 'student' });
      await tx.insert(enrollment).values({ academyId: g.academyId, groupId: g.groupId, studentId: u!.id });
      await openSession(tx as unknown as typeof db, env, req, reply, u!.id, g.academyId);
    });
    return reply.status(201).send({ ok: true });
  });
};
