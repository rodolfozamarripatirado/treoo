import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ctx } from '../auth/context.js';
import { hashPassword } from '../auth/password.js';
import type { Db } from '../db/client.js';
import { academy, appUser, authSession, enrollment, formerMember, membership, studentGroup } from '../db/schema.js';
import { readTrial } from '../db/seed-trial.js';
import { accountEmail, isShared, isTrial, mustRestore, usedElsewhere } from '../lib/accounts.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { invite } from '../lib/invitations.js';
import { parse, reqText, uuidParam } from '../lib/validate.js';

export const peopleRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.svc;

  app.get('/', async (req) => {
    const c = ctx(req, 'admin', 'teacher');
    const { role } = parse(z.object({ role: z.enum(['admin', 'teacher', 'student']).optional() }), req.query);
    return db.select({ id: appUser.id, displayName: appUser.displayName, email: appUser.email, role: membership.role })
      .from(membership).innerJoin(appUser, eq(appUser.id, membership.userId))
      .where(and(eq(membership.academyId, c.academyId), role ? eq(membership.role, role) : undefined))
      .orderBy(asc(appUser.displayName));
  });

  /** Admin adds a person to the academy (creates the account if the email is new). Someone who already has one is invited and must accept. */
  app.post('/', async (req, reply) => {
    const c = ctx(req, 'admin');
    const body = parse(z.object({
      displayName: reqText(120, 'Name'),
      email: z.string().trim().email('Enter a valid email.').max(200),
      role: z.enum(['admin', 'teacher', 'student']),
      password: z.string().min(10, 'Use at least 10 characters.').max(200).optional(),
    }), req.body);
    const email = accountEmail(req.auth!.email, body.email);
    const result = await db.transaction(async (tx) => {
      let [user] = await tx.select().from(appUser).where(sql`lower(${appUser.email}) = lower(${email})`);
      if (user) await mustRestore(tx, user.id, c.academyId);
      if (user && !isTrial(email)) return { invited: true as const, email: user.email, ...await invite(tx, { academyId: c.academyId, userId: user.id, role: body.role, invitedBy: c.userId }) };
      if (!user) {
        if (!body.password) throw conflict('Set a first password for this new account.');
        [user] = await tx.insert(appUser).values({ email, displayName: body.displayName, passwordHash: await hashPassword(body.password) }).returning();
      }
      const inserted = await tx.insert(membership).values({ academyId: c.academyId, userId: user!.id, role: body.role }).onConflictDoNothing().returning();
      if (!inserted.length) throw conflict('This person is already a member of the academy.');
      return { id: user!.id, displayName: user!.displayName, email: user!.email, role: body.role };
    });
    return reply.status(201).send(result);
  });

  type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
  /** One change of members at a time per school, so two administrators cannot remove each other. */
  const lockMembers = async (tx: Tx, academyId: string, adminId: string) => {
    await tx.select({ id: academy.id }).from(academy).where(eq(academy.id, academyId)).for('update');
    const [me] = await tx.select().from(membership).where(and(eq(membership.academyId, academyId), eq(membership.userId, adminId), eq(membership.role, 'admin')));
    if (!me) throw notFound('Person');
  };
  const member = async (tx: Tx, academyId: string, id: string) => {
    const [p] = await tx.select({ id: appUser.id, displayName: appUser.displayName, email: appUser.email, role: membership.role })
      .from(membership).innerJoin(appUser, eq(appUser.id, membership.userId)).where(and(eq(membership.academyId, academyId), eq(membership.userId, id)));
    if (!p) throw notFound('Person');
    return p;
  };

  /** People removed from the school who have not come back. */
  app.get('/former', async (req) => {
    const c = ctx(req, 'admin');
    return db.select({ id: appUser.id, displayName: appUser.displayName, email: appUser.email, role: formerMember.role, removedAt: formerMember.removedAt })
      .from(formerMember).innerJoin(appUser, eq(appUser.id, formerMember.userId))
      .where(and(eq(formerMember.academyId, c.academyId), sql`not exists (select 1 from treoo.membership m where m.academy_id = ${formerMember.academyId} and m.user_id = ${formerMember.userId})`))
      .orderBy(desc(formerMember.removedAt));
  });

  /** Corrects a name or an email. The email is the one the person signs in with. */
  app.put('/:id', async (req) => {
    const c = ctx(req, 'admin');
    const { id } = parse(uuidParam, req.params);
    const body = parse(z.object({ displayName: reqText(120, 'Name'), email: z.string().trim().email('Enter a valid email.').max(200) }), req.body);
    return db.transaction(async (tx) => {
      await lockMembers(tx, c.academyId, c.userId);
      const p = await member(tx, c.academyId, id);
      if (await usedElsewhere(tx, id, c.academyId)) throw conflict('This person also uses Treoo in another school, so their name and email cannot be changed from here.');
      let email = p.email;
      if (body.email.toLowerCase() !== p.email.toLowerCase()) {
        if (isShared(p.email)) throw badRequest('This demo account is shared. You can change the name, but not the email.');
        if (readTrial(p.email)) throw badRequest('This is a made-up person of the trial school. You can change the name, but not the email.');
        email = accountEmail(req.auth!.email, body.email);
        if (readTrial(email.toLowerCase())) throw badRequest('That email cannot be used here.');
        const [taken] = await tx.select({ id: appUser.id }).from(appUser).where(and(sql`lower(${appUser.email}) = lower(${email})`, sql`${appUser.id} <> ${id}`));
        if (taken) throw conflict('That email is already in use.');
      }
      await tx.update(appUser).set({ displayName: body.displayName, email }).where(eq(appUser.id, id));
      return { id, displayName: body.displayName, email, role: p.role };
    }).catch((e: { code?: string; cause?: { code?: string } }) => {
      if ((e.cause?.code ?? e.code) === '23505') throw conflict('That email is already in use.');
      throw e;
    });
  });

  /** Takes away the access to the school. Attendance, pay, marks and notes stay. */
  app.delete('/:id', async (req) => {
    const c = ctx(req, 'admin');
    const { id } = parse(uuidParam, req.params);
    if (id === c.userId) throw badRequest('You cannot remove yourself. Ask another admin.');
    await db.transaction(async (tx) => {
      await lockMembers(tx, c.academyId, c.userId);
      const p = await member(tx, c.academyId, id);
      if (['ana', 'sam', 'olivia'].includes(readTrial(p.email)?.who ?? '')) throw badRequest('This person is needed to try the school from every side.');
      const teaches = await tx.select({ name: studentGroup.name }).from(studentGroup).where(and(eq(studentGroup.academyId, c.academyId), eq(studentGroup.teacherId, id))).orderBy(asc(studentGroup.name));
      if (teaches.length) throw conflict(`${p.displayName} still teaches ${teaches.map((g) => g.name).join(', ')}. Open Groups and choose another teacher first.`);
      const left = await tx.delete(enrollment).where(and(eq(enrollment.academyId, c.academyId), eq(enrollment.studentId, id))).returning({ id: enrollment.groupId });
      const v = { role: p.role, groupIds: left.map((g) => g.id), removedBy: c.userId, removedAt: new Date() };
      await tx.insert(formerMember).values({ academyId: c.academyId, userId: id, ...v }).onConflictDoUpdate({ target: [formerMember.academyId, formerMember.userId], set: v });
      await tx.delete(membership).where(and(eq(membership.academyId, c.academyId), eq(membership.userId, id)));
      await tx.delete(authSession).where(and(eq(authSession.academyId, c.academyId), eq(authSession.userId, id)));
    });
    return { ok: true };
  });

  /** Undoes a removal: same role, and the groups that still exist. */
  app.post('/:id/restore', async (req) => {
    const c = ctx(req, 'admin');
    const { id } = parse(uuidParam, req.params);
    await db.transaction(async (tx) => {
      await lockMembers(tx, c.academyId, c.userId);
      const [f] = await tx.delete(formerMember).where(and(eq(formerMember.academyId, c.academyId), eq(formerMember.userId, id))).returning();
      if (!f) throw notFound('Person');
      const back = await tx.insert(membership).values({ academyId: c.academyId, userId: id, role: f.role }).onConflictDoNothing().returning();
      if (!back.length || !f.groupIds.length) return;
      const groups = await tx.select({ id: studentGroup.id }).from(studentGroup).where(and(eq(studentGroup.academyId, c.academyId), inArray(studentGroup.id, f.groupIds)));
      if (groups.length) await tx.insert(enrollment).values(groups.map((g) => ({ academyId: c.academyId, groupId: g.id, studentId: id }))).onConflictDoNothing();
    });
    return { ok: true };
  });
};
