import { and, asc, eq, gte, inArray, ne, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ctx, type Ctx } from '../auth/context.js';
import { attendance, attendanceCheckIn, classSession, enrollment, room, site, studentGroup } from '../db/schema.js';
import { classMoment, locate, suggestedStatus } from '../lib/check-in.js';
import { dailyState } from '../lib/daily-practice.js';
import { conflict, notFound } from '../lib/errors.js';
import { locationAllowed } from '../lib/legal.js';
import { achievements, practiceDays, rhythm } from '../lib/motivation.js';
import { academyTimeZone, localToday } from '../lib/schedule.js';
import { parse, uuidParam } from '../lib/validate.js';

/** The student's start page, arrival check-in and path through the course. */
export const studentHomeRoutes: FastifyPluginAsync = async (app) => {
  const { db, env } = app.svc;
  const mayLocate = (email: string, c: Ctx) => locationAllowed(db, env, { email, academyId: c.academyId, userId: c.userId });

  /** Upcoming classes of my groups, soonest first. The class is held at the room's site, or else the group's. */
  const myClasses = (c: Ctx, from: string, sessionId?: string) => db.select({
    id: classSession.id, scheduledOn: classSession.scheduledOn, startTime: classSession.startTime, endTime: classSession.endTime,
    topic: classSession.topic, status: classSession.status, groupName: studentGroup.name, roomName: room.name, siteName: site.name,
    latitude: site.latitude, longitude: site.longitude, radiusM: site.checkInRadiusM,
    attendance: attendance.status, checkIn: attendanceCheckIn.result, checkedInAt: attendanceCheckIn.checkedInAt,
  }).from(classSession)
    .innerJoin(studentGroup, eq(studentGroup.id, classSession.groupId))
    .innerJoin(enrollment, and(eq(enrollment.groupId, classSession.groupId), eq(enrollment.studentId, c.userId), eq(enrollment.academyId, c.academyId)))
    .leftJoin(room, eq(room.id, classSession.roomId))
    .leftJoin(site, eq(site.id, sql`coalesce(${room.siteId}, ${studentGroup.siteId})`))
    .leftJoin(attendance, and(eq(attendance.sessionId, classSession.id), eq(attendance.studentId, c.userId)))
    .leftJoin(attendanceCheckIn, and(eq(attendanceCheckIn.sessionId, classSession.id), eq(attendanceCheckIn.studentId, c.userId)))
    .where(and(eq(classSession.academyId, c.academyId), ne(classSession.status, 'cancelled'), gte(classSession.scheduledOn, from), sessionId ? eq(classSession.id, sessionId) : undefined))
    .orderBy(asc(classSession.scheduledOn), sql`${classSession.startTime} asc nulls last`)
    .limit(20);

  app.get('/home', async (req) => {
    const c = ctx(req, 'student');
    const tz = await academyTimeZone(db, c.academyId);
    const today = localToday(tz);
    const next = (await myClasses(c, today)).map((s) => ({ s, moment: classMoment(s, tz) }))
      // Once the teacher closes the class it is finished, even if its hour has not ended.
      .find(({ s, moment }) => moment !== 'over' && s.status !== 'delivered');
    const tasks = await db.execute<{ n: number }>(sql`
      select count(*)::int as n from treoo.assignment a
      join treoo.enrollment e on e.group_id = a.group_id and e.student_id = ${c.userId}
      where a.academy_id = ${c.academyId}
        and not exists (select 1 from treoo.attempt t where t.assignment_id = a.id and t.student_id = ${c.userId})`);
    const view = next && {
      id: next.s.id, scheduledOn: next.s.scheduledOn, startTime: next.s.startTime?.slice(0, 5) ?? null, endTime: next.s.endTime?.slice(0, 5) ?? null,
      topic: next.s.topic, groupName: next.s.groupName, roomName: next.s.roomName, siteName: next.s.siteName,
      canCheckIn: next.moment === 'open' && !next.s.attendance, usesLocation: next.s.latitude !== null && next.s.longitude !== null && await mayLocate(req.auth!.email, c),
      attendance: next.s.attendance, checkIn: next.s.checkIn, checkedInAt: next.s.checkedInAt,
    };
    return { today, class: view ?? null, tasksToDo: tasks.rows[0]!.n, daily: await dailyState(db, c, today), rhythm: rhythm(await practiceDays(db, c.academyId, c.userId, tz), today) };
  });

  /** My practice habit and what I have achieved. Worked out from my answers each time, so nothing can get out of step. */
  app.get('/achievements', async (req) => {
    const c = ctx(req, 'student');
    const tz = await academyTimeZone(db, c.academyId);
    const today = localToday(tz);
    const days = await practiceDays(db, c.academyId, c.userId, tz);
    return { today, rhythm: rhythm(days, today), achievements: await achievements(db, c.academyId, c.userId, tz, days) };
  });

  /**
   * "I'm here". With a position, the server compares it with the site and forgets it: only the result is stored.
   * Without one, the student can still tell the teacher, who sees it as not verified.
   */
  app.post('/sessions/:id/check-in', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const c = ctx(req, 'student');
    const { id } = parse(uuidParam, req.params);
    const { position } = parse(z.object({ position: z.object({
      latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), accuracyM: z.number().min(0).max(1_000_000),
    }).nullable().default(null) }), req.body ?? {});
    const tz = await academyTimeZone(db, c.academyId);
    const [s] = await myClasses(c, localToday(tz), id);
    if (!s) throw notFound('Class');
    if (s.attendance) throw conflict('Your teacher has already taken attendance for this class.');
    const moment = classMoment(s, tz);
    if (moment !== 'open') throw conflict(moment === 'later' ? 'You can check in from 15 minutes before the class.' : 'This class has finished. Ask your teacher to add you.');

    let result: 'at_school' | 'unverified' = 'unverified';
    if (position && s.latitude !== null && s.longitude !== null && await mayLocate(req.auth!.email, c)) {
      const where = locate(position, { latitude: s.latitude, longitude: s.longitude, radiusM: s.radiusM! });
      // Nothing is stored about a student who is somewhere else.
      if (where !== 'at_school') return { result: where };
      result = 'at_school';
    }
    // A verified arrival replaces an unverified one, never the other way round.
    const values = { result, suggested: suggestedStatus(s, tz), checkedInAt: new Date() };
    await db.insert(attendanceCheckIn).values({ academyId: c.academyId, sessionId: id, studentId: c.userId, ...values })
      .onConflictDoUpdate({
        target: [attendanceCheckIn.sessionId, attendanceCheckIn.studentId], set: values,
        setWhere: sql`${attendanceCheckIn.result} = 'unverified' and ${result} = 'at_school'`,
      });
    const [saved] = await db.select({ result: attendanceCheckIn.result, checkedInAt: attendanceCheckIn.checkedInAt }).from(attendanceCheckIn)
      .where(and(eq(attendanceCheckIn.sessionId, id), eq(attendanceCheckIn.studentId, c.userId)));
    return saved;
  });

  /** The course as a staircase: every topic of my group's curriculum version, and which ones we have had in class. */
  app.get('/path', async (req) => {
    const c = ctx(req, 'student');
    const groups = await db.select({ id: studentGroup.id, name: studentGroup.name, level: studentGroup.level, planId: studentGroup.planId }).from(studentGroup)
      .where(and(eq(studentGroup.academyId, c.academyId), inArray(studentGroup.id,
        db.select({ g: enrollment.groupId }).from(enrollment).where(and(eq(enrollment.academyId, c.academyId), eq(enrollment.studentId, c.userId))))))
      .orderBy(asc(studentGroup.name));
    const out = [];
    for (const g of groups.filter((x) => x.planId)) {
      const topics = await db.execute<{ id: string; title: string; objective: string | null; unit: string; seen: boolean }>(sql`
        select p.topic_id as id, p.topic_title as title, p.objective, p.unit_title as unit,
          exists (select 1 from treoo.class_session s join treoo.lesson l on l.id = s.lesson_id
            where s.group_id = ${g.id} and s.status = 'delivered' and l.curriculum_topic_id = p.topic_id) as seen
        from treoo.curriculum_plan_topic p where p.plan_id = ${g.planId} order by p.position`);
      out.push({ groupId: g.id, groupName: g.name, level: g.level, topics: topics.rows });
    }
    return out;
  });
};
