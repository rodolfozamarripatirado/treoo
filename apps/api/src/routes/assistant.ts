import { and, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AiUnavailableError } from '../ai/adapter.js';
import { closeTask, intentByWords, intentTask, isSpanish, matchStudent, othersGotIt, plain, type Intent } from '../ai/teacher-tasks.js';
import { ctx, type Ctx } from '../auth/context.js';
import { appUser, assignment, attempt, classSession, enrollment, exercise, studentGroup } from '../db/schema.js';
import { getManagedGroup } from '../lib/access.js';
import { HttpError, badRequest, notFound } from '../lib/errors.js';
import { hiderFor } from '../lib/privacy.js';
import { academyTimeZone, localToday } from '../lib/schedule.js';
import { parse, reqText, uuidParam } from '../lib/validate.js';

type ClassRow = { id: string; groupId: string; groupName: string; lessonId: string | null; day: string; startTime: string | null };

/** The teacher's helper: understands a plain request and prepares work. It never saves; the teacher approves. */
export const assistantRoutes: FastifyPluginAsync = async (app) => {
  const { db, ai } = app.svc;
  const limit = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };
  const mine = (c: Ctx) => (c.role === 'teacher' ? sql`and g.teacher_id = ${c.userId}` : sql``);

  /** Classes not closed yet: the next ones, or the latest ones that already began. */
  const openClasses = async (c: Ctx, which: 'next' | 'begun') => {
    const tz = await academyTimeZone(db, c.academyId);
    const today = sql`(now() at time zone ${tz})::date`, time = sql`(now() at time zone ${tz})::time`;
    const when = which === 'next'
      ? sql`and (s.scheduled_on > ${today} or (s.scheduled_on = ${today} and (s.end_time is null or s.end_time > ${time}))) order by s.scheduled_on, s.start_time nulls last`
      : sql`and s.scheduled_on >= ${today} - 14 and (s.scheduled_on < ${today} or (s.scheduled_on = ${today} and (s.start_time is null or s.start_time <= ${time}))) order by s.scheduled_on desc, s.start_time desc nulls last`;
    const r = await db.execute<ClassRow>(sql`
      select s.id, g.id as "groupId", g.name as "groupName", s.lesson_id as "lessonId", s.scheduled_on::text as day, to_char(s.start_time, 'HH24:MI') as "startTime"
      from treoo.class_session s join treoo.student_group g on g.id = s.group_id
      where s.academy_id = ${c.academyId} ${mine(c)} and s.status = 'planned' ${when} limit 20`);
    return r.rows;
  };

  /** Understands one sentence and says where to go. Names are matched here, against the teacher's own groups. */
  app.post('/ask', limit, async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const { text } = parse(z.object({ text: reqText(1000, 'Message') }), req.body);
    const es = isSpanish(text);
    const say = (en: string, esText: string) => (es ? esText : en);
    let intent: Intent, origin: string | null = null;
    const people = await hiderFor(db, c);
    try { const r = await ai.runTask(intentTask(text, people.hide(text))); intent = people.show(r.result); origin = r.origin; }
    catch (e) { if (!(e instanceof AiUnavailableError)) throw e; intent = intentByWords(text); }

    const students = (await db.execute<{ id: string; displayName: string }>(sql`
      select distinct u.id, u.display_name as "displayName" from treoo.enrollment e join treoo.student_group g on g.id = e.group_id
      join treoo.app_user u on u.id = e.student_id where e.academy_id = ${c.academyId} ${mine(c)}`)).rows;
    const words = new Set(plain(text).split(/[^a-z0-9']+/));
    const inText = students.filter((s) => words.has(plain(s.displayName).split(/\s+/)[0]!));
    const student = (intent.student && matchStudent(intent.student, students)) || (inText.length === 1 ? inText[0]! : null);
    if (intent.action === 'other' && student) intent = { ...intent, action: 'student' };
    const answer = (reply: string, to: string | null, action: string | null) => ({ reply, to, action, origin });

    switch (intent.action) {
      case 'plan': {
        const next = await openClasses(c, 'next');
        const named = (n: string) => plain(text).includes(plain(n));
        const mentioned = next.filter((s) => named(s.groupName));
        const pool = mentioned.length ? mentioned : next;
        const target = pool.find((s) => !s.lessonId) ?? pool[0];
        const q = new URLSearchParams(target ? { group: target.groupId, class: target.id } : {});
        if (intent.topic) q.set('about', intent.topic);
        return answer(target
          ? say(`Let’s plan ${target.groupName}.`, `Vamos a preparar ${target.groupName}.`)
          : say('You have no class scheduled, so I’ll save this one for later.', 'No tienes una clase programada, así que la guardaré para después.'),
        `/plan?${q}`, say('Make the class', 'Crear la clase'));
      }
      case 'teach': {
        const s = (await openClasses(c, 'next'))[0];
        return s ? answer(say(`Your next class is ${s.groupName}${s.startTime ? `, ${s.startTime}` : ''}.`, `Tu próxima clase es ${s.groupName}${s.startTime ? `, ${s.startTime}` : ''}.`), `/classes/${s.id}/teach`, say('Start class', 'Empezar'))
          : answer(say('You have no class scheduled.', 'No tienes clases programadas.'), '/classes#new', say('Schedule a class', 'Programar una clase'));
      }
      case 'close': {
        const day = localToday(await academyTimeZone(db, c.academyId));
        // A class taught a little before its time counts too.
        const s = (await openClasses(c, 'begun'))[0] ?? (await openClasses(c, 'next')).find((x) => x.day === day);
        return s ? answer(say(`I’ll write that up for ${s.groupName}. You check it before it’s saved.`, `Lo anoto para ${s.groupName}. Tú lo revisas antes de guardar.`), `/classes/${s.id}/close`, say('Check it', 'Revisar'))
          : answer(say('Every class you have taught is already closed.', 'Ya cerraste todas las clases que diste.'), '/classes', say('See my classes', 'Ver mis clases'));
      }
      case 'mark': {
        const n = (await pending(c)).length;
        return n ? answer(say(`${n} ${n === 1 ? 'answer is' : 'answers are'} waiting.`, n === 1 ? 'Hay 1 respuesta esperando.' : `Hay ${n} respuestas esperando.`), '/mark', say('Mark', 'Calificar'))
          : answer(say('No answers are waiting.', 'No hay respuestas esperando.'), null, null);
      }
      case 'student':
        if (student) return answer(say(`Here is how ${student.displayName} is doing.`, `Así va ${student.displayName}.`), `/students/${student.id}`, say('Open', 'Abrir'));
        return answer(say('I couldn’t tell which student you mean.', 'No supe de qué alumno hablas.'), '/students', say('See my students', 'Ver mis alumnos'));
      case 'students':
        return answer(say('Here are your students.', 'Estos son tus alumnos.'), '/students', say('See my students', 'Ver mis alumnos'));
      case 'report': {
        const groups = (await db.execute<{ id: string; name: string }>(sql`select g.id, g.name from treoo.student_group g where g.academy_id = ${c.academyId} ${mine(c)}`)).rows;
        const g = groups.find((x) => plain(text).includes(plain(x.name)));
        return answer(say('The report is ready. Check it before you send it.', 'El informe está listo. Revísalo antes de enviarlo.'), `/report${g ? `?group=${g.id}` : ''}`, say('See the report', 'Ver el informe'));
      }
      default:
        return answer(intent.reply ?? say('I can plan a class, start one, mark answers or tell you how a student is doing.', 'Puedo preparar una clase, empezarla, calificar respuestas o decirte cómo va un alumno.'), null, null);
    }
  });

  /** Turns "how it went" into a class record for the teacher to check. Nothing is stored here. */
  app.post('/close/:id', limit, async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const { id } = parse(uuidParam, req.params);
    const { text } = parse(z.object({ text: reqText(4000, 'Message') }), req.body);
    const [s] = await db.select().from(classSession).where(and(eq(classSession.id, id), eq(classSession.academyId, c.academyId)));
    if (!s) throw notFound('Class');
    await getManagedGroup(db, c, s.groupId);
    const roster = await db.select({ id: appUser.id, displayName: appUser.displayName }).from(enrollment)
      .innerJoin(appUser, eq(appUser.id, enrollment.studentId)).where(and(eq(enrollment.groupId, s.groupId), eq(enrollment.academyId, c.academyId)));
    try {
      const people = await hiderFor(db, c);
      const { result: marked, origin } = await ai.runTask(closeTask(text, s.topic && people.hide(s.topic), people.hide(text)));
      const result = people.show(marked);
      const attendance: Record<string, 'absent' | 'late'> = {};
      const unknown: string[] = [];
      for (const status of ['late', 'absent'] as const) {
        for (const name of result[status]) { const m = matchStudent(name, roster); if (m) attendance[m.id] = status; else if (!unknown.includes(name)) unknown.push(name); }
      }
      const here = roster.filter((s) => attendance[s.id] !== 'absent');
      const named = (names: string[]) => names.flatMap((n) => { const m = matchStudent(n, here); return m ? [m.id] : []; });
      const notYet = named(result.notYet);
      const gotIt = (result.allGotIt || othersGotIt(text) ? here.map((s) => s.id) : named(result.gotIt)).filter((x) => !notYet.includes(x));
      return { attendance, unknown, gotIt, notYet, notes: result.notes, forStudents: result.forStudents, nextTime: result.nextTime, origin };
    } catch (e) {
      if (e instanceof AiUnavailableError) throw new HttpError(503, 'ai_unavailable', `${e.message} You can still fill it in yourself.`);
      throw e;
    }
  });

  /** What the teacher left written in the last class taught to a group. */
  app.get('/last-class', async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const { groupId } = parse(z.object({ groupId: z.string().uuid() }), req.query);
    await getManagedGroup(db, c, groupId);
    const r = await db.execute<{ id: string; scheduledOn: string; privateNotes: string | null }>(sql`
      select id, scheduled_on::text as "scheduledOn", private_notes as "privateNotes" from treoo.class_session
      where academy_id = ${c.academyId} and group_id = ${groupId} and status = 'delivered' order by scheduled_on desc, start_time desc nulls last limit 1`);
    return { last: r.rows[0] ?? null };
  });

  // ---------- Marking, one answer at a time ----------

  const pending = async (c: Ctx) => (await db.execute<{ id: string; studentId: string; studentName: string; groupName: string; prompt: string; type: string; answer: unknown; points: number; createdAt: string }>(sql`
    select t.id, u.id as "studentId", u.display_name as "studentName", g.name as "groupName", e.prompt, e.type, t.answer, e.points, t.created_at as "createdAt"
    from treoo.attempt t join treoo.assignment a on a.id = t.assignment_id join treoo.exercise e on e.id = a.exercise_id
    join treoo.student_group g on g.id = a.group_id join treoo.app_user u on u.id = t.student_id
    where t.academy_id = ${c.academyId} ${mine(c)} and t.auto_score is null and t.teacher_score is null
    order by t.created_at limit 100`)).rows;

  app.get('/marking', async (req) => ({ items: await pending(ctx(req, 'teacher', 'admin')) }));

  /** A suggested mark and comment. The student sees nothing until the teacher saves it. */
  app.post('/marking/:id', limit, async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const { id } = parse(uuidParam, req.params);
    const [row] = await db.select({ at: attempt, ex: exercise, g: studentGroup }).from(attempt)
      .innerJoin(assignment, eq(assignment.id, attempt.assignmentId)).innerJoin(exercise, eq(exercise.id, assignment.exerciseId))
      .innerJoin(studentGroup, eq(studentGroup.id, assignment.groupId)).where(and(eq(attempt.id, id), eq(attempt.academyId, c.academyId)));
    if (!row) throw notFound('Answer');
    await getManagedGroup(db, c, row.g.id);
    if (typeof row.at.answer !== 'string') throw badRequest('Only written answers need a mark.');
    try {
      const people = await hiderFor(db, c);
      const topic = row.ex.topic && people.hide(row.ex.topic);
      const r = people.show(await ai.evaluatePracticeAnswer({
        topic: topic ?? 'General English', cefr: row.g.level ?? 'B1', skill: topic ?? 'Writing', type: row.ex.type, prompt: people.hide(row.ex.prompt),
        modelAnswer: typeof row.ex.correctAnswer === 'string' ? people.hide(row.ex.correctAnswer) : null, answer: people.hide(row.at.answer),
      }));
      const end = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
      const comment = [r.strengths[0] && `Went well: ${end(r.strengths[0])}`, r.weaknesses[0] && `Next: ${r.weaknesses.slice(0, Math.max(1, r.corrections.length)).map(end).join(' ')}`].filter(Boolean).join(' ') || r.feedback;
      return { score: Math.round(r.score * row.ex.points * 2) / 2, comment, origin: r.origin };
    } catch (e) {
      if (e instanceof AiUnavailableError) throw new HttpError(503, 'ai_unavailable', `${e.message} You can still mark it yourself.`);
      throw e;
    }
  });
};
