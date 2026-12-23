import { and, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ctx } from '../auth/context.js';
import type { Db } from '../db/client.js';
import { catchUpPlan, enrollment, studentGroup, type CatchUpItem } from '../db/schema.js';
import { getManagedGroup, isEnrolled } from '../lib/access.js';
import { badRequest, notFound } from '../lib/errors.js';
import { goalsOfGroup, latestOutcomes } from '../lib/outcomes.js';
import { academyTimeZone } from '../lib/schedule.js';
import { optText, parse, uuidParam } from '../lib/validate.js';

const localDay = async (db: Db, academyId: string, plus = 0) => {
  const tz = await academyTimeZone(db, academyId);
  return (await db.execute<{ d: string }>(sql`select ((now() at time zone ${tz})::date + ${plus}::int)::text as d`)).rows[0]!.d;
};

/** Topics the group was taught while this student was not there, and that nobody has confirmed since. */
async function missedTopics(db: Db, academyId: string, studentId: string, g: { id: string; planId: string | null; level: string | null }) {
  // A class without a register says nothing about who was there, so it does not count.
  const taught = (await db.execute<{ topicId: string; came: boolean }>(sql`
    select l.curriculum_topic_id as "topicId",
      bool_or(exists (select 1 from treoo.attendance a where a.session_id = s.id and a.student_id = ${studentId} and a.status in ('present', 'late'))) as came
    from treoo.class_session s join treoo.lesson l on l.id = s.lesson_id
    where s.academy_id = ${academyId} and s.group_id = ${g.id} and s.status = 'delivered' and l.curriculum_topic_id is not null
      and exists (select 1 from treoo.attendance a where a.session_id = s.id)
    group by 1`)).rows;
  const away = new Set(taught.filter((t) => !t.came).map((t) => t.topicId));
  const reached = new Set((await latestOutcomes(db, academyId, { studentId })).filter((o) => o.state === 'reached').map((o) => o.topicId));
  return (await goalsOfGroup(db, academyId, g)).filter((t) => away.has(t.id) && !reached.has(t.id));
}

/** A step is finished when the student says so or when a teacher confirms the goal. */
async function withProgress(db: Db, academyId: string, studentId: string, items: CatchUpItem[]) {
  const reached = new Map((await latestOutcomes(db, academyId, { studentId })).filter((o) => o.state === 'reached').map((o) => [o.topicId, o.recordedOn]));
  return items.map((x) => ({ ...x, doneOn: x.doneOn ?? reached.get(x.topicId) ?? null }));
}

