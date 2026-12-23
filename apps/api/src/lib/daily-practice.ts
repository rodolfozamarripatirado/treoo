import { and, eq, sql } from 'drizzle-orm';
import type { Ctx } from '../auth/context.js';
import type { Db } from '../db/client.js';
import { practiceSession } from '../db/schema.js';
import { studentCourses } from './outcomes.js';

/** About five minutes: short questions that need no writing. */
export const DAILY_TOTAL = 8;
/** Half of the set at most, so every day also brings something from class. */
const MAX_MISTAKES = 4;

export interface Mistake extends Record<string, unknown> {
  key: string; type: 'single_choice' | 'gap_fill' | 'true_false'; skill: string; cefr: string; prompt: string;
  options: string[] | null; correctAnswer: number | boolean | string[][]; explanation: string | null;
}

/**
 * Questions whose latest answer was not fully right, newest first, from practice and from homework.
 * Every retry keeps the key of the original question, so once it is answered well it stops coming back.
 */
export async function openMistakes(db: Db, c: Ctx, limit = MAX_MISTAKES) {
  return (await db.execute<Mistake>(sql`
    with answered as (
      select coalesce(i.source_key, 'item:' || i.id) as key, i.type::text as type, i.skill, i.cefr, i.prompt, i.options,
        i.correct_answer as answer, i.explanation, a.score, a.created_at as at
      from treoo.practice_answer a join treoo.practice_item i on i.id = a.item_id
      where a.academy_id = ${c.academyId} and a.student_id = ${c.userId} and i.type in ('single_choice', 'gap_fill')
      union all
      select 'exercise:' || e.id, e.type::text, coalesce(nullif(btrim(e.topic), ''), 'Homework'), 'B1', e.prompt, e.options,
        e.correct_answer, null, coalesce(t.teacher_score, t.auto_score) / e.points, t.created_at
      from treoo.attempt t join treoo.assignment s on s.id = t.assignment_id join treoo.exercise e on e.id = s.exercise_id
      where t.academy_id = ${c.academyId} and t.student_id = ${c.userId} and e.type in ('single_choice', 'gap_fill', 'true_false')
        and e.points > 0 and coalesce(t.teacher_score, t.auto_score) is not null and jsonb_typeof(e.correct_answer) is distinct from 'null'
    ), latest as (select distinct on (key) * from answered order by key, at desc)
    select key, type, left(skill, 80) as skill, cefr, prompt, options, answer as "correctAnswer", explanation
    from latest where score < 1 and answer is not null order by at desc limit ${limit}`)).rows;
}

/** What today's new questions are about: the latest published class, or else the next goal of the course. */
export async function dailyFocus(db: Db, c: Ctx, today: string): Promise<{ topic: string; objective: string | null; level: string | null }> {
  const [last] = (await db.execute<{ topic: string | null; objective: string | null; level: string | null }>(sql`
    select coalesce(nullif(btrim(s.topic), ''), s.published_snapshot->>'topic', s.published_snapshot->>'title') as topic,
      s.published_snapshot->>'objective' as objective, coalesce(g.level, s.published_snapshot->>'level') as level
    from treoo.class_session s join treoo.student_group g on g.id = s.group_id
    join treoo.enrollment e on e.group_id = s.group_id and e.student_id = ${c.userId}
    where s.academy_id = ${c.academyId} and s.published_at is not null and s.scheduled_on <= ${today}
    order by s.scheduled_on desc, s.start_time desc nulls last limit 1`)).rows;
  if (last?.topic) return { ...last, topic: last.topic };
  const courses = await studentCourses(db, c.academyId, c.userId);
  const goals = courses.flatMap((x) => x.goals.map((g) => ({ ...g, level: x.level })));
  const goal = goals.find((g) => g.state === 'practising') ?? goals.find((g) => g.state === 'not_started');
  return goal ? { topic: goal.title, objective: goal.objective, level: goal.level } : { topic: 'Everyday English', objective: null, level: courses[0]?.level ?? null };
}

export const findDaily = async (db: Db, c: Ctx, today: string) => (await db.select().from(practiceSession).where(and(
  eq(practiceSession.academyId, c.academyId), eq(practiceSession.studentId, c.userId), eq(practiceSession.dailyOn, today),
)))[0];

/** What the start page says about today's practice. */
export async function dailyState(db: Db, c: Ctx, today: string) {
  const s = await findDaily(db, c, today);
  if (!s) return { status: 'new' as const, answered: 0, total: DAILY_TOTAL, mistakes: (await openMistakes(db, c)).length, topic: (await dailyFocus(db, c, today)).topic };
  const n = await db.execute<{ answered: number; mistakes: number }>(sql`
    select count(a.id)::int as answered, count(*) filter (where i.source_key is not null)::int as mistakes
    from treoo.practice_item i left join treoo.practice_answer a on a.item_id = i.id where i.session_id = ${s.id}`);
  return { status: s.status === 'completed' ? 'done' as const : 'active' as const, total: s.total, topic: s.topic, ...n.rows[0]! };
}

/** What the student improved today, from the answers alone. */
export function dailyResult(items: { sourceKey: string | null; skill: string; score: number | null }[]) {
  const names = (list: typeof items) => [...new Set(list.map((i) => i.skill))];
  const right = items.filter((i) => (i.score ?? 0) >= 1);
  const fixed = right.filter((i) => i.sourceKey);
  return { right: right.length, total: items.length, fixed: fixed.length, fixedSkills: names(fixed), again: names(items.filter((i) => (i.score ?? 0) < 1)) };
}
