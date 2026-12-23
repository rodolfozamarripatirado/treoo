import { and, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ctx, type Ctx } from '../auth/context.js';
import { teacherFeedback } from '../db/schema.js';
import { conflict, notFound } from '../lib/errors.js';
import { academyTimeZone, localToday } from '../lib/schedule.js';
import { feedbackSummary, observations } from '../lib/staff-reviews.js';
import { optText, parse, uuidParam } from '../lib/validate.js';

/** A class can be rated for this many days, while it is still fresh. */
const OPEN_DAYS = 7;

type Row = { sessionId: string; scheduledOn: string; topic: string | null; groupName: string; teacherId: string; teacherName: string; rating: number | null; comment: string | null; answeredAt: Date | null };

export const teacherFeedbackRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.svc;

  /** Recent classes this student can rate: taught, in a group of theirs, and not missed. */
  const rateable = async (c: Ctx, sessionId?: string) => {
    const tz = await academyTimeZone(db, c.academyId);
    const today = localToday(tz);
    const res = await db.execute<Row>(sql`
      select s.id as "sessionId", s.scheduled_on::text as "scheduledOn", s.topic, g.name as "groupName",
        u.id as "teacherId", u.display_name as "teacherName", f.rating, f.comment, f.created_at as "answeredAt"
      from treoo.class_session s
      join treoo.student_group g on g.id = s.group_id
      join treoo.enrollment e on e.group_id = s.group_id and e.student_id = ${c.userId}
      left join treoo.teacher_attendance ta on ta.session_id = s.id
      join treoo.app_user u on u.id = coalesce(ta.teacher_id, s.teacher_id)
      left join treoo.attendance a on a.session_id = s.id and a.student_id = ${c.userId}
      left join treoo.teacher_feedback f on f.session_id = s.id and f.student_id = ${c.userId}
      where s.academy_id = ${c.academyId} and s.status = 'delivered'
        and s.scheduled_on between ${today}::date - ${OPEN_DAYS}::int and ${today}::date
        and (a.status is null or a.status in ('present', 'late')) and ta.status is distinct from 'absent'
        ${sessionId ? sql`and s.id = ${sessionId}` : sql``}
      order by s.scheduled_on desc, s.start_time desc nulls last, s.id`);
    return res.rows.map(({ answeredAt, ...r }) => ({ ...r, canEdit: !answeredAt || localToday(tz, new Date(answeredAt)) === today }));
  };

  /** Student: `pending` is the latest class without an opinion; `recent` includes the ones already given. */
  app.get('/', async (req) => {
    const recent = await rateable(ctx(req, 'student'));
    return { pending: recent.find((r) => r.rating === null) ?? null, recent };
  });

  /** Student: give an opinion of a class, or change it on the same day. The teacher comes from the class. */
  app.put('/:id', async (req) => {
    const c = ctx(req, 'student');
    const { id } = parse(uuidParam, req.params);
    const b = parse(z.object({ rating: z.number().int().min(1).max(5), comment: optText(500) }), req.body);
    const [s] = await rateable(c, id);
    if (!s) throw notFound('Class');
    if (!s.canEdit) throw conflict('You can change your opinion only on the day you gave it.');
    await db.insert(teacherFeedback).values({ academyId: c.academyId, sessionId: id, teacherId: s.teacherId, studentId: c.userId, ...b })
      .onConflictDoUpdate({ target: [teacherFeedback.sessionId, teacherFeedback.studentId], set: { ...b, updatedAt: new Date() } });
    return { sessionId: id, ...b };
  });

  /** Student: take the opinion back, on the same day. */
  app.delete('/:id', async (req) => {
    const c = ctx(req, 'student');
    const { id } = parse(uuidParam, req.params);
    const [s] = await rateable(c, id);
    if (!s || s.rating === null) throw notFound('Opinion');
    if (!s.canEdit) throw conflict('You can change your opinion only on the day you gave it.');
    await db.delete(teacherFeedback).where(and(eq(teacherFeedback.sessionId, id), eq(teacherFeedback.studentId, c.userId)));
    return { ok: true };
  });

  /** Teacher: my own results. Only observations the academy shared, and opinions as totals. */
  app.get('/about-me', async (req) => {
    const c = ctx(req, 'teacher');
    return { feedback: await feedbackSummary(db, c.academyId, c.userId), observations: await observations(db, c.academyId, c.userId, true) };
  });
};
