import { describe, expect, it } from 'vitest';
import { hasBadComparative, keepCorrect } from '../src/ai/answer-check.js';
import { createMockAdapter, type AiAdapter } from '../src/ai/adapter.js';
import { createFailoverAdapter } from '../src/ai/failover.js';
import type { HomeworkItem } from '../src/ai/homework.js';
import { closeByWords, othersGotIt } from '../src/ai/teacher-tasks.js';
import { loadEnv } from '../src/env.js';

/** An AI whose second look gives these answers, by question number. */
const checker = (right: number[][]): AiAdapter => ({ ...createMockAdapter(), runTask: async (t) => ({ origin: 'api', result: t.schema.parse({ checks: right.map((r, id) => ({ id, right: r })) }) }) });
const check = (ai: AiAdapter, items: HomeworkItem[]) => keepCorrect(ai, items, (x) => (x.type === 'short_answer' ? null : x), (x, prompt) => ({ ...x, prompt }));
const choice = (prompt: string, options: string[], answer: number): HomeworkItem => ({ type: 'single_choice', prompt, options, answer });
const gap = (prompt: string): HomeworkItem => ({ type: 'gap_fill', prompt });

describe('second look at the answers', () => {
  it('drops a question whose marked answer is wrong, doubtful or not checked', async () => {
    const good = choice('Tea is ___ than ice.', ['hotter', 'hoter', 'hottest'], 0);
    const items = [good, choice('a', ['x', 'y'], 0), choice('b', ['x', 'y'], 0), choice('c', ['x', 'y'], 0), choice('d', ['x', 'y'], 0)];
    expect(await check(checker([[0], [1], [0, 1], []]), items)).toEqual([good]);
  });

  it('removes only the accepted answers that are wrong, and the question when none is left', async () => {
    const items = [gap('It is {{warmer|much warmer|warmest}} today.'), gap('I {{have been}} in Japan last year.'), { type: 'short_answer', prompt: 'Write.' } as HomeworkItem];
    expect(await check(checker([[0, 1], []]), items)).toEqual([gap('It is {{warmer|much warmer}} today.'), items[2]]);
  });

  it('never accepts "more warm", even when the AI says it is right', async () => {
    const items = [choice('Today is ___ than yesterday.', ['warm', 'more warm', 'warmest'], 1), gap('Today is {{more warm|warmer}} than yesterday.'), gap('It is getting {{more warmer}}.')];
    expect(await check(checker([[1], [0, 1], [0]]), items)).toEqual([gap('Today is {{warmer}} than yesterday.')]);
    for (const t of ['more warm', 'It is more big than mine.', 'more easier', 'more hotter']) expect(hasBadComparative(t), t).toBe(true);
    for (const t of ['more warm water', 'warmer', 'more interesting', 'more water', 'more careful than you', 'We need more fast trains']) expect(hasBadComparative(t), t).toBe(false);
  });
});

describe('everyone else got it', () => {
  it('understands it in Spanish and English, with the exceptions', () => {
    expect(closeByWords('Mei faltó. A Tomás le costó, pero a todos los demás les salió bien.')).toMatchObject({ absent: ['Mei'], notYet: ['Tomás'], allGotIt: true });
    expect(closeByWords('Lucía struggled but everyone else did well.')).toMatchObject({ notYet: ['Lucía'], allGotIt: true });
    for (const t of ['Tomás no vino, y a los demás les salió bien', 'El resto lo entendió', 'The rest got it']) expect(othersGotIt(t), t).toBe(true);
    for (const t of ['A los demás no les salió bien', 'Everyone else was late', "The others didn't do well", 'A Mei le salió bien']) expect(othersGotIt(t), t).toBe(false);
  });
});

describe('corrections when marking', () => {
  const env = loadEnv({ NODE_ENV: 'test', AI_MODE: 'api', AI_PRIMARY_PROVIDER: 'openai', AI_PRIMARY_API_KEY: 'x', AI_PRIMARY_MODEL: 'm' });
  const mark = (corrections: unknown, answer: string) => createFailoverAdapter(env, {
    fetchImpl: (async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ corrections, score: 1, feedback: 'Good.', strengths: ['Clear'], weaknesses: ['Add detail'] }) } }] }))) as unknown as typeof fetch,
  }).evaluatePracticeAnswer({ topic: 'x', cefr: 'B1', skill: 'x', type: 'short_answer', prompt: 'x', modelAnswer: null, answer });

  it('puts the exact mistake first and lowers a perfect score', async () => {
    const r = await mark([{ wrong: 'been in Japan', right: 'been to Japan' }], 'I have been in Japan twice.');
    expect(r.weaknesses).toEqual(['Write “been to Japan”, not “been in Japan”', 'Add detail']);
    expect(r.score).toBe(0.9);
  });

  it('ignores corrections of words the student did not write', async () => {
    const r = await mark([{ wrong: 'goed', right: 'went' }, { wrong: 'to Japan', right: 'to Japan' }, null], 'I have been to Japan.');
    expect(r).toMatchObject({ corrections: [], score: 1, weaknesses: ['Add detail'] });
  });
});
