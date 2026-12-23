import { and, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { keepCorrect } from '../ai/answer-check.js';
import { homeworkTask, type HomeworkItem } from '../ai/homework.js';
import { ctx, type Ctx } from '../auth/context.js';
import { AiUnavailableError } from '../ai/adapter.js';
import { assignment, classSession, curriculumTopic, exercise, lesson } from '../db/schema.js';
import { getManagedGroup } from '../lib/access.js';
import { HttpError, badRequest, conflict, notFound } from '../lib/errors.js';
import { mixOptions } from '../lib/mix-options.js';
import { hiderFor } from '../lib/privacy.js';
import { isoDate, parse, uuidParam } from '../lib/validate.js';
import { ExerciseBody, normaliseExercise } from './exercises.js';

/** A short practice sent to the whole group after a class. The teacher checks every question first. */
export const homeworkRoutes: FastifyPluginAsync = async (app) => {
  const { db, ai } = app.svc;

  const load = async (c: Ctx, id: string) => {
    const [r] = await db.select({ s: classSession, title: lesson.title, lessonTopic: lesson.topic, objective: lesson.objective, goal: curriculumTopic.objective }).from(classSession)
      .leftJoin(lesson, eq(lesson.id, classSession.lessonId)).leftJoin(curriculumTopic, eq(curriculumTopic.id, lesson.curriculumTopicId))
      .where(and(eq(classSession.id, id), eq(classSession.academyId, c.academyId)));
    if (!r) throw notFound('Class');
    const group = await getManagedGroup(db, c, r.s.groupId);
    return { ...r, group, topic: r.s.topic || r.lessonTopic || r.title || '' };
  };
  const sent = async (sessionId: string) => (await db.select({ n: sql<number>`count(*)::int` }).from(assignment).where(eq(assignment.sessionId, sessionId)))[0]!.n;

  app.get('/:id', async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const r = await load(c, parse(uuidParam, req.params).id);
    return { sent: await sent(r.s.id), topic: r.topic };
  });

  app.post('/:id/suggest', { config: { rateLimit: { max: 10, timeWindow: '1 minute', keyGenerator: (req) => req.auth?.userId ?? req.ip } } }, async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const r = await load(c, parse(uuidParam, req.params).id);
    try {
      const people = await hiderFor(db, c);
      const goal = r.goal ?? r.objective;
      const task = homeworkTask({ topic: people.hide(r.topic || 'everyday English'), level: r.group.level, goal: goal && people.hide(goal) });
      const plan = { single_choice: 2, gap_fill: 2, short_answer: 1 } as const;
      let items: HomeworkItem[] = [], checked = true, origin = '';
      // Questions with a wrong answer are thrown away, so a second round fills the holes.
      for (let round = 0; round < 2 && items.length < 5; round++) {
        try {
          const made = await ai.runTask(task);
          origin ||= made.origin;
          let good = made.result.items.map((x) => (x.type === 'single_choice' ? { ...x, ...mixOptions(x.options, x.answer) } : x));
          try { good = await keepCorrect(ai, good, (x) => (x.type === 'short_answer' ? null : x), (x, prompt) => ({ ...x, prompt })); }
          catch (e) { if (!(e instanceof AiUnavailableError) || items.length) throw e; checked = false; }
          for (const x of good) if (items.filter((y) => y.type === x.type).length < plan[x.type] && !items.some((y) => y.prompt === x.prompt)) items.push(x);
          if (!checked) break;
        } catch (e) { if (!items.length) throw e; }
      }
      if (!items.length) throw new AiUnavailableError('The AI could not write good questions this time.');
      const order = Object.keys(plan);
      items = items.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
      return { topic: r.topic, items: people.show(items), origin, checked };
    } catch (e) {
      if (e instanceof AiUnavailableError) throw new HttpError(503, 'ai_unavailable', `${e.message} Your class is saved. You can send practice later.`);
      throw e;
    }
  });

  app.post('/:id', async (req, reply) => {
    const c = ctx(req, 'teacher', 'admin');
    const r = await load(c, parse(uuidParam, req.params).id);
    const b = parse(z.object({ items: z.array(ExerciseBody).min(1).max(10), dueOn: isoDate.nullable().optional() }), req.body);
    if (r.s.status !== 'delivered') throw badRequest('Close the class before you send practice.');
    const n = await db.transaction(async (tx) => {
      // Tapping twice must not send the same practice twice.
      await tx.execute(sql`select 1 from treoo.class_session where id = ${r.s.id} for update`);
      if (await tx.select({ id: assignment.id }).from(assignment).where(eq(assignment.sessionId, r.s.id)).limit(1).then((x) => x.length)) throw conflict('Practice for this class was already sent.');
      const rows = await tx.insert(exercise).values(b.items.map((e) => ({ ...normaliseExercise(e), topic: e.topic ?? (r.topic || null), academyId: c.academyId, ownerId: c.userId, lessonId: null }))).returning({ id: exercise.id });
      await tx.insert(assignment).values(rows.map((e) => ({ academyId: c.academyId, groupId: r.s.groupId, exerciseId: e.id, sessionId: r.s.id, dueOn: b.dueOn ?? null })));
      return rows.length;
    });
    return reply.status(201).send({ sent: n });
  });
};
