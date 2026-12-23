import { and, asc, eq, gt, ne } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ctx, hashToken } from '../auth/context.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { academy, appUser, authSession, candidate, invitation, membership } from '../db/schema.js';
import { isShared } from '../lib/accounts.js';
import { HttpError, badRequest, forbidden, notFound } from '../lib/errors.js';
import { finishHire } from '../lib/invitations.js';
import { parse, uuidParam } from '../lib/validate.js';

const Token = z.string().regex(/^[\w-]{43}$/, 'This link is not complete. Ask for it again.');
const gone = () => new HttpError(404, 'not_found', 'This invitation doesn’t work any more. Ask the school for a new one.');

export const invitationRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.svc;
  const limit = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };

  /** Invitations nobody has answered yet. */
  app.get('/', async (req) => {
    const c = ctx(req, 'admin');
    return db.select({ id: invitation.id, email: appUser.email, role: invitation.role, expiresAt: invitation.expiresAt })
      .from(invitation).innerJoin(appUser, eq(appUser.id, invitation.userId))
      .where(eq(invitation.academyId, c.academyId)).orderBy(asc(invitation.createdAt));
  });

  app.delete('/:id', async (req) => {
    const c = ctx(req, 'admin');
    const { id } = parse(uuidParam, req.params);
    const [r] = await db.delete(invitation).where(and(eq(invitation.id, id), eq(invitation.academyId, c.academyId))).returning({ id: invitation.id });
    if (!r) throw notFound('Invitation');
    return { ok: true };
  });

  /** What the person sees after opening the link. The secret travels in the body, so it stays out of the server log. */
  app.post('/open', limit, async (req) => {
    const { token } = parse(z.object({ token: Token }), req.body);
    const [i] = await db.select({ userId: invitation.userId, role: invitation.role, academyName: academy.name, passwordOwn: appUser.passwordOwn, email: appUser.email })
      .from(invitation).innerJoin(academy, eq(academy.id, invitation.academyId)).innerJoin(appUser, eq(appUser.id, invitation.userId))
      .where(and(eq(invitation.tokenHash, hashToken(token)), gt(invitation.expiresAt, new Date())));
    if (!i) throw gone();
    const mine = req.auth?.userId === i.userId;
    return { academyName: i.academyName, role: i.role, signedIn: !!req.auth, mine, newPassword: mine && !i.passwordOwn && !isShared(i.email) };
  });

  /**
   * Joining takes both the link and the person's own account. A first password was written by an administrator of
   * another school, who could still use it, so it is changed before the account reaches one more school.
   */
  app.post('/accept', limit, async (req) => {
    const a = req.auth;
    if (!a) throw new HttpError(401, 'unauthenticated', 'Please sign in to continue.');
    const b = parse(z.object({ token: Token, password: z.string().min(10, 'Use at least 10 characters.').max(200).optional() }), req.body);
    const academyId = await db.transaction(async (tx) => {
      const [i] = await tx.select().from(invitation).where(and(eq(invitation.tokenHash, hashToken(b.token)), gt(invitation.expiresAt, new Date()))).for('update');
      if (!i) throw gone();
      if (i.userId !== a.userId) throw forbidden('This invitation is for another account. Sign out and sign in with the account the school invited.');
      const [user] = await tx.select().from(appUser).where(eq(appUser.id, a.userId)).for('update');
      if (!user!.passwordOwn && !isShared(user!.email)) {
        if (!b.password) throw badRequest('Choose a new password first.');
        if (await verifyPassword(user!.passwordHash, b.password)) throw badRequest('Choose a password different from the one you have now.');
        await tx.update(appUser).set({ passwordHash: await hashPassword(b.password), passwordOwn: true }).where(eq(appUser.id, a.userId));
        await tx.delete(authSession).where(and(eq(authSession.userId, a.userId), ne(authSession.tokenHash, a.tokenHash)));
      }
      if (i.candidateId) {
        const [p] = await tx.select().from(candidate).where(eq(candidate.id, i.candidateId)).for('update');
        if (!p || p.stage === 'rejected' || p.stage === 'hired') throw gone();
        await finishHire(tx, p, a.userId, i.hiredOn!);
      }
      await tx.insert(membership).values({ academyId: i.academyId, userId: a.userId, role: i.role }).onConflictDoNothing();
      await tx.delete(invitation).where(eq(invitation.id, i.id));
      await tx.update(authSession).set({ academyId: i.academyId }).where(eq(authSession.tokenHash, a.tokenHash));
      return i.academyId;
    });
    return { academyId };
  });
};
