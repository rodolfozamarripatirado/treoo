import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import type { Env } from '../env.js';
import type { AiAdapter } from './adapter.js';
import { AiLimitError } from './errors.js';

/** Who a request is for. It follows the work into the background, so writing a long practice set counts too. */
export interface AiUser { userId: string; academyId: string | null; ip: string }
export const aiUser = new AsyncLocalStorage<AiUser>();

/** One person has the three sides of a trial school, and it can have guests. */
const PER_SCHOOL = 3;
/** Opening a new trial school gives a new person and school, but not a new connection. */
const PER_CONNECTION = 5;

/**
 * Real AI costs money, so every question is counted per day (UTC): for the person, their school, their connection
 * and the whole installation. Past any limit the AI answers as unavailable, and each screen offers its way by hand.
 */
export function withBudget(ai: AiAdapter, db: Db, env: Env): AiAdapter {
  if (ai.mode === 'mock' || ai.mode === 'manual') return ai;

  const spend = () => db.transaction(async (tx) => {
    const u = aiUser.getStore();
    const limits = new Map([['all', env.AI_DAILY_TOTAL]]);
    if (u) {
      limits.set(`person:${u.userId}`, env.AI_DAILY_PERSON);
      if (u.academyId) limits.set(`school:${u.academyId}`, env.AI_DAILY_PERSON * PER_SCHOOL);
      limits.set(`connection:${u.ip}`, env.AI_DAILY_PERSON * PER_CONNECTION);
    }
    const day = sql`(now() at time zone 'utc')::date`;
    // One at a time, or questions asked together would all see the same count and pass the limit.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('treoo.ai_usage'))`);
    const rows = (await tx.execute<{ scope: string; calls: number }>(sql`
      select scope, calls from treoo.ai_usage where day = ${day} and scope in (${sql.join([...limits.keys()].map((k) => sql`${k}`), sql`, `)})`)).rows;
    // A refused question is not counted, so nobody can use up the shared limit after reaching their own.
    if (rows.some((r) => r.calls >= limits.get(r.scope)!)) throw new AiLimitError('Today’s AI help is used up. It comes back tomorrow.');
    if (!rows.length) await tx.execute(sql`delete from treoo.ai_usage where day < ${day} - 30`);
    await tx.execute(sql`
      insert into treoo.ai_usage (day, scope, calls) values ${sql.join([...limits.keys()].sort().map((k) => sql`(${day}, ${k}, 1)`), sql`, `)}
      on conflict (day, scope) do update set calls = treoo.ai_usage.calls + 1`);
  });
  const paid = <A extends unknown[], R>(fn: (...a: A) => Promise<R>) => async (...a: A): Promise<R> => { await spend(); return fn(...a); };
  return {
    mode: ai.mode,
    status: () => ai.status(),
    extract: paid((r) => ai.extract(r)),
    draftLesson: paid((r) => ai.draftLesson(r)),
    suggestVocab: paid((r) => ai.suggestVocab(r)),
    planClass: paid((r) => ai.planClass(r)),
    runTask: async (t) => { await spend(); return ai.runTask(t); },
    generatePractice: paid((r) => ai.generatePractice(r)),
    evaluatePracticeAnswer: paid((r) => ai.evaluatePracticeAnswer(r)),
    summarisePractice: paid((r) => ai.summarisePractice(r)),
  };
}
