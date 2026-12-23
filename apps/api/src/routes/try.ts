import { and, eq, inArray, notExists, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { hashToken, COOKIE_NAME, openSession } from '../auth/context.js';
import { appUser, authSession, membership } from '../db/schema.js';
import { createTrial, readTrial, TRIAL_GUESTS, TRIAL_ROLES, trialEmail, type TrialRole } from '../db/seed-trial.js';
import { HttpError, conflict, forbidden, notFound } from '../lib/errors.js';
import { isValidTimeZone } from '../lib/schedule.js';
import { optText, parse } from '../lib/validate.js';

/** Stops an open installation from filling its disk with copies. */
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

  // A whole class usually shares one connection, so the limit is generous.
  app.post('/', limit(40), async (req, reply) => {
    const b = parse(z.object({ role, name: optText(40), timezone: z.string().max(60).refine(isValidTimeZone).catch('UTC') }), req.body);
    const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(appUser).where(sql`${appUser.email} like 'olivia@%.try'`)) as [{ n: number }];
    if (n >= MAX_COPIES) throw new HttpError(503, 'try_full', 'Too many people have tried Treoo here. Ask whoever invited you to make room.');
    const t = await createTrial(db, b);
    await openSession(db, env, req, reply, t.userId, t.academyId);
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
    const old = req.cookies[COOKIE_NAME];
    if (old) await db.delete(authSession).where(eq(authSession.tokenHash, hashToken(old)));
    return { ok: true };
  });

  /** A second person joins as a student of the same school, with the link its teacher shared. */
  app.post('/join', limit(40), async (req, reply) => {
    const b = parse(z.object({ code: z.string().regex(/^[a-z0-9]{12}$/, 'This link is not complete. Ask for it again.'), name: optText(40) }), req.body);
    const mine = readTrial(req.auth?.email);
    if (mine?.code === b.code) return { ok: true };
    const seat = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`try:${b.code}`}))`);
      if (!(await tx.select({ id: appUser.id }).from(appUser).where(eq(sql`lower(${appUser.email})`, trialEmail('ana', b.code)))).length) throw notFound('School');
      const [u] = await tx.select({ id: appUser.id, academyId: membership.academyId }).from(appUser).innerJoin(membership, eq(membership.userId, appUser.id))
        .where(and(inArray(appUser.email, TRIAL_GUESTS.map((g) => trialEmail(g, b.code))), notExists(tx.select().from(authSession).where(eq(authSession.userId, appUser.id)))))
        .orderBy(appUser.email).limit(1);
      if (!u) throw conflict('This class is full. Ask the teacher to start a new one.');
      // Taking the seat and signing in go together, so two people never get the same one.
      if (b.name) await tx.update(appUser).set({ displayName: b.name }).where(eq(appUser.id, u.id));
      await openSession(tx as unknown as typeof db, env, req, reply, u.id, u.academyId);
      return u;
    });
    return reply.status(201).send({ ok: !!seat });
  });
};
