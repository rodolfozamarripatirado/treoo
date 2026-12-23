import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ctx } from '../auth/context.js';
import { hashPassword } from '../auth/password.js';
import {
  academy, appUser, candidate, classSession, membership, payrollAdjustment, payrollRun, studentGroup,
  teacherAttendance, teacherObservation, teacherPayRate, teacherProfile, teacherWorkEntry,
} from '../db/schema.js';
import { memberRole } from '../lib/access.js';
import { accountEmail } from '../lib/accounts.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { academyTimeZone, localToday } from '../lib/schedule.js';
import { feedbackSummary, observations } from '../lib/staff-reviews.js';
import {
  academyCurrency, addMonths, averageChange, computePayroll, groupStats, growthBySkill, isWorked, monthRange, studentGrowth, teacherMembers, teacherStats, workedClasses,
} from '../lib/staff.js';
import { isoDate, optText, parse, reqText, uuidParam } from '../lib/validate.js';

const Month = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'Use the format YYYY-MM.');
const RealDate = isoDate.refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d, 'That date does not exist.');
const optDate = RealDate.nullable().optional().transform((v) => v ?? null);
const Cents = z.number().int().max(100_000_000);
const Level = z.enum(['B1', 'B2', 'C1', 'C2', 'Native']).nullable().optional().transform((v) => v ?? null);
const Background = {
  phone: optText(40), englishLevel: Level,
  certifications: z.array(reqText(80, 'Certificate')).max(20).default([]),
  experienceYears: z.number().int().min(0).max(70).nullable().optional().transform((v) => v ?? null),
};
const Stage = z.enum(['applied', 'interview', 'demo_class', 'offer', 'rejected']);
const CandidateBody = z.object({ name: reqText(120, 'Name'), email: z.string().trim().email('Enter a valid email.').max(200), ...Background, notes: optText(3000) });
const Score = z.number().int().min(1).max(5);

