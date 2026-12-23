import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { alsoRight, hasClue, keepCorrect, showAllWords } from '../ai/answer-check.js';
import { placeAnswer, setsAbout } from '../ai/practice-bank.js';
import { AiLimitError } from '../ai/errors.js';
import { AiUnavailableError, PracticeSummarySchema, type PracticeItemDraft, type PracticeSummary } from '../ai/adapter.js';
import { ctx, type Ctx } from '../auth/context.js';
import type { Db } from '../db/client.js';
import { practiceAnswer, practiceItem, practiceSession } from '../db/schema.js';
import { DAILY_TOTAL, dailyFocus, dailyResult, findDaily, openMistakes, type Mistake } from '../lib/daily-practice.js';
import { HttpError, badRequest, notFound } from '../lib/errors.js';
import { mixOptions } from '../lib/mix-options.js';
import { hiderFor, type Hider } from '../lib/privacy.js';
import { academyTimeZone, localToday } from '../lib/schedule.js';
import { parse } from '../lib/validate.js';
import { gapAnswers, gapRight, maskPrompt } from './exercises.js';

/** 100 exercises in five stages: B1 choices → B1 gaps → B2 gaps → C1 sentences → C2 full sentences. */
export const PRACTICE_TOTAL = 100;
/** Enough to start on while the rest is written. */
const FIRST_BATCH = 5;
/** The daily practice opens with this many questions that need no waiting. */
const DAILY_FIRST = 3;
export const PRACTICE_STAGES = [
  { key: 'b1_choice', cefr: 'B1', type: 'single_choice', count: 20, difficulty: 'easy' },
  { key: 'b1_gaps', cefr: 'B1', type: 'gap_fill', count: 20, difficulty: 'medium' },
  { key: 'b2_gaps', cefr: 'B2', type: 'gap_fill', count: 20, difficulty: 'medium' },
  { key: 'c1_short', cefr: 'C1', type: 'short_answer', count: 20, difficulty: 'medium' },
  { key: 'c2_short', cefr: 'C2', type: 'short_answer', count: 20, difficulty: 'hard' },
] as const;

type Stage = (typeof PRACTICE_STAGES)[number];

interface GeneratedRow {
  position: number;
  stage: string;
  cefr: string;
  type: 'single_choice' | 'gap_fill' | 'short_answer';
  skill: string;
  prompt: string;
  options: string[] | null;
  correctAnswer: number | string[][] | null;
  modelAnswer: string | null;
  explanation: string | null;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, Math.round(n * 100) / 100));

/** Limits count per student, not per IP: a whole class usually shares the academy's connection. */
const perStudent = (req: FastifyRequest) => req.auth?.userId ?? req.ip;

/** Shape a generated item for its stage. Returns null when the item cannot be graded. */
function toGenerated(raw: PracticeItemDraft, stage: Stage, position: number, topic: string): GeneratedRow | null {
  if (raw.type !== stage.type) return null;
  const prompt = raw.prompt.trim().slice(0, 1200);
  if (!prompt) return null;
  const skill = (raw.skill || topic).trim().slice(0, 80) || 'General';
  const explanation = raw.explanation?.trim().slice(0, 800) || null;
  const base = { position, stage: stage.key, cefr: stage.cefr, skill, prompt, explanation };
  if (stage.type === 'single_choice') {
    const options = (raw.options ?? []).map((o) => o.trim()).filter(Boolean).slice(0, 6);
    if (options.length < 2) return null;
    const idx = typeof raw.correctAnswer === 'number' && Number.isInteger(raw.correctAnswer) && raw.correctAnswer >= 0 && raw.correctAnswer < options.length ? raw.correctAnswer : null;
    if (idx == null) return null;
    const mixed = mixOptions(options, idx);
    return { ...base, type: 'single_choice', options: mixed.options, correctAnswer: mixed.answer, modelAnswer: null };
  }
  if (stage.type === 'gap_fill') {
    const shown = showAllWords(prompt);
    const gaps = gapAnswers(shown);
    // Without the base word on screen several answers fit, and right ones would be marked wrong.
    if (!gaps.length || gaps.some((g) => !g.length) || !hasClue(prompt)) return null;
    return { ...base, prompt: shown, type: 'gap_fill', options: null, correctAnswer: gaps, modelAnswer: null };
  }
  return { ...base, type: 'short_answer', options: null, correctAnswer: null, modelAnswer: raw.modelAnswer?.trim().slice(0, 1200) || null };
}