/** A short plan for a student who joined late or missed several topics. */
export const catchUpRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.svc;

  const overview = async (academyId: string, studentId: string, g: typeof studentGroup.$inferSelect) => {
    const [plan] = await db.select().from(catchUpPlan).where(and(eq(catchUpPlan.academyId, academyId), eq(catchUpPlan.studentId, studentId), eq(catchUpPlan.groupId, g.id)));
    const [came] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from treoo.attendance a join treoo.class_session s on s.id = a.session_id
      where a.academy_id = ${academyId} and a.student_id = ${studentId} and s.group_id = ${g.id} and a.status in ('present', 'late')`)).rows;
    return {
      groupId: g.id, groupName: g.name, isNew: came!.n === 0, missed: await missedTopics(db, academyId, studentId, g),
      plan: plan ? { note: plan.note, items: await withProgress(db, academyId, studentId, plan.items) } : null,
    };
  };

  app.get('/:id', async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const { id } = parse(uuidParam, req.params);
    const groups = (await db.select({ g: studentGroup }).from(enrollment).innerJoin(studentGroup, eq(studentGroup.id, enrollment.groupId))
      .where(and(eq(enrollment.academyId, c.academyId), eq(enrollment.studentId, id)))).map((r) => r.g).filter((g) => c.role === 'admin' || g.teacherId === c.userId);
    if (!groups.length) throw notFound('Student');
    return { groups: await Promise.all(groups.map((g) => overview(c.academyId, id, g))) };
  });

  app.put('/:id', async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const { id } = parse(uuidParam, req.params);
    const b = parse(z.object({ groupId: z.uuid(), topicIds: z.array(z.uuid()).min(1, 'Choose at least one topic.').max(30), perWeek: z.number().int().min(1).max(3), note: optText(500) }), req.body);
    const g = await getManagedGroup(db, c, b.groupId);
    if (!(await isEnrolled(db, c, b.groupId, id))) throw notFound('Student');
    const wanted = new Set(b.topicIds);
    const goals = (await goalsOfGroup(db, c.academyId, g)).filter((t) => wanted.has(t.id));
    if (goals.length !== wanted.size) throw badRequest('A topic is not part of the course of this group.');
    const today = await localDay(db, c.academyId);
    const due = (i: number) => { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 7 * (Math.floor(i / b.perWeek) + 1)); return d.toISOString().slice(0, 10); };
    await db.transaction(async (tx) => {
      const [old] = await tx.select().from(catchUpPlan).where(and(eq(catchUpPlan.academyId, c.academyId), eq(catchUpPlan.studentId, id), eq(catchUpPlan.groupId, g.id))).for('update');
      const done = new Map((old?.items ?? []).map((x) => [x.topicId, x.doneOn]));
      const items = goals.map((t, i) => ({ topicId: t.id, title: t.title, objective: t.objective, dueOn: due(i), doneOn: done.get(t.id) ?? null }));
      await tx.insert(catchUpPlan).values({ academyId: c.academyId, studentId: id, groupId: g.id, items, note: b.note, createdBy: c.userId })
        .onConflictDoUpdate({ target: [catchUpPlan.studentId, catchUpPlan.groupId], set: { items, note: b.note, updatedAt: new Date() } });
    });
    return overview(c.academyId, id, g);
  });

  app.delete('/:id', async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const { id } = parse(uuidParam, req.params);
    const { groupId } = parse(z.object({ groupId: z.uuid() }), req.query);
    const g = await getManagedGroup(db, c, groupId);
    await db.delete(catchUpPlan).where(and(eq(catchUpPlan.academyId, c.academyId), eq(catchUpPlan.studentId, id), eq(catchUpPlan.groupId, g.id)));
    return overview(c.academyId, id, g);
  });
};

/** What the student sees of it: the steps, and the class each one comes from when it was shared. */
export const catchUpPortalRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.svc;

  app.get('/', async (req) => {
    const c = ctx(req, 'student');
    const rows = await db.select({ p: catchUpPlan, groupName: studentGroup.name }).from(catchUpPlan).innerJoin(studentGroup, eq(studentGroup.id, catchUpPlan.groupId))
      .innerJoin(enrollment, and(eq(enrollment.groupId, catchUpPlan.groupId), eq(enrollment.studentId, catchUpPlan.studentId)))
      .where(and(eq(catchUpPlan.academyId, c.academyId), eq(catchUpPlan.studentId, c.userId)));
    const plans = await Promise.all(rows.map(async ({ p, groupName }) => {
      const classes = new Map((await db.execute<{ topicId: string; id: string }>(sql`
        select distinct on (l.curriculum_topic_id) l.curriculum_topic_id as "topicId", s.id from treoo.class_session s join treoo.lesson l on l.id = s.lesson_id
        where s.academy_id = ${c.academyId} and s.group_id = ${p.groupId} and s.published_at is not null and l.curriculum_topic_id is not null
        order by l.curriculum_topic_id, s.scheduled_on desc`)).rows.map((r) => [r.topicId, r.id]));
      return { groupId: p.groupId, groupName, note: p.note, items: (await withProgress(db, c.academyId, c.userId, p.items)).map((x) => ({ ...x, sessionId: classes.get(x.topicId) ?? null })) };
    }));
    return { plans };
  });

  app.put('/:id', async (req) => {
    const c = ctx(req, 'student');
    const { id: topicId } = parse(uuidParam, req.params);
    const { done } = parse(z.object({ done: z.boolean() }), req.body);
    const today = await localDay(db, c.academyId);
    const changed = await db.transaction(async (tx) => {
      const plans = await tx.select().from(catchUpPlan).where(and(eq(catchUpPlan.academyId, c.academyId), eq(catchUpPlan.studentId, c.userId))).for('update');
      const mine = plans.filter((p) => p.items.some((x) => x.topicId === topicId));
      for (const p of mine) {
        const items = p.items.map((x) => (x.topicId === topicId ? { ...x, doneOn: done ? x.doneOn ?? today : null } : x));
        await tx.update(catchUpPlan).set({ items, updatedAt: new Date() }).where(and(eq(catchUpPlan.studentId, c.userId), eq(catchUpPlan.groupId, p.groupId)));
      }
      return mine.length;
    });
    if (!changed) throw notFound('Step');
    return { ok: true };
  });
};
