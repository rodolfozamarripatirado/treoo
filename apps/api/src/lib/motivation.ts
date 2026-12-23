import { sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { studentCourses } from './outcomes.js';

/** Days of practice a student aims for each week, Monday to Sunday. Any days: missing one never breaks it. */
export const WEEK_GOAL = 3;
/** Answers that make a day count when the short daily practice was not finished. */
const DAY_ANSWERS = 5;

const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const mondayOf = (iso: string) => addDays(iso, -((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7));

/** What a list of practice days (oldest first, no repeats) says about the habit. Dates are the academy's. */
export function rhythm(days: string[], today: string) {
  const done = new Set(days);
  const run = (day: string) => { let n = 0; while (done.has(addDays(day, -n))) n++; return n; };
  const monday = mondayOf(today);
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((date) => ({ date, done: done.has(date) }));
  return {
    // Today is still open, so a streak that reached yesterday is alive.
    streak: run(today) || run(addDays(today, -1)),
    week, weekDays: week.filter((d) => d.done).length, weekGoal: WEEK_GOAL,
    lastOn: days.at(-1) ?? null,
  };
}

/** The local dates on which the student really practised: the daily set finished, or several answers in any set. */
export async function practiceDays(db: Db, academyId: string, studentId: string, timeZone: string): Promise<string[]> {
  const r = await db.execute<{ day: string }>(sql`
    select to_char(a.created_at at time zone ${timeZone}::text, 'YYYY-MM-DD') as day
    from treoo.practice_answer a join treoo.practice_session s on s.id = a.session_id
    where a.academy_id = ${academyId} and a.student_id = ${studentId}
    group by 1 having count(*) >= ${DAY_ANSWERS} or bool_or(s.daily_on is not null and s.status = 'completed') order by 1`);
  return r.rows.map((x) => x.day);
}

export interface Achievement { id: 'first' | 'row' | 'week' | 'fixed' | 'goal' | 'goals'; title: string; have: number; need: number; earnedOn: string | null }

/** Few, and all about the student's own work. Nothing here compares students. */
export async function achievements(db: Db, academyId: string, studentId: string, timeZone: string, days: string[]): Promise<Achievement[]> {
  const fixed = (await db.execute<{ day: string }>(sql`
    select to_char(min(a.created_at) at time zone ${timeZone}::text, 'YYYY-MM-DD') as day
    from treoo.practice_answer a join treoo.practice_item i on i.id = a.item_id
    where a.academy_id = ${academyId} and a.student_id = ${studentId} and i.source_key is not null and a.score >= 1
    group by i.source_key order by min(a.created_at)`)).rows.map((x) => x.day);
  const goals = new Map((await studentCourses(db, academyId, studentId)).flatMap((x) => x.goals).map((g) => [g.id, g.reachedOn]));
  const reached = [...goals.values()].filter((d) => d !== null).sort();
  // For each practice day, how long the streak and how full the week were by then.
  let run = 0;
  const inRow = days.map((d, i) => (run = i > 0 && days[i - 1] === addDays(d, -1) ? run + 1 : 1));
  const inWeek = days.map((d) => days.filter((x) => x <= d && x >= mondayOf(d)).length);
  const best = (counts: number[], need: number) => ({ have: Math.min(need, Math.max(0, ...counts)), need, earnedOn: days[counts.findIndex((n) => n >= need)] ?? null });
  const count = (dates: string[], need: number) => ({ have: Math.min(need, dates.length), need, earnedOn: dates[need - 1] ?? null });
  return [
    { id: 'first', title: 'First practice', ...count(days, 1) },
    { id: 'row', title: '3 days in a row', ...best(inRow, 3) },
    { id: 'week', title: 'Weekly goal', ...best(inWeek, WEEK_GOAL) },
    { id: 'fixed', title: '5 mistakes fixed', ...count(fixed, 5) },
    // Only offered when the course has goals a teacher can confirm.
    ...(goals.size >= 1 ? [{ id: 'goal' as const, title: 'First course goal', ...count(reached, 1) }] : []),
    ...(goals.size >= 5 ? [{ id: 'goals' as const, title: '5 course goals', ...count(reached, 5) }] : []),
  ];
}
