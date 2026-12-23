import { and, asc, desc, eq, gt, inArray, ne, sql } from 'drizzle-orm';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AiUnavailableError } from '../ai/adapter.js';
import { ctx, type Ctx } from '../auth/context.js';
import { appUser, attendance, classQuiz, classQuizAnswer, classSession, enrollment } from '../db/schema.js';
import { getManagedGroup } from '../lib/access.js';
import { quizQuestions, quizResult } from '../lib/class-quiz.js';
import { HttpError, conflict, notFound } from '../lib/errors.js';
import { parse, uuidParam } from '../lib/validate.js';

type Quiz = typeof classQuiz.$inferSelect;
const perPerson = (req: FastifyRequest) => req.auth?.userId ?? req.ip;
/** A game nobody has moved for this long was forgotten: it stops calling the students. */
const recent = sql`now() - interval '1 hour'`;

/** The teacher's side: starts the game, moves it on and reads the result. */
export const classQuizRoutes: FastifyPluginAsync = async (app) => {
  const { db, ai } = app.svc;

  const managed = async (req: FastifyRequest) => {
    const c = ctx(req, 'teacher', 'admin');
    const { id } = parse(uuidParam, req.params);
    const [s] = await db.select().from(classSession).where(and(eq(classSession.id, id), eq(classSession.academyId, c.academyId)));
    if (!s) throw notFound('Class');
    await getManagedGroup(db, c, s.groupId);
    return { c, s };
  };
  const latest = async (c: Ctx, sessionId: string) => (await db.select().from(classQuiz)
    .where(and(eq(classQuiz.sessionId, sessionId), eq(classQuiz.academyId, c.academyId))).orderBy(desc(classQuiz.createdAt)).limit(1))[0];

  const view = async (c: Ctx, s: typeof classSession.$inferSelect, q: Quiz) => {
    const answers = await db.select({ studentId: classQuizAnswer.studentId, name: appUser.displayName, position: classQuizAnswer.position, choice: classQuizAnswer.choice })
      .from(classQuizAnswer).innerJoin(appUser, eq(appUser.id, classQuizAnswer.studentId))
      .where(and(eq(classQuizAnswer.quizId, q.id), eq(classQuizAnswer.academyId, c.academyId))).orderBy(asc(appUser.displayName));
    const base = { id: q.id, position: q.position, phase: q.phase, total: q.questions.length, origin: q.origin };
    if (q.phase === 'done') {
      const students = [...new Set(answers.map((a) => a.studentId))].map((id) => {
        const mine = answers.filter((a) => a.studentId === id);
        return { id, name: mine[0]!.name, answered: mine.length, right: mine.filter((a) => a.choice === q.questions[a.position]!.answer).length };
      });
      return { ...base, result: { ...quizResult(q.questions, answers), students } };
    }
    const [n] = (await db.execute<{ here: number; enrolled: number }>(sql`
      select count(*) filter (where a.status in ('present', 'late'))::int as here, count(*)::int as enrolled
      from treoo.enrollment e left join treoo.attendance a on a.session_id = ${s.id} and a.student_id = e.student_id
      where e.group_id = ${s.groupId} and e.academy_id = ${c.academyId}`)).rows;
    const now = answers.filter((a) => a.position === q.position);
    const { prompt, options, answer, explanation } = q.questions[q.position]!;
    return {
      ...base, answered: now.length, here: Math.max(n!.here || n!.enrolled, now.length),
      question: { prompt, options },
      // The teacher's phone may be on the big screen, so the answer waits here too.
      ...(q.phase === 'answer' ? { reveal: { answer, explanation, counts: options.map((_, i) => now.filter((a) => a.choice === i).length) } } : {}),
    };
  };

  app.get('/:id/quiz', async (req) => {
    const { c, s } = await managed(req);
    const q = await latest(c, s.id);
    return { quiz: q ? await view(c, s, q) : null };
  });

  const starting = new Map<string, Promise<void>>();
  /** Starts a game, or returns the one already running, so two taps never make two. */
  app.post('/:id/quiz', { config: { rateLimit: { max: 10, timeWindow: '5 minutes', keyGenerator: perPerson } } }, async (req) => {
    const { c, s } = await managed(req);
    const current = await latest(c, s.id);
    if (!current || current.phase === 'done') {
      if (s.status !== 'planned') throw conflict(s.status === 'cancelled' ? 'This class is cancelled.' : 'This class has finished. Start the quiz during a class.');
      const job = starting.get(s.id) ?? (async () => {
        try {
          const { questions, origin } = await quizQuestions(db, ai, c, s);
          if (!questions.length) throw new HttpError(503, 'ai_incomplete', 'We couldn’t prepare the quiz. Please try again.');
          await db.insert(classQuiz).values({ academyId: c.academyId, sessionId: s.id, questions, origin }).onConflictDoNothing();
        } catch (e) {
          if (e instanceof AiUnavailableError) throw new HttpError(503, 'ai_unavailable', `${e.message} Try again in a few minutes, or add questions to the lesson.`);
          throw e;
        }
      })().finally(() => starting.delete(s.id));
      starting.set(s.id, job);
      await job;
    }
    return { quiz: await view(c, s, (await latest(c, s.id))!) };
  });

  /** Moves one step on from what the teacher has on screen. A repeated tap changes nothing. */
  app.post('/:id/quiz/next', async (req) => {
    const { c, s } = await managed(req);
    const from = parse(z.object({ quizId: z.string().uuid(), position: z.number().int().min(0), phase: z.enum(['question', 'answer']), stop: z.boolean().default(false) }), req.body);
    const q = await latest(c, s.id);
    if (!q || q.id !== from.quizId) throw notFound('Quiz');
    const to = from.stop ? { phase: 'done' as const }
      : from.phase === 'question' ? { phase: 'answer' as const }
      : from.position + 1 < q.questions.length ? { phase: 'question' as const, position: from.position + 1 } : { phase: 'done' as const };
    await db.update(classQuiz).set({ ...to, updatedAt: new Date() })
      .where(and(eq(classQuiz.id, q.id), eq(classQuiz.position, from.position), eq(classQuiz.phase, from.phase)));
    return { quiz: await view(c, s, (await latest(c, s.id))!) };
  });
};

