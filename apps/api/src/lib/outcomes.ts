import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { curriculumPlanTopic, curriculumTopic, curriculumUnit, enrollment, studentGroup } from '../db/schema.js';

export type OutcomeState = 'reached' | 'practising' | 'not_started';
export interface CourseGoal { id: string; title: string; objective: string | null }
export interface LatestOutcome { studentId: string; topicId: string; state: OutcomeState; evidence: string; recordedOn: string }

/** The goals a group works towards: its published course version, or the required topics of its level. */
export async function goalsOfGroup(db: Db, academyId: string, g: { planId: string | null; level: string | null }): Promise<CourseGoal[]> {
  if (g.planId) {
    return db.select({ id: curriculumPlanTopic.topicId, title: curriculumPlanTopic.topicTitle, objective: curriculumPlanTopic.objective })
      .from(curriculumPlanTopic).where(eq(curriculumPlanTopic.planId, g.planId)).orderBy(asc(curriculumPlanTopic.position));
  }
  if (!g.level) return [];
  return db.select({ id: curriculumTopic.id, title: curriculumTopic.title, objective: curriculumTopic.objective }).from(curriculumTopic)
    .innerJoin(curriculumUnit, eq(curriculumUnit.id, curriculumTopic.unitId))
    .where(and(eq(curriculumUnit.academyId, academyId), eq(curriculumUnit.level, g.level), eq(curriculumTopic.required, true), isNull(curriculumUnit.archivedAt), isNull(curriculumTopic.archivedAt)))
    .orderBy(asc(curriculumUnit.position), asc(curriculumTopic.position));
}

/** The last thing a teacher confirmed for each student and goal. Pass a student, or a group for all of its students. */
export async function latestOutcomes(db: Db, academyId: string, who: { studentId: string } | { groupId: string }): Promise<LatestOutcome[]> {
  const filter = 'studentId' in who ? sql`o.student_id = ${who.studentId}` : sql`o.student_id in (select e.student_id from treoo.enrollment e where e.academy_id = ${academyId} and e.group_id = ${who.groupId})`;
  const r = await db.execute<LatestOutcome & Record<string, unknown>>(sql`
    select distinct on (o.student_id, o.topic_id) o.student_id as "studentId", o.topic_id as "topicId", o.state, o.evidence, to_char(o.recorded_at, 'YYYY-MM-DD') as "recordedOn"
    from treoo.student_outcome o where o.academy_id = ${academyId} and ${filter}
    order by o.student_id, o.topic_id, o.recorded_at desc`);
  return r.rows;
}

/** Progress of one student in each of their courses. A course without goals has a total of 0: there is nothing to measure yet. */
export async function studentCourses(db: Db, academyId: string, studentId: string) {
  const groups = await db.select({ id: studentGroup.id, name: studentGroup.name, level: studentGroup.level, planId: studentGroup.planId }).from(enrollment)
    .innerJoin(studentGroup, eq(studentGroup.id, enrollment.groupId))
    .where(and(eq(enrollment.academyId, academyId), eq(enrollment.studentId, studentId))).orderBy(asc(studentGroup.name));
  const known = new Map((await latestOutcomes(db, academyId, { studentId })).map((o) => [o.topicId, o]));
  return Promise.all(groups.map(async (g) => {
    const goals = (await goalsOfGroup(db, academyId, g)).map((t) => {
      const o = known.get(t.id);
      const state: OutcomeState = o?.state ?? 'not_started';
      return { ...t, state, reachedOn: state === 'reached' ? o!.recordedOn : null, evidence: state === 'not_started' ? null : o!.evidence };
    });
    const count = (s: OutcomeState) => goals.filter((x) => x.state === s).length;
    return { groupId: g.id, groupName: g.name, level: g.level, total: goals.length, reached: count('reached'), practising: count('practising'), notStarted: count('not_started'), goals };
  }));
}
