import { and, desc, eq } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { OBSERVATION_CRITERIA, appUser, studentGroup, teacherFeedback, teacherObservation } from '../db/schema.js';

/** Below this number of different students, opinions stay hidden: with fewer, it is easy to guess who wrote them. */
export const MIN_FEEDBACK = 3;

export const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
export const observationAverage = (s: Record<string, number>) => mean(OBSERVATION_CRITERIA.map((c) => s[c]!).filter((x) => x != null));

/** Student opinions of a teacher as totals. Never returns who answered, nor the class or date of a comment. */
export async function feedbackSummary(db: Db, academyId: string, teacherId: string) {
  const rows = await db.select({ studentId: teacherFeedback.studentId, rating: teacherFeedback.rating, comment: teacherFeedback.comment })
    .from(teacherFeedback).where(and(eq(teacherFeedback.academyId, academyId), eq(teacherFeedback.teacherId, teacherId)));
  const students = new Set(rows.map((r) => r.studentId)).size;
  if (students < MIN_FEEDBACK) return { students, minimum: MIN_FEEDBACK, average: null, answers: null, distribution: null, comments: [] as string[] };
  return {
    students, minimum: MIN_FEEDBACK, answers: rows.length,
    average: mean(rows.map((r) => r.rating)),
    /** Answers with 1, 2, 3, 4 and 5. */
    distribution: [1, 2, 3, 4, 5].map((n) => rows.filter((r) => r.rating === n).length),
    // Alphabetical, so the order says nothing about who wrote each one or when.
    comments: rows.map((r) => r.comment).filter((x): x is string => !!x).sort((a, b) => a.localeCompare(b)),
  };
}

export async function observations(db: Db, academyId: string, teacherId: string, onlyShared = false) {
  const rows = await db.select({ o: teacherObservation, observerName: appUser.displayName, groupName: studentGroup.name })
    .from(teacherObservation).innerJoin(appUser, eq(appUser.id, teacherObservation.observerId))
    .leftJoin(studentGroup, eq(studentGroup.id, teacherObservation.groupId))
    .where(and(eq(teacherObservation.academyId, academyId), eq(teacherObservation.teacherId, teacherId), onlyShared ? eq(teacherObservation.sharedWithTeacher, true) : undefined))
    .orderBy(desc(teacherObservation.observedOn), desc(teacherObservation.createdAt));
  return rows.map(({ o, observerName, groupName }) => ({
    id: o.id, observedOn: o.observedOn, observerName, groupName, scores: o.scores, average: observationAverage(o.scores),
    strengths: o.strengths, nextSteps: o.nextSteps, sharedWithTeacher: o.sharedWithTeacher,
  }));
}
