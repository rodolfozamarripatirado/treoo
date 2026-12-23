import { and, eq } from 'drizzle-orm';
import { hashToken, newToken, type Role } from '../auth/context.js';
import type { Db } from '../db/client.js';
import { candidate, invitation, membership, teacherProfile } from '../db/schema.js';
import { conflict } from './errors.js';

type Tx = Pick<Db, 'select' | 'insert' | 'update' | 'delete'>;
const DAYS = 14;

/**
 * Leaves an invitation for somebody who already has an account and returns its secret, shown only this once.
 * Asking again replaces the earlier link.
 */
export async function invite(db: Tx, v: { academyId: string; userId: string; role: Role; invitedBy: string; candidateId?: string; hiredOn?: string }) {
  const [m] = await db.select({ role: membership.role }).from(membership).where(and(eq(membership.academyId, v.academyId), eq(membership.userId, v.userId)));
  if (m) throw conflict('This person is already a member of the academy.');
  const token = newToken();
  const set = {
    role: v.role, invitedBy: v.invitedBy, candidateId: v.candidateId ?? null, hiredOn: v.hiredOn ?? null,
    tokenHash: hashToken(token), expiresAt: new Date(Date.now() + DAYS * 86_400_000),
  };
  await db.insert(invitation).values({ academyId: v.academyId, userId: v.userId, ...set }).onConflictDoUpdate({ target: [invitation.academyId, invitation.userId], set });
  return { token };
}

/** The candidate becomes a teacher: a profile with what is already known. */
export async function finishHire(db: Tx, p: typeof candidate.$inferSelect, userId: string, hiredOn: string) {
  const known = { status: 'active' as const, hiredOn, endedOn: null, phone: p.phone, englishLevel: p.englishLevel, certifications: p.certifications, experienceYears: p.experienceYears };
  await db.insert(teacherProfile).values({ academyId: p.academyId, userId, ...known })
    .onConflictDoUpdate({ target: [teacherProfile.academyId, teacherProfile.userId], set: known });
  await db.update(candidate).set({ stage: 'hired', hiredUserId: userId, updatedAt: new Date() }).where(eq(candidate.id, p.id));
}