function sessionView(s: typeof practiceSession.$inferSelect, answered: number) {
  return {
    id: s.id, topic: s.topic, status: s.status, origin: s.origin, summary: s.summary,
    createdAt: s.createdAt, completedAt: s.completedAt, answered, total: s.total,
  };
}

/** A question answered wrong before, ready to ask again. Null when it can no longer be graded. */
function fromMistake(m: Mistake): (GeneratedRow & { sourceKey: string }) | null {
  const base = { position: 0, cefr: m.cefr, skill: m.skill, explanation: m.explanation, modelAnswer: null, sourceKey: m.key };
  if (m.type === 'gap_fill') {
    const prompt = showAllWords(m.prompt);
    const gaps = gapAnswers(prompt);
    return gaps.length && gaps.every((g) => g.length) ? { ...base, stage: 'b1_gaps', type: 'gap_fill', prompt, options: null, correctAnswer: gaps } : null;
  }
  if (m.type === 'true_false') return typeof m.correctAnswer === 'boolean' ? { ...base, stage: 'b1_choice', type: 'single_choice', prompt: `True or false? ${m.prompt}`, options: ['True', 'False'], correctAnswer: m.correctAnswer ? 0 : 1 } : null;
  return typeof m.correctAnswer === 'number' && m.options?.[m.correctAnswer] ? { ...base, stage: 'b1_choice', type: 'single_choice', prompt: m.prompt, options: m.options, correctAnswer: m.correctAnswer } : null;
}

async function loadSession(db: Db, c: Ctx, id: string) {
  const [s] = await db.select().from(practiceSession).where(and(
    eq(practiceSession.id, id), eq(practiceSession.academyId, c.academyId), eq(practiceSession.studentId, c.userId),
  ));
  if (!s) throw notFound('Practice session');
  const items = await db.select({ i: practiceItem, a: practiceAnswer }).from(practiceItem)
    .leftJoin(practiceAnswer, and(eq(practiceAnswer.itemId, practiceItem.id), eq(practiceAnswer.studentId, c.userId)))
    .where(eq(practiceItem.sessionId, id)).orderBy(asc(practiceItem.position));
  return { s, items };
}

async function skillResults(db: Db, academyId: string, studentId: string, sessionId?: string) {
  const rows = await db.execute<{ skill: string; cefr: string; attempts: number; accuracy: number }>(sql`
    select i.skill, i.cefr, count(*)::int as attempts, round(avg(a.score)::numeric, 2)::float as accuracy
    from treoo.practice_answer a join treoo.practice_item i on i.id = a.item_id
    where a.academy_id = ${academyId} and a.student_id = ${studentId} ${sessionId ? sql`and a.session_id = ${sessionId}` : sql``}
    group by i.skill, i.cefr order by accuracy desc, attempts desc`);
  return rows.rows;
}

function fallbackSummary(topic: string, results: { skill: string; attempts: number; accuracy: number }[], accuracy: number): PracticeSummary {
  const sorted = [...results].sort((a, b) => b.accuracy - a.accuracy);
  return {
    strengths: sorted.filter((r) => r.accuracy >= 0.75).slice(0, 4).map((r) => `${r.skill}: ${Math.round(r.accuracy * 100)}% correct`),
    weaknesses: sorted.filter((r) => r.accuracy < 0.75).reverse().slice(0, 4).map((r) => `${r.skill}: ${Math.round(r.accuracy * 100)}% correct`),
    advice: `Keep practising ${topic}. Your overall accuracy is ${Math.round(accuracy * 100)}%. Work first on the skills with the lowest accuracy, then start a new set.`,
  };
}

/**
 * Student-facing practice: the student describes a topic in natural language and the AI writes
 * 100 exercises that rise from B1 multiple choice to C2 full sentences. Every answer is graded
 * (closed items automatically, written answers by the AI) and grouped by skill into a record
 * of strengths and weaknesses. Only the student's own practice is visible here.
 */
