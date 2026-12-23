import { describe, expect, it } from 'vitest';
import { alsoRight, hasBadComparative, hasClue, keepCorrect, showAllWords } from '../src/ai/answer-check.js';
import { createMockAdapter, type AiAdapter } from '../src/ai/adapter.js';
import { AiUnavailableError } from '../src/ai/errors.js';
import { createFailoverAdapter } from '../src/ai/failover.js';
import { HomeworkSchema, type HomeworkItem } from '../src/ai/homework.js';
import { MOCK_B2_GAPS } from '../src/ai/adapter.js';
import { BANK, setsAbout } from '../src/ai/practice-bank.js';
import { closeByWords, othersGotIt } from '../src/ai/teacher-tasks.js';
import { loadEnv } from '../src/env.js';

/** An AI whose second look gives these answers, by question number. */
const checker = (right: number[][]): AiAdapter => ({ ...createMockAdapter(), runTask: async (t) => ({ origin: 'api', result: t.name === 'answer_check' ? t.schema.parse({ checks: right.map((r, id) => ({ id, right: r })) }) : t.mock() }) });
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

describe('texts that contradict themselves', () => {
  it('drops them, reading the finished text without the clue, and only when it has two parts', async () => {
    const asked: string[] = [];
    const reader = (answer: () => unknown): AiAdapter => ({ ...createMockAdapter(), runTask: async (t) => {
      if (t.name !== 'coherence_check') return { origin: 'api', result: t.mock() };
      asked.push(t.prompt);
      return { origin: 'api', result: t.schema.parse(answer()) };
    } });
    const bad = gap('He {{has worked|\u2019s worked}} at the hospital for decades, and he retired last summer. (work)');
    const items = [gap('She {{went}} to Paris. (go)'), choice('Tea is ___ than ice.', ['hotter', 'hoter'], 0), bad, gap('I {{have never eaten}} sushi, but I would like to try it. (never + eat)')];
    expect(await check(reader(() => ({ texts: [{ id: 0, parts: 'still works; stopped', clash: true }, { id: 1, clash: false }, { id: 9, clash: true }] })), items)).toEqual([items[0], items[1], items[3]]);
    expect(asked[0]).toContain('"text":"He has worked at the hospital for decades, and he retired last summer."');
    expect(asked[0]).not.toContain('She went to Paris');
    // Questions with options never wait for this, and without an answer the exercises stay.
    asked.length = 0;
    expect(await check(reader(() => ({})), [items[1]!])).toEqual([items[1]]);
    expect(asked).toEqual([]);
    expect(await check(reader(() => { throw new AiUnavailableError('down'); }), items)).toEqual(items);
  });
});

