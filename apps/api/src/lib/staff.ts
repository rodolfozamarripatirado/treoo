import { and, asc, eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { academy, assessment, payrollAdjustment, teacherObservation, teacherPayRate, teacherWorkEntry, type PayrollLine, type SkillScores } from '../db/schema.js';
import { MIN_FEEDBACK, mean, observationAverage } from './staff-reviews.js';

// ---------- Dates ----------

export const monthRange = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(days).padStart(2, '0')}`, days };
};
export const addMonths = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

// ---------- Hours: one rule for attendance, statistics and payroll ----------

export type WorkState = 'present' | 'late' | 'absent' | 'cancelled' | 'to_confirm' | 'scheduled';
export interface WorkedClass {
  sessionId: string; date: string; startTime: string | null; endTime: string | null;
  groupId: string; groupName: string; topic: string | null;
  /** Teacher of the class, and who was there (differs with a substitute). */
  plannedTeacherId: string; plannedTeacherName: string; teacherId: string; teacherName: string;
  state: WorkState; scheduledMinutes: number | null; minutes: number; missingTime: boolean; note: string | null; corrected: boolean;
}

/**
 * Every class between two dates with who worked it and for how long.
 * Marked as taught = the teacher was there, for the scheduled time, unless an admin corrected it.
 * A past class nobody marked is "to confirm": it adds no hours and is never assumed to be an absence.
 */
export async function workedClasses(db: Db, academyId: string, from: string, to: string, today: string): Promise<WorkedClass[]> {
  const res = await db.execute<{
    sessionId: string; date: string; startTime: string | null; endTime: string | null; groupId: string; groupName: string; topic: string | null;
    plannedTeacherId: string; plannedTeacherName: string; teacherId: string; teacherName: string; status: string; record: 'present' | 'late' | 'absent' | null;
    recordMinutes: number | null; scheduledMinutes: number | null; note: string | null;
  }>(sql`
    select s.id as "sessionId", s.scheduled_on::text as date, to_char(s.start_time, 'HH24:MI') as "startTime", to_char(s.end_time, 'HH24:MI') as "endTime",
      g.id as "groupId", g.name as "groupName", s.topic, s.teacher_id as "plannedTeacherId", pu.display_name as "plannedTeacherName",
      u.id as "teacherId", u.display_name as "teacherName", s.status, ta.status as record, ta.minutes as "recordMinutes", ta.note,
      (extract(epoch from (s.end_time - s.start_time)) / 60)::int as "scheduledMinutes"
    from treoo.class_session s join treoo.student_group g on g.id = s.group_id
    left join treoo.teacher_attendance ta on ta.session_id = s.id
    join treoo.app_user pu on pu.id = s.teacher_id
    join treoo.app_user u on u.id = coalesce(ta.teacher_id, s.teacher_id)
    where s.academy_id = ${academyId} and s.scheduled_on between ${from}::date and ${to}::date
    order by s.scheduled_on, s.start_time nulls last, g.name, s.id`);
  return res.rows.map(({ status, record, recordMinutes, ...r }) => {
    const state: WorkState = status === 'cancelled' ? 'cancelled' : record ?? (status === 'delivered' ? 'present' : r.date < today ? 'to_confirm' : 'scheduled');
    const worked = state === 'present' || state === 'late';
    const known = recordMinutes ?? r.scheduledMinutes;
    return { ...r, state, minutes: worked ? known ?? 0 : 0, missingTime: worked && known === null, corrected: record !== null };
  });
}
export const isWorked = (c: WorkedClass) => c.state === 'present' || c.state === 'late';

// ---------- Payroll ----------

export const money = (cents: number, currency: string) => new Intl.NumberFormat('en-IE', { style: 'currency', currency }).format(cents / 100);
const hours = (min: number) => `${Math.round((min / 60) * 100) / 100} h`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const dayNumber = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

export const academyCurrency = async (db: Db, academyId: string) =>
  (await db.select({ currency: academy.currency }).from(academy).where(eq(academy.id, academyId)))[0]!.currency;

interface Member extends Record<string, unknown> { id: string; displayName: string; status: 'active' | 'on_leave' | 'ended'; hiredOn: string | null; endedOn: string | null }
/** Teachers of the school, and those removed from it: what they earned before leaving is still owed. */
export async function teacherMembers(db: Db, academyId: string): Promise<Member[]> {
  const res = await db.execute<Member>(sql`
    select u.id, u.display_name as "displayName", coalesce(p.status::text, 'active') as status, p.hired_on::text as "hiredOn", p.ended_on::text as "endedOn"
    from treoo.membership m join treoo.app_user u on u.id = m.user_id
    left join treoo.teacher_profile p on p.academy_id = m.academy_id and p.user_id = m.user_id
    where m.academy_id = ${academyId} and m.role = 'teacher'
    union all
    select u.id, u.display_name, 'ended', p.hired_on::text, least(p.ended_on, (f.removed_at at time zone a.timezone)::date)::text
    from treoo.former_member f join treoo.app_user u on u.id = f.user_id join treoo.academy a on a.id = f.academy_id
    left join treoo.teacher_profile p on p.academy_id = f.academy_id and p.user_id = f.user_id
    where f.academy_id = ${academyId} and f.role = 'teacher' and not exists (select 1 from treoo.membership m where m.academy_id = f.academy_id and m.user_id = f.user_id)
    order by 2, 1`);
  return res.rows;
}

/** Gross pay for a month, before any tax. Each item says where its amount comes from. */
export async function computePayroll(db: Db, academyId: string, month: string, today: string): Promise<{ currency: string; lines: PayrollLine[]; totalCents: number }> {
  const { from, to, days } = monthRange(month);
  const [currency, members, classes, rates, extras, adjustments] = await Promise.all([
    academyCurrency(db, academyId), teacherMembers(db, academyId), workedClasses(db, academyId, from, to, today),
    db.select().from(teacherPayRate).where(eq(teacherPayRate.academyId, academyId)).orderBy(asc(teacherPayRate.effectiveFrom)),
    db.select().from(teacherWorkEntry).where(and(eq(teacherWorkEntry.academyId, academyId), sql`${teacherWorkEntry.workedOn} between ${from}::date and ${to}::date`)),
    db.select().from(payrollAdjustment).where(and(eq(payrollAdjustment.academyId, academyId), eq(payrollAdjustment.month, month))).orderBy(asc(payrollAdjustment.createdAt)),
  ]);
  const people = new Map(members.map((m) => [m.id, m]));
  // An admin who taught a class is paid for it too.
  for (const c of classes) if (isWorked(c) && !people.has(c.teacherId)) people.set(c.teacherId, { id: c.teacherId, displayName: c.teacherName, status: 'active', hiredOn: null, endedOn: null });

  const lines: PayrollLine[] = [];
  for (const p of people.values()) {
    const mine = classes.filter((c) => c.teacherId === p.id && isWorked(c));
    const myExtras = extras.filter((e) => e.teacherId === p.id);
    const myRates = rates.filter((r) => r.teacherId === p.id);
    const rateOn = (d: string) => myRates.filter((r) => r.effectiveFrom <= d).at(-1);
    const items: PayrollLine['items'] = [];
    const warnings: string[] = [];

    for (const [i, r] of myRates.entries()) {
      const cs = mine.filter((c) => rateOn(c.date) === r);
      const xs = myExtras.filter((e) => rateOn(e.workedOn) === r);
      const xMin = xs.reduce((s, e) => s + e.minutes, 0);
      if (r.unit === 'hour') {
        const min = cs.reduce((s, c) => s + c.minutes, 0);
        const each = `${money(r.amountCents, currency)} per hour`;
        if (min) items.push({ label: `${plural(cs.length, 'class', 'classes')}, ${hours(min)} at ${each}`, amountCents: Math.round((min * r.amountCents) / 60) });
        if (xMin) items.push({ label: `Other work, ${hours(xMin)} at ${each}`, amountCents: Math.round((xMin * r.amountCents) / 60) });
      } else {
        if (r.unit === 'class' && cs.length) items.push({ label: `${plural(cs.length, 'class', 'classes')} at ${money(r.amountCents, currency)} each`, amountCents: cs.length * r.amountCents });
        if (r.unit === 'month') {
          const next = myRates[i + 1]?.effectiveFrom;
          const start = Math.max(...[from, r.effectiveFrom, p.hiredOn ?? from].map(dayNumber));
          const end = Math.min(dayNumber(to), next ? dayNumber(next) - 1 : Infinity, p.endedOn ? dayNumber(p.endedOn) : Infinity);
          const n = end - start + 1;
          if (n > 0) items.push({ label: n === days ? 'Monthly pay' : `Monthly pay, ${n} of ${days} days`, amountCents: Math.round((r.amountCents * n) / days) });
        }
        if (xMin) warnings.push(`${hours(xMin)} of other work is not paid automatically with this type of pay. Add an amount if you agreed one.`);
      }
      const noTime = cs.filter((c) => c.missingTime).length;
      if (r.unit === 'hour' && noTime) warnings.push(`${plural(noTime, 'class has', 'classes have')} no start and end time, so ${noTime === 1 ? 'it counts' : 'they count'} as 0 hours.`);
    }
    const unpaid = mine.filter((c) => !rateOn(c.date)).length + myExtras.filter((e) => !rateOn(e.workedOn)).length;
    if (unpaid) warnings.push('No pay agreed for some of this work. Set it on the teacher card.');
    const toConfirm = classes.filter((c) => c.state === 'to_confirm' && c.teacherId === p.id).length;
    if (toConfirm) warnings.push(`${plural(toConfirm, 'past class is', 'past classes are')} waiting to be confirmed and not included.`);
    for (const a of adjustments.filter((x) => x.teacherId === p.id)) items.push({ label: a.label, amountCents: a.amountCents });

    if ((p.status === 'ended' || (p.hiredOn && p.hiredOn > to)) && !items.length && !warnings.length) continue;
    lines.push({
      teacherId: p.id, teacherName: p.displayName, classes: mine.length,
      classMinutes: mine.reduce((s, c) => s + c.minutes, 0), extraMinutes: myExtras.reduce((s, e) => s + e.minutes, 0),
      items, totalCents: items.reduce((s, i) => s + i.amountCents, 0), warnings,
    });
  }
  lines.sort((a, b) => a.teacherName.localeCompare(b.teacherName));
  return { currency, lines, totalCents: lines.reduce((s, l) => s + l.totalCents, 0) };
}

// ---------- Student growth ----------

export interface Growth { studentId: string; groupId: string; first: number; last: number; change: number; firstOn: string; lastOn: string; skills: { skill: string; first: number; last: number }[] }
const pct = (x: { score: number; max: number }) => (100 * x.score) / x.max;
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * First against latest assessment of each student in each group, in percentage points, using only the
 * skills measured both times. Quizzes are left out: they cover one topic, not the level.
 */
export async function studentGrowth(db: Db, academyId: string): Promise<Growth[]> {
  const rows = await db.select({ studentId: assessment.studentId, groupId: assessment.groupId, takenOn: assessment.takenOn, scores: assessment.scores })
    .from(assessment).where(and(eq(assessment.academyId, academyId), sql`${assessment.kind} <> 'quiz' and ${assessment.groupId} is not null`))
    .orderBy(asc(assessment.takenOn), asc(assessment.createdAt));
  const by = new Map<string, typeof rows>();
  for (const r of rows) by.set(`${r.studentId}|${r.groupId}`, [...(by.get(`${r.studentId}|${r.groupId}`) ?? []), r]);
  const out: Growth[] = [];
  for (const list of by.values()) {
    const a = list[0]!, b = list.at(-1)!;
    if (a.takenOn === b.takenOn) continue;
    const skills = (Object.keys(a.scores) as (keyof SkillScores)[]).filter((k) => a.scores[k] && b.scores[k])
      .map((k) => ({ skill: k as string, first: pct(a.scores[k]!), last: pct(b.scores[k]!) }));
    if (!skills.length) continue;
    const first = avg(skills.map((s) => s.first)), last = avg(skills.map((s) => s.last));
    out.push({ studentId: a.studentId, groupId: a.groupId!, first: Math.round(first), last: Math.round(last), change: Math.round(last - first), firstOn: a.takenOn, lastOn: b.takenOn, skills });
  }
  return out;
}
export const averageChange = (g: Growth[]) => (g.length ? Math.round(avg(g.map((x) => avg(x.skills.map((s) => s.last - s.first))))) : null);
export const growthBySkill = (g: Growth[]) => ['speaking', 'listening', 'reading', 'writing', 'grammar'].flatMap((skill) => {
  const xs = g.flatMap((x) => x.skills.filter((s) => s.skill === skill));
  return xs.length ? [{ skill, first: Math.round(avg(xs.map((x) => x.first))), last: Math.round(avg(xs.map((x) => x.last))), students: xs.length }] : [];
});

// ---------- Groups and teachers ----------

export interface GroupStats extends Record<string, unknown> {
  id: string; name: string; level: string | null; schedule: string | null; teacherId: string | null; teacherName: string | null;
  students: number; attendanceRate: number | null; topicsTaught: number; topicsTotal: number;
}
/** Same rules as the attendance and curriculum screens. */
export async function groupStats(db: Db, academyId: string): Promise<GroupStats[]> {
  const res = await db.execute<GroupStats>(sql`
    with required as (
      select g.id as group_id, pt.topic_id from treoo.student_group g join treoo.curriculum_plan_topic pt on pt.plan_id = g.plan_id where g.academy_id = ${academyId}
      union
      select g.id, t.id from treoo.student_group g
        join treoo.curriculum_unit u on u.academy_id = g.academy_id and u.level = g.level and u.archived_at is null
        join treoo.curriculum_topic t on t.unit_id = u.id and t.archived_at is null and t.required
      where g.academy_id = ${academyId} and g.plan_id is null),
    taught as (
      select distinct s.group_id, l.curriculum_topic_id as topic_id from treoo.class_session s join treoo.lesson l on l.id = s.lesson_id
      where s.academy_id = ${academyId} and s.status = 'delivered' and l.curriculum_topic_id is not null)
    select g.id, g.name, g.level, g.schedule, g.teacher_id as "teacherId", u.display_name as "teacherName",
      (select count(*)::int from treoo.enrollment e where e.group_id = g.id) as students,
      (select round(100.0 * count(*) filter (where a.status in ('present','late')) / nullif(count(*) filter (where a.status in ('present','late','absent')), 0))::int
        from treoo.attendance a join treoo.class_session s on s.id = a.session_id where s.group_id = g.id and s.status <> 'cancelled') as "attendanceRate",
      (select count(*)::int from required r where r.group_id = g.id) as "topicsTotal",
      (select count(*)::int from required r join taught t on t.group_id = r.group_id and t.topic_id = r.topic_id where r.group_id = g.id) as "topicsTaught"
    from treoo.student_group g left join treoo.app_user u on u.id = g.teacher_id
    where g.academy_id = ${academyId} order by g.name`);
  return res.rows;
}

export interface TeacherStats {
  id: string; displayName: string; status: string; englishLevel: string | null; groups: number; students: number;
  classes: number; minutes: number; absences: number; attendanceRate: number | null;
  growth: number | null; growthStudents: number; observation: number | null; observations: number; lastObservedOn: string | null;
  feedback: number | null; feedbackStudents: number;
}

/** One row per teacher. Classes and hours are those of `month`; the rest is everything recorded so far. */
export async function teacherStats(db: Db, academyId: string, month: string, today: string): Promise<TeacherStats[]> {
  const { from, to } = monthRange(month);
  const [people, classes, growth, obs, fb] = await Promise.all([
    db.execute<{ id: string; displayName: string; status: string; englishLevel: string | null; groups: number; students: number; attendanceRate: number | null }>(sql`
      select u.id, u.display_name as "displayName", coalesce(p.status::text, 'active') as status, p.english_level as "englishLevel",
        (select count(*)::int from treoo.student_group g where g.academy_id = m.academy_id and g.teacher_id = u.id) as groups,
        (select count(distinct e.student_id)::int from treoo.enrollment e join treoo.student_group g on g.id = e.group_id where g.academy_id = m.academy_id and g.teacher_id = u.id) as students,
        (select round(100.0 * count(*) filter (where a.status in ('present','late')) / nullif(count(*) filter (where a.status in ('present','late','absent')), 0))::int
          from treoo.attendance a join treoo.class_session s on s.id = a.session_id join treoo.student_group g on g.id = s.group_id
          where g.academy_id = m.academy_id and g.teacher_id = u.id and s.status <> 'cancelled') as "attendanceRate"
      from treoo.membership m join treoo.app_user u on u.id = m.user_id
      left join treoo.teacher_profile p on p.academy_id = m.academy_id and p.user_id = m.user_id
      where m.academy_id = ${academyId} and m.role = 'teacher' order by u.display_name, u.id`),
    workedClasses(db, academyId, from, to, today),
    studentGrowth(db, academyId),
    db.select({ teacherId: teacherObservation.teacherId, scores: teacherObservation.scores, on: teacherObservation.observedOn }).from(teacherObservation)
      .where(eq(teacherObservation.academyId, academyId)),
    db.execute<{ teacherId: string; students: number; average: number }>(sql`
      select teacher_id as "teacherId", count(distinct student_id)::int as students, round(avg(rating), 1)::float as average
      from treoo.teacher_feedback where academy_id = ${academyId} group by teacher_id`),
  ]);
  const owner = new Map((await groupStats(db, academyId)).map((g) => [g.id, g.teacherId]));
  return people.rows.map((p) => {
    const mine = classes.filter((c) => c.teacherId === p.id && isWorked(c));
    const g = growth.filter((x) => owner.get(x.groupId) === p.id);
    const o = obs.filter((x) => x.teacherId === p.id);
    const f = fb.rows.find((x) => x.teacherId === p.id);
    return {
      ...p, classes: mine.length, minutes: mine.reduce((s, c) => s + c.minutes, 0),
      absences: classes.filter((c) => c.plannedTeacherId === p.id && (c.state === 'absent' || (isWorked(c) && c.teacherId !== p.id))).length,
      growth: averageChange(g), growthStudents: new Set(g.map((x) => x.studentId)).size,
      observation: mean(o.map((x) => observationAverage(x.scores)!)), observations: o.length, lastObservedOn: o.map((x) => x.on).sort().at(-1) ?? null,
      feedback: f && f.students >= MIN_FEEDBACK ? f.average : null, feedbackStudents: f?.students ?? 0,
    };
  });
}
