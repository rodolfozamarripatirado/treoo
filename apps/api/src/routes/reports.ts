import { and, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ctx } from '../auth/context.js';
import { academy, appUser, enrollment } from '../db/schema.js';
import { getManagedGroup } from '../lib/access.js';
import { goalsOfGroup, latestOutcomes } from '../lib/outcomes.js';
import { academyTimeZone } from '../lib/schedule.js';
import { parse, uuidParam } from '../lib/validate.js';

type ClassRow = { id: string; date: string; topic: string | null; goal: string | null; came: number; taken: number; homework: number };
type StudentRow = { id: string; came: number; taken: number; tasks: number; done: number; score: number | null };

/**
 * The report a school asks for, built only from what was saved when each class was closed.
 * Private notes are never read here: this page is meant to leave the app.
 */
export const reportRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.svc;

  app.get('/group/:id', async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const { id } = parse(uuidParam, req.params);
    const { days } = parse(z.object({ days: z.coerce.number().int().min(1).max(120).default(14) }), req.query);
    const g = await getManagedGroup(db, c, id);
    const tz = await academyTimeZone(db, c.academyId);
    const [{ from, to }] = (await db.execute<{ from: string; to: string }>(sql`
      select ((now() at time zone ${tz})::date - ${days - 1}::int)::text as "from", (now() at time zone ${tz})::date::text as "to"`)).rows as [{ from: string; to: string }];
    const inPeriod = sql`s.academy_id = ${c.academyId} and s.group_id = ${id} and s.scheduled_on between ${from}::date and ${to}::date`;

    const classes = (await db.execute<ClassRow>(sql`
      select s.id, s.scheduled_on::text as date, coalesce(s.topic, l.topic, l.title) as topic, l.objective as goal,
        (select count(*)::int from treoo.attendance a where a.session_id = s.id and a.status in ('present', 'late')) as came,
        (select count(*)::int from treoo.attendance a where a.session_id = s.id) as taken,
        (select count(*)::int from treoo.assignment t where t.session_id = s.id) as homework
      from treoo.class_session s left join treoo.lesson l on l.id = s.lesson_id
      where ${inPeriod} and s.status = 'delivered' order by s.scheduled_on, s.start_time nulls last`)).rows;
    const [open] = (await db.execute<{ n: number; id: string | null }>(sql`
      select count(*)::int as n, (array_agg(s.id order by s.scheduled_on))[1] as id from treoo.class_session s
      where ${inPeriod} and s.status = 'planned' and (s.scheduled_on < ${to}::date or s.end_time < (now() at time zone ${tz})::time)`)).rows;
    const marks = new Map((await db.execute<StudentRow>(sql`
      with cls as (select s.id from treoo.class_session s where ${inPeriod} and s.status = 'delivered'),
      att as (select a.student_id, count(*) filter (where a.status in ('present', 'late'))::int as came, count(*) filter (where a.status <> 'excused')::int as taken
        from treoo.attendance a where a.session_id in (select id from cls) group by 1),
      task as (select t.id, e.points from treoo.assignment t join treoo.exercise e on e.id = t.exercise_id where t.group_id = ${id} and t.session_id in (select id from cls)),
      latest as (select distinct on (p.student_id, p.assignment_id) p.student_id, coalesce(p.teacher_score, p.auto_score) / task.points as part
        from treoo.attempt p join task on task.id = p.assignment_id order by p.student_id, p.assignment_id, p.created_at desc),
      done as (select student_id, count(*)::int as done, round((100 * avg(part))::numeric)::int as score from latest group by 1)
      select en.student_id as id, coalesce(att.came, 0) as came, coalesce(att.taken, 0) as taken, (select count(*)::int from task) as tasks, coalesce(done.done, 0) as done, done.score
      from treoo.enrollment en left join att on att.student_id = en.student_id left join done on done.student_id = en.student_id
      where en.group_id = ${id} and en.academy_id = ${c.academyId}`)).rows.map((r) => [r.id, r]));

    const goals = await goalsOfGroup(db, c.academyId, g);
    const titles = new Map(goals.map((t) => [t.id, t.title]));
    const outcomes = (await latestOutcomes(db, c.academyId, { groupId: id })).filter((o) => o.state === 'reached' && titles.has(o.topicId));
    const taught = (await db.execute<{ n: number }>(sql`
      select count(distinct l.curriculum_topic_id)::int as n from treoo.class_session s join treoo.lesson l on l.id = s.lesson_id
      where s.academy_id = ${c.academyId} and s.group_id = ${id} and s.status = 'delivered' and l.curriculum_topic_id::text = any(string_to_array(${goals.map((t) => t.id).join(',')}, ','))`)).rows[0]!.n;
    const students = await db.select({ id: appUser.id, name: appUser.displayName }).from(enrollment).innerJoin(appUser, eq(appUser.id, enrollment.studentId))
      .where(and(eq(enrollment.groupId, id), eq(enrollment.academyId, c.academyId))).orderBy(appUser.displayName);
    const [school] = await db.select({ name: academy.name }).from(academy).where(eq(academy.id, c.academyId));
    const [teacher] = g.teacherId ? await db.select({ name: appUser.displayName }).from(appUser).where(eq(appUser.id, g.teacherId)) : [];

    return {
      school: school!.name, teacher: teacher?.name ?? null, group: { id: g.id, name: g.name, level: g.level }, from, to, classes,
      notClosed: { count: open?.n ?? 0, firstId: open?.id ?? null },
      course: { taught, total: goals.length },
      students: students.map((s) => {
        const m = marks.get(s.id)!, mine = outcomes.filter((o) => o.studentId === s.id);
        return { ...s, came: m.came, taken: m.taken, tasksDone: m.done, tasks: m.tasks, score: m.score, goalsReached: mine.length,
          newGoals: mine.filter((o) => o.recordedOn >= from && o.recordedOn <= to).map((o) => titles.get(o.topicId)!) };
      }),
    };
  });
};