/** The student's side. Nothing here says how anybody else answered. */
export const classQuizPortalRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.svc;
  const myGroups = (c: Ctx) => db.select({ id: enrollment.groupId }).from(enrollment).where(and(eq(enrollment.academyId, c.academyId), eq(enrollment.studentId, c.userId)));
  const mine = (c: Ctx, id: string) => and(eq(classQuiz.id, id), eq(classQuiz.academyId, c.academyId),
    inArray(classQuiz.sessionId, db.select({ id: classSession.id }).from(classSession).where(and(eq(classSession.academyId, c.academyId), inArray(classSession.groupId, myGroups(c))))));

  /** The game my class is playing now, if any. Not for someone the teacher marked as away. */
  app.get('/quiz', async (req) => {
    const c = ctx(req, 'student');
    const [q] = await db.select({ id: classQuiz.id }).from(classQuiz)
      .innerJoin(classSession, eq(classSession.id, classQuiz.sessionId))
      .leftJoin(attendance, and(eq(attendance.sessionId, classSession.id), eq(attendance.studentId, c.userId)))
      .where(and(eq(classQuiz.academyId, c.academyId), ne(classQuiz.phase, 'done'), gt(classQuiz.updatedAt, recent), eq(classSession.status, 'planned'),
        inArray(classSession.groupId, myGroups(c)), sql`coalesce(${attendance.status}::text, '') not in ('absent', 'excused')`))
      .orderBy(desc(classQuiz.createdAt)).limit(1);
    return { id: q?.id ?? null };
  });

  app.get('/quiz/:id', async (req) => {
    const c = ctx(req, 'student');
    const { id } = parse(uuidParam, req.params);
    const [q] = await db.select().from(classQuiz).where(mine(c, id));
    if (!q) throw notFound('Quiz');
    const answers = await db.select().from(classQuizAnswer).where(and(eq(classQuizAnswer.quizId, id), eq(classQuizAnswer.studentId, c.userId)));
    const base = { id, position: q.position, phase: q.phase, total: q.questions.length };
    if (q.phase === 'done') return { ...base, result: { answered: answers.length, right: answers.filter((a) => a.choice === q.questions[a.position]!.answer).length } };
    const { prompt, options, answer, explanation } = q.questions[q.position]!;
    return {
      ...base, question: { prompt, options }, choice: answers.find((a) => a.position === q.position)?.choice ?? null,
      ...(q.phase === 'answer' ? { reveal: { answer, explanation } } : {}),
    };
  });

  /** My answer. It can change until the teacher shows the right one. */
  app.post('/quiz/:id/answer', { config: { rateLimit: { max: 60, timeWindow: '1 minute', keyGenerator: perPerson } } }, async (req) => {
    const c = ctx(req, 'student');
    const { id } = parse(uuidParam, req.params);
    const { position, choice } = parse(z.object({ position: z.number().int().min(0), choice: z.number().int().min(0) }), req.body);
    await db.transaction(async (tx) => {
      // The teacher waits for answers on their way in, so none is counted after the right one is on screen.
      const [q] = await tx.select().from(classQuiz).where(mine(c, id)).for('share');
      if (!q) throw notFound('Quiz');
      if (q.phase !== 'question' || q.position !== position) throw conflict('Your teacher has moved on. Get ready for the next one!');
      if (choice >= q.questions[position]!.options.length) throw notFound('Answer');
      await tx.insert(classQuizAnswer).values({ academyId: c.academyId, quizId: id, studentId: c.userId, position, choice })
        .onConflictDoUpdate({ target: [classQuizAnswer.quizId, classQuizAnswer.studentId, classQuizAnswer.position], set: { choice } });
    });
    return { choice };
  });
};