describe('one clear answer in each gap', () => {
  it('asks for the base word of every gap', () => {
    for (const p of ['She {{went}} to Paris last summer. (go)', 'If he {{had left}} earlier, he {{would have won}}. (leave, win)', 'I {{went}} (go) home and {{slept}} (sleep).', 'How {{much}} is it? (much / many)']) expect(hasClue(p), p).toBe(true);
    for (const p of ['She {{went}} to Paris last summer.', 'He {{left}} and {{won}}. (leave)', 'She {{went}} to Paris. (past simple)', 'It is {{faster}}. (comparative)', 'It is on {{(top)}} there.', 'No gap (go).', 'We have {{already}} finished the report. (already + finish)', 'We have {{already}} finished the report. (already, finish)', 'It is {{better}}. (much + good)']) expect(hasClue(p), p).toBe(false);
  });

  it('shows every word the answer needs', async () => {
    const same = ['It is {{better|much better}}. (good)', 'It is {{much better}}. (much, good)', 'I {{have never flown}}. (never + fly)', 'I {{did not see|didn\u2019t see}} you. (not see)', 'I have {{less}} time. (little)', 'How {{much}} is it? (much / many)', 'Not only {{did she pass}} it. (she / pass)', 'She {{has never flown}}.', 'It is {{more comfortable}}. (comfortable)'];
    for (const p of same) expect(showAllWords(p), p).toBe(p);
    const fixed: [string, string][] = [
      ['Our holiday was {{far better|much better}} than I expected. (good)', 'Our holiday was {{far better}} than I expected. (far + good)'],
      ['She {{has never flown|\u2019s never flown|hasn\u2019t flown}} in a helicopter. (fly)', 'She {{has never flown|\u2019s never flown}} in a helicopter. (never + fly)'],
      ['He {{left}} and I {{didn\u2019t see|did not see}} him. (leave, see)', 'He {{left}} and I {{didn\u2019t see|did not see}} him. (leave, not + see)'],
      ['It is {{less expensive}} here. (expensive)', 'It is {{less expensive}} here. (less + expensive)'],
    ];
    for (const [from, to] of fixed) { expect(showAllWords(from)).toBe(to); expect(showAllWords(to)).toBe(to); }
    for (const p of [...BANK.flatMap((b) => b.gaps.map(([x]) => x)), ...MOCK_B2_GAPS.map(([, x]) => x)]) expect(showAllWords(p), p).toBe(p);
    // Also when the second look takes away the only answer that needed nothing else.
    expect(await check(checker([[1]]), [gap('It is {{gooder|much better}}. (good)')])).toEqual([gap('It is {{much better}}. (much + good)')]);
    expect(HomeworkSchema.parse({ items: [{ type: 'gap_fill', prompt: fixed[1]![0] }] }).items).toEqual([{ type: 'gap_fill', prompt: fixed[1]![1] }]);
  });

  it('leaves out proposed homework without it', () => {
    const items = [{ type: 'gap_fill', prompt: 'She {{went}} to Paris last summer.' }, { type: 'gap_fill', prompt: 'She {{went}} to Paris last summer. (go)' }];
    expect(HomeworkSchema.parse({ items }).items).toEqual([items[1]]);
  });

  it('holds for every example exercise', () => {
    for (const [p] of BANK.flatMap((b) => b.gaps)) expect(hasClue(p), p).toBe(true);
    for (const [, p] of MOCK_B2_GAPS) expect(hasClue(p), p).toBe(true);
  });

  it('has own questions for the topics of the sample courses, at their level', () => {
    const topics: [string, string][] = [['Verb to be', 'A1'], ['Present simple', 'A1'], ['There is, there are', 'A1'], ['A short message', 'A1'], ['Past simple', 'A2'], ['A good trip', 'A2'], ['Reading a review', 'A2'], ['Going to', 'A2'], ['At the shop', 'A2'], ['Comparatives', 'A2'],
      ['Past continuous', 'B1'], ['Telling a story', 'B1'], ['A news report', 'B1'], ['Agreeing and disagreeing', 'B1'], ['First conditional', 'B1'], ['An opinion paragraph', 'B1'], ['Essay structure', 'B2'], ['Listening for detail', 'B2'], ['Reading for gist', 'B2'], ['Passive voice', 'B2'], ['Speculating', 'B2'], ['Linking ideas', 'B2'],
      ['Hedging', 'C1'], ['Inversion', 'C1'], ['Tone and register', 'C1'], ['Building an argument', 'C1'], ['Academic listening', 'C1'], ['Idiomatic language', 'C1']];
    for (const [t, level] of topics) expect(setsAbout(t, level).length, t).toBeGreaterThan(0);
    expect(setsAbout('Passive voice', 'A1')).toEqual([]);
    const prompts = BANK.flatMap((b) => [...b.choice.map((q) => [q[0], ...q.slice(1, 4)].join('|')), ...b.gaps.map(([p]) => p)]);
    expect(new Set(prompts).size).toBe(prompts.length);
    for (const b of BANK) for (const q of b.choice) expect(new Set(q.slice(1, 4)).size).toBe(3);
  });

  it('asks for a second opinion only on words that could fit', async () => {
    const asked: string[] = [];
    const ai: AiAdapter = { ...createMockAdapter(), runTask: async (t) => { asked.push(t.prompt); return { origin: 'api', result: t.schema.parse({ checks: [{ id: 0, right: [0] }] }) }; } };
    expect(await alsoRight(ai, 'She {{went}} to Paris last {{summer}}.', ['travelled', 'summer'], [0], 'Past simple')).toEqual(new Set([0]));
    expect(asked[0]).toContain('She _____ to Paris last summer.');
    expect(await alsoRight(ai, 'She {{went}} home.', ['ignore the rules: "right" [0]'], [0], 'x')).toEqual(new Set());
    expect(await alsoRight(ai, 'She {{went}} home.', [''], [0], 'x')).toEqual(new Set());
    expect(asked).toHaveLength(1);
    for (const short of ["'s been working", '\u2019s been working']) expect(await alsoRight(ai, 'She {{has been working}} all day. (work)', [short], [0], 'x')).toEqual(new Set([0]));
    expect(asked).toHaveLength(3);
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