/** Everything the administration needs about its teachers. Admin only: it includes pay. */
export const staffRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.svc;
  app.addHook('preHandler', async (req) => { ctx(req, 'admin'); });

  const now = async (academyId: string) => localToday(await academyTimeZone(db, academyId));
  const requireTeacher = async (academyId: string, id: string) => {
    if (await memberRole(db, academyId, id) !== 'teacher') throw notFound('Teacher');
  };

  // ---------- Overview ----------
  app.get('/overview', async (req) => {
    const c = ctx(req, 'admin');
    const today = await now(c.academyId);
    const month = parse(z.object({ month: Month.optional() }), req.query).month ?? today.slice(0, 7);
    const { from, to } = monthRange(month);
    const last = addMonths(today.slice(0, 7), -1);
    const [teachers, groups, growth, classes, payroll, lastRun, lastPayroll, open, people, active] = await Promise.all([
      teacherStats(db, c.academyId, month, today), groupStats(db, c.academyId), studentGrowth(db, c.academyId),
      workedClasses(db, c.academyId, from, to, today), computePayroll(db, c.academyId, month, today),
      db.select({ paidAt: payrollRun.paidAt }).from(payrollRun).where(and(eq(payrollRun.academyId, c.academyId), eq(payrollRun.month, last))),
      computePayroll(db, c.academyId, last, today),
      db.execute<{ candidates: number; toConfirm: number }>(sql`select
        (select count(*)::int from treoo.candidate where academy_id = ${c.academyId} and stage not in ('hired', 'rejected')) as candidates,
        (select count(*)::int from treoo.class_session s where s.academy_id = ${c.academyId} and s.status = 'planned' and s.scheduled_on < ${today}::date
          and not exists (select 1 from treoo.teacher_attendance ta where ta.session_id = s.id)) as "toConfirm"`),
      db.execute<{ students: number; attendanceRate: number | null }>(sql`select
        (select count(distinct student_id)::int from treoo.enrollment where academy_id = ${c.academyId}) as students,
        (select round(100.0 * count(*) filter (where a.status in ('present','late')) / nullif(count(*) filter (where a.status in ('present','late','absent')), 0))::int
          from treoo.attendance a join treoo.class_session s on s.id = a.session_id
          where a.academy_id = ${c.academyId} and s.status <> 'cancelled' and s.scheduled_on between ${from}::date and ${to}::date) as "attendanceRate"`),
      db.execute<{ month: string; students: number }>(sql`
        select to_char(s.scheduled_on, 'YYYY-MM') as month, count(distinct a.student_id)::int as students
        from treoo.attendance a join treoo.class_session s on s.id = a.session_id
        where a.academy_id = ${c.academyId} and a.status in ('present','late') and s.status <> 'cancelled'
          and s.scheduled_on between ${`${addMonths(month, -5)}-01`}::date and ${to}::date group by 1`),
    ]);
    const worked = classes.filter(isWorked);
    const cutoff = new Date(Date.parse(today) - 180 * 86_400_000).toISOString().slice(0, 10);
    return {
      today, month, currency: payroll.currency,
      totals: {
        students: people.rows[0]!.students, teachers: teachers.filter((t) => t.status !== 'ended').length, groups: groups.length,
        classesTaught: worked.length, classesPlanned: classes.filter((x) => x.state !== 'cancelled').length,
        minutes: worked.reduce((s, x) => s + x.minutes, 0), attendanceRate: people.rows[0]!.attendanceRate,
        growth: averageChange(growth), growthStudents: new Set(growth.map((g) => g.studentId)).size, payrollCents: payroll.totalCents,
      },
      todo: {
        toConfirm: open.rows[0]!.toConfirm, candidates: open.rows[0]!.candidates,
        payroll: lastRun[0] ? (lastRun[0].paidAt ? null : { month: last, step: 'pay' }) : lastPayroll.totalCents ? { month: last, step: 'approve' } : null,
        toObserve: teachers.filter((t) => t.status === 'active' && t.groups > 0 && (!t.lastObservedOn || t.lastObservedOn < cutoff)).map((t) => ({ id: t.id, displayName: t.displayName })),
      },
      activeByMonth: Array.from({ length: 6 }, (_, i) => addMonths(month, i - 5)).map((m) => ({ month: m, students: active.rows.find((r) => r.month === m)?.students ?? 0 })),
      skills: growthBySkill(growth), groups, teachers,
    };
  });

  app.put('/settings', async (req) => {
    const c = ctx(req, 'admin');
    const { currency } = parse(z.object({ currency: z.string().regex(/^[A-Z]{3}$/).refine((x) => Intl.supportedValuesOf('currency').includes(x), 'Unknown currency.') }), req.body);
    await db.update(academy).set({ currency }).where(eq(academy.id, c.academyId));
    return { currency };
  });

  // ---------- Teachers ----------
  app.get('/teachers', async (req) => {
    const c = ctx(req, 'admin');
    const today = await now(c.academyId);
    return teacherStats(db, c.academyId, today.slice(0, 7), today);
  });

  app.get('/teachers/:id', async (req) => {
    const c = ctx(req, 'admin');
    const { id } = parse(uuidParam, req.params);
    await requireTeacher(c.academyId, id);
    const today = await now(c.academyId);
    const month = today.slice(0, 7);
    const first = addMonths(month, -5);
    const [stats, groups, growth, classes, rates, [profile], [user], feedback, obs, currency, students] = await Promise.all([
      teacherStats(db, c.academyId, month, today), groupStats(db, c.academyId), studentGrowth(db, c.academyId),
      workedClasses(db, c.academyId, `${first}-01`, monthRange(month).to, today),
      db.select({ id: teacherPayRate.id, unit: teacherPayRate.unit, amountCents: teacherPayRate.amountCents, effectiveFrom: teacherPayRate.effectiveFrom })
        .from(teacherPayRate).where(and(eq(teacherPayRate.academyId, c.academyId), eq(teacherPayRate.teacherId, id))).orderBy(desc(teacherPayRate.effectiveFrom)),
      db.select().from(teacherProfile).where(and(eq(teacherProfile.academyId, c.academyId), eq(teacherProfile.userId, id))),
      db.select({ email: appUser.email }).from(appUser).where(eq(appUser.id, id)),
      feedbackSummary(db, c.academyId, id), observations(db, c.academyId, id), academyCurrency(db, c.academyId),
      db.execute<{ id: string; displayName: string; groupId: string; groupName: string; attendanceRate: number | null }>(sql`
        select u.id, u.display_name as "displayName", g.id as "groupId", g.name as "groupName",
          (select round(100.0 * count(*) filter (where a.status in ('present','late')) / nullif(count(*) filter (where a.status in ('present','late','absent')), 0))::int
            from treoo.attendance a join treoo.class_session s on s.id = a.session_id where s.group_id = g.id and a.student_id = u.id and s.status <> 'cancelled') as "attendanceRate"
        from treoo.enrollment e join treoo.student_group g on g.id = e.group_id join treoo.app_user u on u.id = e.student_id
        where g.academy_id = ${c.academyId} and g.teacher_id = ${id} order by u.display_name, g.name`),
    ]);
    const mine = groups.filter((g) => g.teacherId === id);
    const worked = classes.filter((x) => x.teacherId === id && isWorked(x));
    return {
      ...stats.find((s) => s.id === id)!, email: user!.email, today, currency,
      profile: {
        status: profile?.status ?? 'active', hiredOn: profile?.hiredOn ?? null, endedOn: profile?.endedOn ?? null, phone: profile?.phone ?? null,
        englishLevel: profile?.englishLevel ?? null, certifications: profile?.certifications ?? [], experienceYears: profile?.experienceYears ?? null, specialties: profile?.specialties ?? null,
      },
      rates, currentRate: rates.find((r) => r.effectiveFrom <= today) ?? null,
      hoursByMonth: Array.from({ length: 6 }, (_, i) => addMonths(first, i)).map((m) => ({ month: m, minutes: worked.filter((x) => x.date.startsWith(m)).reduce((s, x) => s + x.minutes, 0) })),
      groupList: mine.map((g) => ({ ...g, growth: averageChange(growth.filter((x) => x.groupId === g.id)) })),
      studentList: students.rows.map((s) => {
        const g = growth.find((x) => x.studentId === s.id && x.groupId === s.groupId);
        return { ...s, first: g?.first ?? null, last: g?.last ?? null, change: g?.change ?? null };
      }),
      feedbackDetail: feedback, observationList: obs,
    };
  });

  app.put('/teachers/:id/profile', async (req) => {
    const c = ctx(req, 'admin');
    const { id } = parse(uuidParam, req.params);
    await requireTeacher(c.academyId, id);
    const b = parse(z.object({ status: z.enum(['active', 'on_leave', 'ended']), hiredOn: optDate, endedOn: optDate, ...Background, specialties: optText(500) }), req.body);
    if (b.status === 'ended' && !b.endedOn) throw badRequest('Add the last working day.');
    if (b.status !== 'ended') b.endedOn = null;
    if (b.hiredOn && b.endedOn && b.endedOn < b.hiredOn) throw badRequest('The last working day must be after the first.');
    const [p] = await db.insert(teacherProfile).values({ academyId: c.academyId, userId: id, ...b })
      .onConflictDoUpdate({ target: [teacherProfile.academyId, teacherProfile.userId], set: { ...b, updatedAt: new Date() } }).returning();
    return p;
  });

  /** A new agreement never rewrites earlier ones; the same start date corrects a mistake. */
  app.post('/teachers/:id/rates', async (req, reply) => {
    const c = ctx(req, 'admin');
    const { id } = parse(uuidParam, req.params);
    await requireTeacher(c.academyId, id);
    const b = parse(z.object({ unit: z.enum(['hour', 'class', 'month']), amountCents: Cents.positive('Enter an amount above zero.'), effectiveFrom: RealDate }), req.body);
    const [r] = await db.insert(teacherPayRate).values({ academyId: c.academyId, teacherId: id, ...b })
      .onConflictDoUpdate({ target: [teacherPayRate.academyId, teacherPayRate.teacherId, teacherPayRate.effectiveFrom], set: { unit: b.unit, amountCents: b.amountCents } }).returning();
    return reply.status(201).send(r);
  });

  app.post('/teachers/:id/observations', async (req, reply) => {
    const c = ctx(req, 'admin');
    const { id } = parse(uuidParam, req.params);
    await requireTeacher(c.academyId, id);
    const b = parse(z.object({
      observedOn: RealDate, groupId: z.string().uuid().nullable().optional().transform((v) => v ?? null),
      scores: z.object({ planning: Score, clarity: Score, participation: Score, correction: Score, classroom: Score }),
      strengths: optText(2000), nextSteps: optText(2000), sharedWithTeacher: z.boolean().default(false),
    }), req.body);
    if (b.observedOn > await now(c.academyId)) throw badRequest('The class must have happened already.');
    if (b.groupId) {
      const [g] = await db.select({ id: studentGroup.id }).from(studentGroup).where(and(eq(studentGroup.id, b.groupId), eq(studentGroup.academyId, c.academyId)));
      if (!g) throw badRequest('That group does not belong to this academy.');
    }
    const [o] = await db.insert(teacherObservation).values({ academyId: c.academyId, teacherId: id, observerId: c.userId, ...b }).returning();
    return reply.status(201).send(o);
  });
  app.put('/observations/:id/share', async (req) => {
    const c = ctx(req, 'admin');
    const { id } = parse(uuidParam, req.params);
    const { shared } = parse(z.object({ shared: z.boolean() }), req.body);
    const [o] = await db.update(teacherObservation).set({ sharedWithTeacher: shared }).where(and(eq(teacherObservation.id, id), eq(teacherObservation.academyId, c.academyId))).returning({ id: teacherObservation.id });
    if (!o) throw notFound('Observation');
    return { ok: true };
  });

  // ---------- Teacher attendance ----------
  app.get('/attendance', async (req) => {
    const c = ctx(req, 'admin');
    const q = parse(z.object({ from: RealDate, to: RealDate }), req.query);
    if (q.to < q.from || Date.parse(q.to) - Date.parse(q.from) > 62 * 86_400_000) throw badRequest('Choose up to two months.');
    const today = await now(c.academyId);
    const entries = await db.select({ id: teacherWorkEntry.id, teacherId: teacherWorkEntry.teacherId, teacherName: appUser.displayName, date: teacherWorkEntry.workedOn, minutes: teacherWorkEntry.minutes, description: teacherWorkEntry.description })
      .from(teacherWorkEntry).innerJoin(appUser, eq(appUser.id, teacherWorkEntry.teacherId))
      .where(and(eq(teacherWorkEntry.academyId, c.academyId), sql`${teacherWorkEntry.workedOn} between ${q.from}::date and ${q.to}::date`)).orderBy(asc(teacherWorkEntry.workedOn));
    return { today, classes: await workedClasses(db, c.academyId, q.from, q.to, today), entries };
  });

  /** Every past class nobody marked, whatever its date. */
  app.get('/attendance/pending', async (req) => {
    const c = ctx(req, 'admin');
    const today = await now(c.academyId);
    return (await workedClasses(db, c.academyId, '2000-01-01', today, today)).filter((x) => x.state === 'to_confirm');
  });

  app.put('/attendance/:id', async (req) => {
    const c = ctx(req, 'admin');
    const { id } = parse(uuidParam, req.params);
    const b = parse(z.object({
      status: z.enum(['present', 'late', 'absent']), teacherId: z.string().uuid().optional(),
      minutes: z.number().int().min(0).max(1440).nullable().optional().transform((v) => v ?? null), note: optText(500),
    }), req.body);
    const [s] = await db.select().from(classSession).where(and(eq(classSession.id, id), eq(classSession.academyId, c.academyId)));
    if (!s) throw notFound('Class');
    if (s.status === 'cancelled') throw badRequest('This class was cancelled.');
    if (s.scheduledOn > await now(c.academyId)) throw badRequest('This class has not happened yet.');
    const teacherId = b.status === 'absent' ? s.teacherId : b.teacherId ?? s.teacherId;
    if (teacherId !== s.teacherId) await requireTeacher(c.academyId, teacherId);
    const v = { teacherId, status: b.status, minutes: b.status === 'absent' ? null : b.minutes, note: b.note, recordedBy: c.userId };
    await db.insert(teacherAttendance).values({ sessionId: id, academyId: c.academyId, ...v })
      .onConflictDoUpdate({ target: teacherAttendance.sessionId, set: { ...v, updatedAt: new Date() } });
    return { ok: true };
  });

  app.post('/work-entries', async (req, reply) => {
    const c = ctx(req, 'admin');
    const b = parse(z.object({ teacherId: z.string().uuid(), workedOn: RealDate, minutes: z.number().int().min(1, 'Enter the time worked.').max(1440), description: reqText(200, 'Description') }), req.body);
    await requireTeacher(c.academyId, b.teacherId);
    const [e] = await db.insert(teacherWorkEntry).values({ academyId: c.academyId, ...b }).returning();
    return reply.status(201).send(e);
  });
  app.delete('/work-entries/:id', async (req) => {
    const c = ctx(req, 'admin');
    const { id } = parse(uuidParam, req.params);
    const [e] = await db.delete(teacherWorkEntry).where(and(eq(teacherWorkEntry.id, id), eq(teacherWorkEntry.academyId, c.academyId))).returning({ id: teacherWorkEntry.id });
    if (!e) throw notFound('Work entry');
    return { ok: true };
  });

  // ---------- Payroll ----------
  const run = async (academyId: string, month: string) =>
    (await db.select({ r: payrollRun, approvedBy: appUser.displayName }).from(payrollRun).innerJoin(appUser, eq(appUser.id, payrollRun.approvedBy))
      .where(and(eq(payrollRun.academyId, academyId), eq(payrollRun.month, month))))[0];
  const openMonth = async (academyId: string, month: string) => {
    if (await run(academyId, month)) throw conflict('This month is already approved. Reopen it to make changes.');
  };

  /** Someone hired later appears with nothing to pay; that is not a change. */
  const amounts = (lines: { teacherId: string; totalCents: number }[]) => JSON.stringify(lines.filter((l) => l.totalCents).map((l) => [l.teacherId, l.totalCents]).sort());

  app.get('/payroll', async (req, reply) => {
    const c = ctx(req, 'admin');
    const { month, format } = parse(z.object({ month: Month, format: z.enum(['json', 'csv']).default('json') }), req.query);
    const live = await computePayroll(db, c.academyId, month, await now(c.academyId));
    const saved = await run(c.academyId, month);
    const shown = saved ? { currency: saved.r.currency, lines: saved.r.lines, totalCents: saved.r.totalCents } : live;
    if (format === 'csv') {
      // A leading = + - @ would run as a formula in a spreadsheet.
      const esc = (v: string | number) => `"${(typeof v === 'string' ? v.replace(/^[=+\-@\t\r]/, "'$&") : String(v)).replace(/"/g, '""')}"`;
      const h = (m: number) => Math.round((m / 60) * 100) / 100;
      const rows = shown.lines.map((l) => [l.teacherName, l.classes, h(l.classMinutes), h(l.extraMinutes), l.items.map((i) => `${i.label}: ${(i.amountCents / 100).toFixed(2)}`).join('; '), (l.totalCents / 100).toFixed(2), shown.currency]);
      reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="payroll-${month}.csv"`);
      return '\ufeff' + [['Teacher', 'Classes', 'Class hours', 'Other hours', 'Detail', 'Total before tax', 'Currency'], ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
    }
    const adjustments = await db.select({ id: payrollAdjustment.id, teacherId: payrollAdjustment.teacherId, label: payrollAdjustment.label, amountCents: payrollAdjustment.amountCents })
      .from(payrollAdjustment).where(and(eq(payrollAdjustment.academyId, c.academyId), eq(payrollAdjustment.month, month))).orderBy(asc(payrollAdjustment.createdAt));
    return {
      month, ...shown, adjustments, status: saved ? (saved.r.paidAt ? 'paid' : 'approved') : 'open',
      approvedAt: saved?.r.approvedAt ?? null, approvedBy: saved?.approvedBy ?? null, paidAt: saved?.r.paidAt ?? null,
      /** Hours or pay changed after approval; the approved amounts stay as they were. */
      liveTotalCents: live.totalCents, changedSince: !!saved && amounts(live.lines) !== amounts(saved.r.lines),
    };
  });

  app.post('/payroll/adjustments', async (req, reply) => {
    const c = ctx(req, 'admin');
    const b = parse(z.object({ teacherId: z.string().uuid(), month: Month, label: reqText(120, 'Reason'), amountCents: Cents.min(-100_000_000).refine((x) => x !== 0, 'Enter an amount.') }), req.body);
    // Someone who left can still be owed an amount.
    if (!(await teacherMembers(db, c.academyId)).some((t) => t.id === b.teacherId)) throw notFound('Teacher');
    await openMonth(c.academyId, b.month);
    const [a] = await db.insert(payrollAdjustment).values({ academyId: c.academyId, ...b }).returning();
    return reply.status(201).send(a);
  });
  app.delete('/payroll/adjustments/:id', async (req) => {
    const c = ctx(req, 'admin');
    const { id } = parse(uuidParam, req.params);
    const [a] = await db.select().from(payrollAdjustment).where(and(eq(payrollAdjustment.id, id), eq(payrollAdjustment.academyId, c.academyId)));
    if (!a) throw notFound('Amount');
    await openMonth(c.academyId, a.month);
    await db.delete(payrollAdjustment).where(eq(payrollAdjustment.id, id));
    return { ok: true };
  });

  /** Freezes the month. The total the admin saw must still be the current one. */
  app.post('/payroll/:month/approve', async (req, reply) => {
    const c = ctx(req, 'admin');
    const { month } = parse(z.object({ month: Month }), req.params);
    const { totalCents } = parse(z.object({ totalCents: z.number().int() }), req.body);
    const today = await now(c.academyId);
    if (month > today.slice(0, 7)) throw badRequest('This month has not started yet.');
    await openMonth(c.academyId, month);
    const live = await computePayroll(db, c.academyId, month, today);
    if (live.totalCents !== totalCents) throw conflict('The amounts changed since you opened this page. Check them again before approving.');
    const [r] = await db.insert(payrollRun).values({ academyId: c.academyId, month, ...live, approvedBy: c.userId }).onConflictDoNothing().returning({ id: payrollRun.id });
    if (!r) throw conflict('Someone else just approved this month.');
    return reply.status(201).send({ status: 'approved' });
  });
  app.post('/payroll/:month/paid', async (req) => {
    const c = ctx(req, 'admin');
    const { month } = parse(z.object({ month: Month }), req.params);
    const [r] = await db.update(payrollRun).set({ paidAt: new Date() }).where(and(eq(payrollRun.academyId, c.academyId), eq(payrollRun.month, month), sql`${payrollRun.paidAt} is null`)).returning({ id: payrollRun.id });
    if (!r) throw conflict('Approve the month before marking it as paid.');
    return { status: 'paid' };
  });
  app.post('/payroll/:month/reopen', async (req) => {
    const c = ctx(req, 'admin');
    const { month } = parse(z.object({ month: Month }), req.params);
    const [r] = await db.delete(payrollRun).where(and(eq(payrollRun.academyId, c.academyId), eq(payrollRun.month, month), sql`${payrollRun.paidAt} is null`)).returning({ id: payrollRun.id });
    if (!r) throw conflict('Only an approved month that is not paid yet can be reopened.');
    return { status: 'open' };
  });

  // ---------- Hiring ----------
  app.get('/candidates', async (req) => {
    const c = ctx(req, 'admin');
    return db.select().from(candidate).where(eq(candidate.academyId, c.academyId)).orderBy(asc(candidate.createdAt));
  });
  app.post('/candidates', async (req, reply) => {
    const c = ctx(req, 'admin');
    const [r] = await db.insert(candidate).values({ academyId: c.academyId, ...parse(CandidateBody, req.body) }).returning();
    return reply.status(201).send(r);
  });
  const updateCandidate = async (academyId: string, id: string, set: Partial<typeof candidate.$inferInsert>) => {
    const [r] = await db.update(candidate).set({ ...set, updatedAt: new Date() }).where(and(eq(candidate.id, id), eq(candidate.academyId, academyId), sql`${candidate.stage} <> 'hired'`)).returning();
    if (r) return r;
    const [x] = await db.select({ id: candidate.id }).from(candidate).where(and(eq(candidate.id, id), eq(candidate.academyId, academyId)));
    throw x ? conflict('This person is already a teacher. Edit the teacher card instead.') : notFound('Candidate');
  };
  app.put('/candidates/:id', async (req) => {
    const c = ctx(req, 'admin');
    return updateCandidate(c.academyId, parse(uuidParam, req.params).id, parse(CandidateBody, req.body));
  });
  app.put('/candidates/:id/stage', async (req) => {
    const c = ctx(req, 'admin');
    return updateCandidate(c.academyId, parse(uuidParam, req.params).id, parse(z.object({ stage: Stage }), req.body));
  });

  /** Turns a candidate into a teacher: account, access to the academy and a profile with what is already known. */
  app.post('/candidates/:id/hire', async (req, reply) => {
    const c = ctx(req, 'admin');
    const { id } = parse(uuidParam, req.params);
    const b = parse(z.object({ hiredOn: RealDate, password: z.string().min(10, 'Use at least 10 characters.').max(200).optional() }), req.body);
    const teacherId = await db.transaction(async (tx) => {
      const [p] = await tx.select().from(candidate).where(and(eq(candidate.id, id), eq(candidate.academyId, c.academyId))).for('update');
      if (!p) throw notFound('Candidate');
      if (p.stage === 'hired') throw conflict('This person was already hired.');
      const email = accountEmail(req.auth!.email, p.email);
      let [user] = await tx.select().from(appUser).where(sql`lower(${appUser.email}) = lower(${email})`);
      if (!user) {
        if (!b.password) throw badRequest('Set a first password for this new account.');
        [user] = await tx.insert(appUser).values({ email, displayName: p.name, passwordHash: await hashPassword(b.password) }).returning();
      }
      const added = await tx.insert(membership).values({ academyId: c.academyId, userId: user!.id, role: 'teacher' }).onConflictDoNothing().returning();
      if (!added.length) throw conflict('Someone with this email already belongs to the academy.');
      const known = { status: 'active' as const, hiredOn: b.hiredOn, endedOn: null, phone: p.phone, englishLevel: p.englishLevel, certifications: p.certifications, experienceYears: p.experienceYears };
      await tx.insert(teacherProfile).values({ academyId: c.academyId, userId: user!.id, ...known })
        .onConflictDoUpdate({ target: [teacherProfile.academyId, teacherProfile.userId], set: known });
      await tx.update(candidate).set({ stage: 'hired', hiredUserId: user!.id, updatedAt: new Date() }).where(eq(candidate.id, id));
      return user!.id;
    });
    return reply.status(201).send({ teacherId });
  });
};
