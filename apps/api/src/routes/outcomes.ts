import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ctx, type Ctx } from '../auth/context.js';
import { appUser, attendance, classSession, curriculumTopic, enrollment, lesson, studentOutcome } from '../db/schema.js';
import { getManagedGroup, isEnrolled } from '../lib/access.js';
import { badRequest, notFound } from '../lib/errors.js';
import { goalsOfGroup, latestOutcomes, studentCourses } from '../lib/outcomes.js';
import { parse, reqText, uuidParam } from '../lib/validate.js';

/** Goals of the course a teacher confirms student by student, always with how they know. */
export const outcomeRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.svc;

  const classGoal = async (c: Ctx, id: string) => {
    const [r] = await db.select({ s: classSession, guide: lesson.teacherGuide, topicId: curriculumTopic.id, title: curriculumTopic.title, topicObjective: curriculumTopic.objective, objective: lesson.objective })
      .from(classSession).leftJoin(lesson, eq(lesson.id, classSession.lessonId)).leftJoin(curriculumTopic, eq(curriculumTopic.id, lesson.curriculumTopicId))
      .where(and(eq(classSession.id, id), eq(classSession.academyId, c.academyId)));
    if (!r) throw notFound('Class');
    const g = await getManagedGroup(db, c, r.s.groupId);
    const inCourse = r.topicId ? (await goalsOfGroup(db, c.academyId, g)).some((t) => t.id === r.topicId) : false;
    return { ...r, inCourse };
  };

  /** The goal of a class and where each student stands. No goal when the class is not linked to the group's course. */
  app.get('/session/:id', async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const { id } = parse(uuidParam, req.params);
    const r = await classGoal(c, id);
    if (!r.topicId || !r.inCourse) return { goal: null, students: [] };
    const known = new Map((await latestOutcomes(db, c.academyId, { groupId: r.s.groupId })).filter((o) => o.topicId === r.topicId).map((o) => [o.studentId, o]));
    const students = await db.select({ id: appUser.id, displayName: appUser.displayName }).from(enrollment)
      .innerJoin(appUser, eq(appUser.id, enrollment.studentId)).where(and(eq(enrollment.groupId, r.s.groupId), eq(enrollment.academyId, c.academyId))).orderBy(appUser.displayName);
    return {
      goal: { topicId: r.topicId, title: r.title, objective: r.topicObjective ?? r.objective, check: r.guide?.goalCheck?.trim() || null },
      students: students.map((s) => ({ ...s, state: known.get(s.id)?.state ?? 'not_started' })),
    };
  });

  /** Saves only what changed, so closing a class twice does not repeat the history. */
  app.put('/session/:id', async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const { id } = parse(uuidParam, req.params);
    const { records } = parse(z.object({ records: z.array(z.object({ studentId: z.string().uuid(), state: z.enum(['reached', 'practising']) })).max(500) }), req.body);
    const r = await classGoal(c, id);
    if (!r.topicId || !r.inCourse) throw badRequest('This class is not linked to a goal of the course.');
    const topicId = r.topicId;
    if (r.s.status !== 'delivered') throw badRequest('Close the class first.');
    const roster = new Set((await db.select({ id: enrollment.studentId }).from(enrollment).where(and(eq(enrollment.groupId, r.s.groupId), eq(enrollment.academyId, c.academyId)))).map((x) => x.id));
    const came = new Set((await db.select({ id: attendance.studentId, status: attendance.status }).from(attendance).where(and(eq(attendance.sessionId, id), eq(attendance.academyId, c.academyId))))
      .filter((a) => a.status === 'present' || a.status === 'late').map((a) => a.id));
    const unique = [...new Map(records.map((x) => [x.studentId, x])).values()];
    if (unique.some((x) => !roster.has(x.studentId))) throw badRequest('A student is not in this group.');
    if (unique.some((x) => !came.has(x.studentId))) throw badRequest('Only students who came to the class can show its goal.');
    const known = new Map((await latestOutcomes(db, c.academyId, { groupId: r.s.groupId })).filter((o) => o.topicId === topicId).map((o) => [o.studentId, o.state]));
    const changed = unique.filter((x) => known.get(x.studentId) !== x.state);
    if (changed.length) {
      await db.insert(studentOutcome).values(changed.map((x) => ({
        academyId: c.academyId, studentId: x.studentId, topicId, groupId: r.s.groupId, sessionId: id, state: x.state, recordedBy: c.userId,
        // The student reads this, so it never quotes the teacher's private guide.
        evidence: x.state === 'practising' ? 'Your teacher saw you practising this in class.' : 'Your teacher saw you do this in class.',
      })));
    }
    return { saved: changed.length };
  });

  /** How many goals of the course each student of a group has reached. */
  app.get('/group/:id', async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const { id } = parse(uuidParam, req.params);
    const g = await getManagedGroup(db, c, id);
    const goals = new Set((await goalsOfGroup(db, c.academyId, g)).map((t) => t.id));
    const students: Record<string, number> = {};
    for (const o of await latestOutcomes(db, c.academyId, { groupId: id })) if (o.state === 'reached' && goals.has(o.topicId)) students[o.studentId] = (students[o.studentId] ?? 0) + 1;
    return { total: goals.size, reached: students };
  });

  /** A student's courses. Teachers only see the groups they teach. */
  app.get('/student/:id', async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const { id } = parse(uuidParam, req.params);
    const courses = await studentCourses(db, c.academyId, id);
    const mine = [];
    for (const x of courses) if (await getManagedGroup(db, c, x.groupId).then(() => true, () => false)) mine.push(x);
    if (!mine.length) throw notFound('Student');
    return { courses: mine };
  });

  /** One goal of one student, changed outside a class. It always needs the reason. */
  app.put('/student/:id', async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const { id } = parse(uuidParam, req.params);
    const b = parse(z.object({ groupId: z.string().uuid(), topicId: z.string().uuid(), state: z.enum(['reached', 'practising', 'not_started']), evidence: reqText(500, 'How you know') }), req.body);
    const g = await getManagedGroup(db, c, b.groupId);
    if (!(await isEnrolled(db, c, b.groupId, id))) throw notFound('Student');
    if (!(await goalsOfGroup(db, c.academyId, g)).some((t) => t.id === b.topicId)) throw badRequest('This goal is not part of the course of the group.');
    await db.insert(studentOutcome).values({ academyId: c.academyId, studentId: id, topicId: b.topicId, groupId: b.groupId, state: b.state, evidence: b.evidence, recordedBy: c.userId });
    return { courses: (await studentCourses(db, c.academyId, id)).filter((x) => x.groupId === b.groupId) };
  });
};