export const practiceRoutes: FastifyPluginAsync = async (app) => {
  const { db, ai } = app.svc;

  const requireAi = (e: unknown): never => {
    if (e instanceof AiUnavailableError) throw new HttpError(503, 'ai_unavailable', `${e.message}${e instanceof AiLimitError ? '' : ' Try again in a few minutes.'} The sets you already started and your homework still work.`);
    throw e;
  };

  /** Sets still being written by this server. */
  const writing = new Set<string>();
  const keyOf = (i: { type: string; prompt: string; options: string[] | null }) =>
    // Many good questions share the same wording ("Which sentence is correct?"), so their options count too.
    [i.type === 'gap_fill' ? maskPrompt(i.prompt) : i.prompt, ...[...(i.options ?? [])].sort()].join('|').toLowerCase();

  /** Writes `want` exercises of one stage, handing over each batch once its answers have been checked. Returns how many it wrote. */
  const writeStage = async (o: { stage: Stage; topic: string; people: Hider; seen: Set<string>; want: number; have: number; onBatch: (rows: GeneratedRow[], origin: string) => Promise<void> }) => {
    const { stage, people, seen } = o;
    let got = 0;
    for (let attempts = 0; got < o.want && attempts < 4; attempts++) {
      const res = await ai.generatePractice({
        topic: people.hide(o.topic), stage: stage.key, cefr: stage.cefr, type: stage.type,
        // A few spare ones, because some will be repeated, have a wrong answer or lack the base word.
        count: o.want - got + (stage.type === 'gap_fill' && (attempts > 0 || o.want - got > 5) ? 4 : 2), difficulty: stage.difficulty, offset: o.have + got,
      });
      const batch = res.items.flatMap((raw) => toGenerated(raw, stage, 0, o.topic) ?? []).filter((i) => !seen.has(keyOf(i)));
      const good = await keepCorrect(ai, batch, (i) => (
        i.type === 'single_choice' ? { type: i.type, prompt: i.prompt, options: i.options!, answer: i.correctAnswer as number }
          : i.type === 'gap_fill' ? { type: i.type, prompt: i.prompt }
          : i.modelAnswer ? { type: i.type, prompt: i.prompt, modelAnswer: i.modelAnswer } : null
      ), (i, prompt) => ({ ...i, prompt, correctAnswer: gapAnswers(prompt) }));
      const rows: GeneratedRow[] = [];
      for (const i of people.show(good)) {
        if (got + rows.length >= o.want || seen.has(keyOf(i))) continue;
        seen.add(keyOf(i));
        rows.push(i);
      }
      got += rows.length;
      if (rows.length) await o.onBatch(rows, res.origin);
    }
    return got;
  };

  /** Writes what a set still needs, all stages at the same time. Each batch is saved as soon as it is ready. */
  const writeRest = async (c: Ctx, id: string, topic: string) => {
    if (writing.has(id)) return;
    writing.add(id);
    try {
      const people = await hiderFor(db, c);
      const have = await db.select().from(practiceItem).where(eq(practiceItem.sessionId, id));
      const seen = new Set(have.map(keyOf));
      const done = await Promise.allSettled(PRACTICE_STAGES.map(async (stage, n) => {
        const first = PRACTICE_STAGES.slice(0, n).reduce((sum, s) => sum + s.count, 0);
        const used = new Set(have.map((i) => i.position));
        const free = Array.from({ length: stage.count }, (_, k) => first + k).filter((p) => !used.has(p));
        await writeStage({
          stage, topic, people, seen, want: free.length, have: stage.count - free.length,
          onBatch: async (rows) => { await db.insert(practiceItem).values(rows.map((r) => ({ ...r, position: free.shift()!, academyId: c.academyId, sessionId: id }))).onConflictDoNothing(); },
        });
      }));
      for (const d of done) if (d.status === 'rejected' && !(d.reason instanceof AiUnavailableError)) app.log.error(d.reason);
    } catch (e) { app.log.error(e); } finally { writing.delete(id); }
  };

  /** Starts a 100-exercise set: the first few are ready in seconds and the rest are written while the student works. */
  app.post('/practice', { config: { rateLimit: { max: 6, timeWindow: '5 minutes', keyGenerator: perStudent } } }, async (req, reply) => {
    const c = ctx(req, 'student');
    const { topic } = parse(z.object({ topic: z.string().trim().min(3, 'Describe what you want to practise.').max(600, 'Keep the topic under 600 characters.') }), req.body);
    const rows: GeneratedRow[] = [];
    let origin = '';
    try {
      const people = await hiderFor(db, c);
      await writeStage({ stage: PRACTICE_STAGES[0], topic, people, seen: new Set(), want: FIRST_BATCH, have: 0, onBatch: async (r, o) => { rows.push(...r); origin = o; } });
    } catch (e) {
      if (!rows.length) requireAi(e);
    }
    if (!rows.length) throw new HttpError(503, 'ai_incomplete', 'The AI did not return enough valid exercises. Please try again.');
    const created = await db.transaction(async (tx) => {
      const [s] = await tx.insert(practiceSession).values({ academyId: c.academyId, studentId: c.userId, topic, origin }).returning();
      await tx.insert(practiceItem).values(rows.map((r, position) => ({ ...r, position, academyId: c.academyId, sessionId: s!.id })));
      return s!;
    });
    const rest = writeRest(c, created.id, topic);
    // The simulated AI answers at once, so its sets are complete from the start.
    if (origin === 'mock') await rest;
    return reply.status(201).send(sessionView(created, 0));
  });

  /** Carries on writing a set that was left unfinished, for example because the AI stopped answering. */
  app.post('/practice/:id/more', { config: { rateLimit: { max: 12, timeWindow: '5 minutes', keyGenerator: perStudent } } }, async (req, reply) => {
    const c = ctx(req, 'student');
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const { s, items } = await loadSession(db, c, id);
    if (s.status === 'active' && items.length < s.total) void (s.dailyOn ? fillDaily(c, id) : writeRest(c, id, s.topic));
    return reply.status(202).send({ ready: items.length });
  });

  /** Answered count per session for this student. */
  const answeredBySession = async (c: Ctx) => {
    const rows = await db.select({ sessionId: practiceAnswer.sessionId, n: sql<number>`count(*)::int` })
      .from(practiceAnswer)
      .where(and(eq(practiceAnswer.academyId, c.academyId), eq(practiceAnswer.studentId, c.userId)))
      .groupBy(practiceAnswer.sessionId);
    return new Map(rows.map((r) => [r.sessionId, r.n]));
  };

  /** My practice sessions, newest first. */
  app.get('/practice', async (req) => {
    const c = ctx(req, 'student');
    const counts = await answeredBySession(c);
    const rows = await db.select().from(practiceSession)
      .where(and(eq(practiceSession.academyId, c.academyId), eq(practiceSession.studentId, c.userId), isNull(practiceSession.dailyOn)))
      .orderBy(desc(practiceSession.createdAt)).limit(30);
    return rows.map((s) => sessionView(s, counts.get(s.id) ?? 0));
  });

  /** My record: totals, skill ranking (strengths and weaknesses) and the latest AI recap. */
  app.get('/practice/profile', async (req) => {
    const c = ctx(req, 'student');
    const totals = (await db.execute<{ answered: number; accuracy: number | null }>(sql`
      select count(*)::int as answered, round(avg(score)::numeric, 2)::float as accuracy
      from treoo.practice_answer where academy_id = ${c.academyId} and student_id = ${c.userId}`)).rows[0];
    const count = (await db.execute<{ sessions: number; completed: number }>(sql`
      select count(*)::int as sessions, count(*) filter (where status = 'completed')::int as completed
      from treoo.practice_session where academy_id = ${c.academyId} and student_id = ${c.userId} and daily_on is null`)).rows[0];
    const rankingRows = (await db.execute<{ skill: string; attempts: number; accuracy: number }>(sql`
      select i.skill, count(*)::int as attempts, round(avg(a.score)::numeric, 2)::float as accuracy
      from treoo.practice_answer a join treoo.practice_item i on i.id = a.item_id
      where a.academy_id = ${c.academyId} and a.student_id = ${c.userId}
      group by i.skill order by accuracy desc, attempts desc`)).rows;
    const ranking = rankingRows.map((r) => ({ skill: r.skill, attempts: r.attempts, accuracyPct: Math.round(r.accuracy * 100) }));
    const strengths = ranking.filter((r) => r.accuracyPct >= 75);
    const weaknesses = [...ranking].filter((r) => r.accuracyPct < 75).reverse();
    const [latest] = await db.select().from(practiceSession).where(and(
      eq(practiceSession.academyId, c.academyId), eq(practiceSession.studentId, c.userId), isNotNull(practiceSession.summary),
    )).orderBy(desc(practiceSession.completedAt)).limit(1);
    const counts = await answeredBySession(c);
    const sessions = await db.select().from(practiceSession)
      .where(and(eq(practiceSession.academyId, c.academyId), eq(practiceSession.studentId, c.userId), isNull(practiceSession.dailyOn)))
      .orderBy(desc(practiceSession.createdAt)).limit(10);
    return {
      totals: {
        sessions: count?.sessions ?? 0, completed: count?.completed ?? 0, answered: totals?.answered ?? 0,
        accuracyPct: totals?.accuracy == null ? null : Math.round(totals.accuracy * 100),
      },
      ranking, strengths: strengths.slice(0, 8), weaknesses: weaknesses.slice(0, 8),
      latestSummary: latest ? { topic: latest.topic, completedAt: latest.completedAt, origin: latest.origin, summary: latest.summary } : null,
      sessions: sessions.map((s) => sessionView(s, counts.get(s.id) ?? 0)),
    };
  });

  /** One session with its exercises. Answer keys and model answers stay hidden until answered. */
  const detail = async (c: Ctx, id: string) => {
    const { s, items } = await loadSession(db, c, id);
    const answered = items.filter((r) => r.a).length;
    return {
      ...sessionView(s, answered), writing: writing.has(id),
      daily: s.dailyOn && s.status === 'completed' ? dailyResult(items.map(({ i, a }) => ({ sourceKey: i.sourceKey, skill: i.skill, score: a?.score ?? null }))) : null,
      items: items.map(({ i, a }) => ({
        id: i.id, position: i.position, stage: i.stage, cefr: i.cefr, type: i.type, skill: i.skill, again: !!i.sourceKey,
        prompt: i.type === 'gap_fill' ? maskPrompt(i.prompt) : i.prompt,
        gaps: i.type === 'gap_fill' ? ((i.correctAnswer as string[][] | null)?.length ?? 0) : undefined,
        options: i.options ?? undefined, answered: !!a,
        answer: a?.answer ?? undefined, score: a?.score ?? undefined, feedback: a?.feedback ?? undefined,
        strengths: a?.strengths ?? undefined, weaknesses: a?.weaknesses ?? undefined,
        correctAnswer: a ? i.correctAnswer : undefined,
        modelAnswer: a ? i.modelAnswer : undefined,
        explanation: a ? i.explanation : undefined,
      })),
    };
  };

  app.get('/practice/:id', async (req) => detail(ctx(req, 'student'), parse(z.object({ id: z.string().uuid() }), req.params).id));

  /** Questions already written for the student's own sets and never answered, for a day when the AI cannot write. */
  const unanswered = async (c: Ctx, limit: number): Promise<GeneratedRow[]> => {
    const rows = await db.select({ i: practiceItem }).from(practiceItem)
      .innerJoin(practiceSession, eq(practiceSession.id, practiceItem.sessionId))
      .leftJoin(practiceAnswer, eq(practiceAnswer.itemId, practiceItem.id))
      .where(and(eq(practiceSession.academyId, c.academyId), eq(practiceSession.studentId, c.userId), isNull(practiceSession.dailyOn), isNull(practiceAnswer.id), inArray(practiceItem.type, ['single_choice', 'gap_fill'])))
      .orderBy(desc(practiceSession.createdAt), asc(practiceItem.position)).limit(limit);
    return rows.map(({ i }) => ({ position: 0, stage: i.stage, cefr: i.cefr, type: i.type as GeneratedRow['type'], skill: i.skill, prompt: i.prompt, options: i.options, correctAnswer: i.correctAnswer, modelAnswer: null, explanation: i.explanation }));
  };

  /** Treoo's own checked questions about a topic, which need no AI. Never one the student has had before. */
  const ownQuestions = async (c: Ctx, focus: { topic: string; level: string | null }): Promise<GeneratedRow[]> => {
    const base = { position: 0, cefr: /^C/i.test(focus.level ?? '') ? 'C1' : 'B1', modelAnswer: null };
    const rows = setsAbout(focus.topic, focus.level).flatMap((set): GeneratedRow[] => [
      ...set.choice.map((q, n): GeneratedRow => { const { options, correct } = placeAnswer(q, n); return { ...base, stage: 'b1_choice', type: 'single_choice', skill: set.skill, prompt: q[0], options, correctAnswer: correct, explanation: q[4] }; }),
      ...set.gaps.map(([prompt, why]): GeneratedRow => ({ ...base, stage: 'b1_gaps', type: 'gap_fill', skill: set.skill, prompt, options: null, correctAnswer: gapAnswers(prompt), explanation: why })),
    ]);
    if (!rows.length) return [];
    const had = await db.select({ type: practiceItem.type, prompt: practiceItem.prompt, options: practiceItem.options }).from(practiceItem)
      .innerJoin(practiceSession, eq(practiceSession.id, practiceItem.sessionId))
      .where(and(eq(practiceSession.academyId, c.academyId), eq(practiceSession.studentId, c.userId), inArray(practiceItem.prompt, rows.map((r) => r.prompt))));
    const seen = new Set(had.map(keyOf));
    return rows.filter((r) => !seen.has(keyOf(r)));
  };

  /** Closes a daily set once every question in it is answered. Safe to call at any time. */
  const closeDaily = async (id: string) => (await db.execute(sql`
    update treoo.practice_session s set status = 'completed', completed_at = now()
    where s.id = ${id} and s.status = 'active' and (select count(*) from treoo.practice_answer a where a.session_id = s.id) >= s.total returning s.id`)).rows.length > 0;

  const dailyTopic = (focus: { topic: string; objective: string | null }) => [focus.topic, focus.objective].filter(Boolean).join('. ').slice(0, 600);

  /** Writes the rest of a daily set while the student answers the first questions. It always ends with a set that can be finished. */
  const fillDaily = async (c: Ctx, id: string) => {
    if (writing.has(id)) return;
    writing.add(id);
    try {
      const { s, items } = await loadSession(db, c, id);
      const focus = await dailyFocus(db, c, s.dailyOn!);
      const seen = new Set(items.map(({ i }) => keyOf(i)));
      const used = new Set(items.map(({ i }) => i.position));
      const free = Array.from({ length: s.total }, (_, k) => k).filter((k) => !used.has(k));
      const save = async (rows: GeneratedRow[]) => {
        const placed = rows.slice(0, free.length).map((r) => ({ ...r, position: free.shift()!, academyId: c.academyId, sessionId: id }));
        if (placed.length) await db.insert(practiceItem).values(placed).onConflictDoNothing();
      };
      const missing = free.length;
      if (missing) {
        const people = await hiderFor(db, c);
        const gapStage = PRACTICE_STAGES[/^(B2|C)/i.test(focus.level ?? '') ? 2 : 1];
        const done = await Promise.allSettled(([[PRACTICE_STAGES[0], Math.floor(missing / 2)], [gapStage, Math.ceil(missing / 2)]] as const).map(([stage, want]) => writeStage({
          stage, topic: dailyTopic(focus), people, seen, want, have: 0,
          onBatch: async (rows, origin) => { await save(rows); await db.update(practiceSession).set({ origin }).where(eq(practiceSession.id, id)); },
        })));
        for (const d of done) if (d.status === 'rejected' && !(d.reason instanceof AiUnavailableError)) app.log.error(d.reason);
        // The AI could not write them all: Treoo's own questions, then the ones waiting in the student's sets.
        for (const more of [() => ownQuestions(c, focus), () => unanswered(c, DAILY_TOTAL * 2)]) {
          if (!free.length) break;
          await save((await more()).filter((r) => !seen.has(keyOf(r)) && seen.add(keyOf(r))));
        }
      }
    } catch (e) { app.log.error(e); } finally {
      try {
        await db.execute(sql`update treoo.practice_session s set total = (select count(*) from treoo.practice_item i where i.session_id = s.id) where s.id = ${id} and s.status = 'active'`);
        await closeDaily(id);
      } catch (e) { app.log.error(e); }
      writing.delete(id);
    }
  };

  /** Opens the set of the day with questions that are ready now: past mistakes first, then Treoo's own about the latest class. */
  const startDaily = async (c: Ctx, today: string) => {
    const focus = await dailyFocus(db, c, today);
    let origin = 'review';
    let rows: GeneratedRow[] = (await openMistakes(db, c)).flatMap((m) => fromMistake(m) ?? []);
    if (rows.length < DAILY_FIRST) {
      const seen = new Set(rows.map(keyOf));
      rows.push(...(await ownQuestions(c, focus)).filter((r) => r.type === 'single_choice' && !seen.has(keyOf(r))).slice(0, DAILY_FIRST - rows.length));
    }
    if (!rows.length) {
      // Nothing ready about this topic, so the student waits only for the first two.
      let failed: unknown = null;
      try { await writeStage({ stage: PRACTICE_STAGES[0], topic: dailyTopic(focus), people: await hiderFor(db, c), seen: new Set(), want: 2, have: 0, onBatch: async (r, o) => { rows.push(...r); origin = o; } }); } catch (e) { failed = e; }
      if (failed && !(failed instanceof AiUnavailableError)) app.log.error(failed);
      if (!rows.length) rows = await unanswered(c, DAILY_TOTAL);
      if (!rows.length) {
        if (failed) requireAi(failed);
        throw new HttpError(503, 'ai_incomplete', 'We couldn\u2019t prepare your practice. Please try again.');
      }
    }
    await db.transaction(async (tx) => {
      const [s] = await tx.insert(practiceSession).values({ academyId: c.academyId, studentId: c.userId, topic: focus.topic, origin, dailyOn: today, total: DAILY_TOTAL }).onConflictDoNothing().returning();
      // Another device got there first: that set is today's.
      if (s) await tx.insert(practiceItem).values(rows.map((r, position) => ({ ...r, position, academyId: c.academyId, sessionId: s.id })));
    });
  };
  const preparing = new Map<string, Promise<void>>();

  /** Today's five minutes. Nothing to choose: it opens the set of the day, and the last questions arrive while the student answers. */
  app.post('/practice/daily', { config: { rateLimit: { max: 20, timeWindow: '5 minutes', keyGenerator: perStudent } } }, async (req) => {
    const c = ctx(req, 'student');
    const today = localToday(await academyTimeZone(db, c.academyId));
    if (!(await findDaily(db, c, today))) {
      const key = `${c.academyId}:${c.userId}`;
      const job = preparing.get(key) ?? startDaily(c, today).finally(() => preparing.delete(key));
      preparing.set(key, job);
      await job;
    }
    const { id } = (await findDaily(db, c, today))!;
    const now = await detail(c, id);
    if (now.status !== 'active' || now.writing || (now.items.length >= now.total && now.answered < now.total)) return now;
    const rest = fillDaily(c, id);
    // The simulated AI answers at once, so its sets are complete from the start.
    if (ai.mode === 'mock') await rest;
    return detail(c, id);
  });

  /** Answer one exercise. Closed items are auto-scored; written answers are evaluated by the AI. */
  app.post('/practice/:id/items/:itemId/answer', { config: { rateLimit: { max: 180, timeWindow: '1 minute', keyGenerator: perStudent } } }, async (req, reply) => {
    const c = ctx(req, 'student');
    const { id, itemId } = parse(z.object({ id: z.string().uuid(), itemId: z.string().uuid() }), req.params);
    const { s: session } = await loadSession(db, c, id);
    if (session.status === 'completed') throw badRequest('This practice set is complete. Start a new set to keep practising.');
    const [item] = await db.select().from(practiceItem).where(and(
      eq(practiceItem.id, itemId), eq(practiceItem.sessionId, id), eq(practiceItem.academyId, c.academyId),
    ));
    if (!item) throw notFound('Exercise');
    const [existing] = await db.select({ id: practiceAnswer.id }).from(practiceAnswer).where(and(
      eq(practiceAnswer.itemId, itemId), eq(practiceAnswer.studentId, c.userId),
    )).limit(1);
    if (existing) throw new HttpError(409, 'already_answered', 'You already answered this exercise.');
    const gaps = item.type === 'gap_fill' ? ((item.correctAnswer as string[][] | null) ?? []) : [];
    const schema = item.type === 'single_choice'
      ? z.number().int().min(0).max(Math.max(0, (item.options?.length ?? 1) - 1))
      : item.type === 'gap_fill'
        ? z.array(z.string().trim().max(200)).length(gaps.length, `Fill in all ${gaps.length} gaps.`)
        : z.string().trim().min(1, 'Write your answer.').max(2000);
    const { answer, selfScore } = parse(z.object({ answer: schema, selfScore: z.union([z.literal(0), z.literal(0.5), z.literal(1)]).optional() }), req.body);

    let score: number;
    let feedback = '';
    let strengths: string[] = [];
    let weaknesses: string[] = [];
    if (item.type === 'single_choice') {
      const right = answer === item.correctAnswer;
      score = right ? 1 : 0;
      feedback = right ? 'Correct.' : 'Not correct. Read the explanation to see why.';
    } else if (item.type === 'gap_fill') {
      const given = answer as string[];
      const wrong = gaps.flatMap((alts, i) => (gapRight(alts, given[i]) ? [] : [i]));
      let others = new Set<number>();
      // Another form can be right too, so nothing is marked wrong before a second opinion.
      if (wrong.length) {
        try {
          const people = await hiderFor(db, c);
          others = await alsoRight(ai, people.hide(item.prompt), given.map((g) => people.hide(g)), wrong, people.hide(item.skill));
        } catch (e) { if (!(e instanceof AiUnavailableError)) throw e; }
      }
      const right = gaps.length - wrong.length + others.size;
      score = clamp01(right / Math.max(1, gaps.length));
      feedback = `You filled ${right} of ${gaps.length} gaps correctly.${others.size ? ' Your own words fit too.' : ''}`;
    } else if (selfScore !== undefined) {
      score = selfScore;
      feedback = 'You checked this answer yourself.';
    } else {
      try {
        const people = await hiderFor(db, c);
        const ev = people.show(await ai.evaluatePracticeAnswer({
          topic: people.hide(session.topic), cefr: item.cefr, skill: people.hide(item.skill), type: item.type, prompt: people.hide(item.prompt),
          modelAnswer: item.modelAnswer && people.hide(item.modelAnswer), answer: people.hide(answer as string),
        }));
        score = clamp01(ev.score);
        feedback = ev.feedback;
        strengths = ev.strengths;
        weaknesses = ev.weaknesses;
      } catch (e) {
        // Without the AI the student compares with the model answer and carries on.
        if (e instanceof AiUnavailableError) throw new HttpError(503, 'ai_unavailable', 'The AI can’t check this one right now. Compare your answer with the example and choose how it went.', { modelAnswer: item.modelAnswer, explanation: item.explanation });
        throw e;
      }
    }

    const [created] = await db.insert(practiceAnswer).values({
      academyId: c.academyId, sessionId: id, itemId, studentId: c.userId, answer, score, feedback, strengths, weaknesses,
    }).onConflictDoNothing().returning();
    if (!created) throw new HttpError(409, 'already_answered', 'You already answered this exercise.');

    const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(practiceAnswer).where(eq(practiceAnswer.sessionId, id))) as [{ n: number }];
    let completed = false;
    if (session.dailyOn) {
      completed = await closeDaily(id);
    } else if (n >= session.total && session.status !== 'completed') {
      const results = await skillResults(db, c.academyId, c.userId, id);
      const totalAttempts = results.reduce((sum, r) => sum + r.attempts, 0);
      const accuracy = totalAttempts ? results.reduce((sum, r) => sum + r.accuracy * r.attempts, 0) / totalAttempts : 0;
      let summary: PracticeSummary;
      try {
        summary = PracticeSummarySchema.parse((await ai.summarisePractice({ topic: (await hiderFor(db, c)).hide(session.topic), results, totals: { answered: n, accuracy } })).summary);
      } catch {
        summary = fallbackSummary(session.topic, results, accuracy);
      }
      await db.update(practiceSession).set({ status: 'completed', completedAt: new Date(), summary }).where(and(
        eq(practiceSession.id, id), eq(practiceSession.academyId, c.academyId),
      ));
      completed = true;
    }
    const { academyId: _a, studentId: _s, ...saved } = created;
    return reply.status(201).send({
      ...saved, completed,
      correctAnswer: item.correctAnswer, modelAnswer: item.modelAnswer, explanation: item.explanation,
    });
  });
};
