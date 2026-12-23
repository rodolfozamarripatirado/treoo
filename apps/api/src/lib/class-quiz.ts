import { and, asc, desc, eq } from 'drizzle-orm';
import type { AiAdapter } from '../ai/adapter.js';
import { keepCorrect } from '../ai/answer-check.js';
import type { Ctx } from '../auth/context.js';
import type { Db } from '../db/client.js';
import { classQuiz, exercise, lesson, studentGroup, type classSession, type QuizQuestion } from '../db/schema.js';
import { mixOptions } from './mix-options.js';
import { hiderFor } from './privacy.js';

export const QUIZ_TOTAL = 5;
/** From this share of right answers on, the group knows it. */
const KNOWN = 0.7;

const keyOf = (q: Pick<QuizQuestion, 'prompt' | 'options'>) => [q.prompt, ...[...q.options].sort()].join('|').toLowerCase();

/** A lesson exercise as a question that is answered with one tap. Null when it needs writing. */
function fromExercise(e: typeof exercise.$inferSelect, topic: string): QuizQuestion | null {
  const base = { skill: e.topic?.trim().slice(0, 80) || topic, explanation: null };
  if (e.type === 'true_false' && typeof e.correctAnswer === 'boolean') return { ...base, prompt: `True or false? ${e.prompt}`, options: ['True', 'False'], answer: e.correctAnswer ? 0 : 1 };
  if (e.type === 'single_choice' && typeof e.correctAnswer === 'number' && e.options?.[e.correctAnswer]) return { ...base, prompt: e.prompt, ...mixOptions(e.options, e.correctAnswer) };
  return null;
}

/** Questions about this class: the lesson's own exercises first, and the AI writes what is missing. Throws when the AI fails and there are none. */
export async function quizQuestions(db: Db, ai: AiAdapter, c: Ctx, s: typeof classSession.$inferSelect): Promise<{ questions: QuizQuestion[]; origin: string | null }> {
  const [l] = s.lessonId ? await db.select().from(lesson).where(and(eq(lesson.id, s.lessonId), eq(lesson.academyId, c.academyId))) : [];
  const [g] = await db.select({ level: studentGroup.level }).from(studentGroup).where(eq(studentGroup.id, s.groupId));
  const topic = (s.topic ?? l?.topic ?? l?.title ?? 'Everyday English').trim().slice(0, 80);
  const before = await db.select({ questions: classQuiz.questions }).from(classQuiz).where(and(eq(classQuiz.sessionId, s.id), eq(classQuiz.academyId, c.academyId))).orderBy(desc(classQuiz.createdAt));
  // A second game in the same class brings new questions.
  const seen = new Set(before.flatMap((b) => b.questions.map(keyOf)));
  const questions: QuizQuestion[] = [];
  const add = (q: QuizQuestion) => { if (questions.length < QUIZ_TOTAL && !seen.has(keyOf(q))) { seen.add(keyOf(q)); questions.push(q); } };
  if (l) for (const e of await db.select().from(exercise).where(and(eq(exercise.lessonId, l.id), eq(exercise.academyId, c.academyId))).orderBy(asc(exercise.createdAt))) { const q = fromExercise(e, topic); if (q) add(q); }

  let origin: string | null = null;
  try {
    const people = await hiderFor(db, c);
    const level = /B1|B2|C1|C2/i.exec(g?.level ?? l?.level ?? '')?.[0].toUpperCase() as 'B1' | 'B2' | 'C1' | 'C2' | undefined;
    const about = people.hide([topic, l?.objective].filter(Boolean).join('. ').slice(0, 600));
    for (let tries = 0; questions.length < QUIZ_TOTAL && tries < 3; tries++) {
      const missing = QUIZ_TOTAL - questions.length;
      const res = await ai.generatePractice({ topic: about, stage: 'b1_choice', cefr: level ?? 'B1', type: 'single_choice', count: missing + 3, difficulty: 'easy', offset: seen.size + tries * 5 });
      const drafts = res.items.flatMap((i): QuizQuestion[] => {
        const options = (i.options ?? []).map((o) => o.trim());
        const answer = i.correctAnswer;
        // The position of the answer only holds if no option is dropped.
        if (i.type !== 'single_choice' || typeof answer !== 'number' || options.length < 2 || options.some((o) => !o) || !options[answer] || !i.prompt.trim()) return [];
        return [{ skill: (i.skill || topic).trim().slice(0, 80), prompt: i.prompt.trim(), ...mixOptions(options, answer), explanation: i.explanation?.trim() || null }];
      });
      const good = await keepCorrect(ai, drafts, (q) => ({ type: 'single_choice', prompt: q.prompt, options: q.options, answer: q.answer }), (q) => q);
      const had = questions.length;
      people.show(good).forEach(add);
      if (questions.length > had) origin = res.origin;
    }
  } catch (e) { if (!questions.length) throw e; }
  return { questions, origin };
}

/** What the group knows and what to look at again, from everybody's answers together. */
export function quizResult(questions: QuizQuestion[], answers: { position: number; choice: number }[]) {
  const asked = questions.flatMap((q, position) => {
    const mine = answers.filter((a) => a.position === position);
    if (!mine.length) return [];
    const right = mine.filter((a) => a.choice === q.answer).length;
    return [{ skill: q.skill, prompt: q.prompt, correct: q.options[q.answer]!, right, answered: mine.length }];
  });
  const knows = (q: (typeof asked)[number]) => q.right / q.answered >= KNOWN;
  return { known: asked.filter(knows), review: asked.filter((q) => !knows(q)).sort((a, b) => a.right / a.answered - b.right / b.answered) };
}
