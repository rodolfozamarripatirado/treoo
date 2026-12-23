import { z } from 'zod';
import { ONE_RIGHT, hasClue, showAllWords } from './answer-check.js';
import { placeAnswer, setsFor } from './practice-bank.js';
import { DATA_ONLY, quoted } from './quote.js';
import type { AiTask } from './teacher-tasks.js';

/** A short practice for a class that was just taught, for the teacher to check before sending it. */
const Item = z.discriminatedUnion('type', [
  z.object({ type: z.literal('single_choice'), prompt: z.string().trim().min(1).max(1000), options: z.array(z.string().trim().min(1).max(300)).min(2).max(4), answer: z.number().int().min(0) })
    .refine((x) => x.answer < x.options.length),
  z.object({ type: z.literal('gap_fill'), prompt: z.string().trim().max(1000).regex(/\{\{[^{}]{1,120}\}\}/).refine(hasClue).transform(showAllWords) }),
  z.object({ type: z.literal('short_answer'), prompt: z.string().trim().min(1).max(1000) }),
]);
export type HomeworkItem = z.infer<typeof Item>;
export const HomeworkSchema = z.object({
  // One broken question must not lose the others.
  items: z.array(z.unknown()).transform((xs) => xs.flatMap((x) => { const r = Item.safeParse(x); return r.success ? [r.data] : []; })).pipe(z.array(Item).min(1)),
});

export const homeworkTask = (r: { topic: string; level: string | null; goal: string | null }): AiTask<{ items: HomeworkItem[] }> => ({
  name: 'class_homework',
  long: true,
  prompt: [
    'You write short homework for students of English after a face-to-face class.',
    DATA_ONLY,
    quoted(`Topic: ${r.topic}. Level: ${r.level ?? 'not given'}. Goal: ${r.goal ?? 'not given'}.`),
    'Write exactly six questions on that topic at that level, easiest first, each with a single clear answer: two single_choice, three gap_fill and one short_answer.',
    `single_choice: three options; answer is the position of the right one, starting at 0. ${ONE_RIGHT}`,
    'gap_fill: one natural sentence with one gap written as {{answer}} or {{answer|other correct answer}}, and always the base word in brackets at the end, so that only one answer is possible: "She {{went}} to Paris last summer. (go)". When the answer needs another word, such as never, not or much, show it too: (never + fly). Never leave out the base word and never write a grammar name there. Accept every correct form of it, such as {{did not see|didn\'t see}} or {{have lived|have been living}}, and never put a word in brackets that is already in the sentence.',
    'short_answer: ask for two or three sentences about the student’s own life that need the language of the class.',
    'Every answer you mark as right must be fully correct standard British English, and every other option clearly wrong. Check comparatives, tenses and prepositions before you answer. No sentence may contradict itself.',
    'Use British English. Leave options and answer as null where they do not apply. Return JSON only.',
  ].join('\n'),
  jsonSchema: {
    type: 'object', required: ['items'],
    properties: { items: { type: 'array', items: {
      type: 'object', required: ['type', 'prompt', 'options', 'answer'],
      properties: { type: { type: 'string', enum: ['single_choice', 'gap_fill', 'short_answer'] }, prompt: { type: 'string' }, options: { type: ['array', 'null'], items: { type: 'string' } }, answer: { type: ['number', 'null'] } },
    } } },
  },
  schema: HomeworkSchema as unknown as z.ZodType<{ items: HomeworkItem[] }>,
  mock: () => {
    const set = setsFor(r.topic)[0]!;
    return { items: [
      ...set.choice.slice(0, 2).map((q, i) => { const { options, correct } = placeAnswer(q, i); return { type: 'single_choice' as const, prompt: q[0], options, answer: correct }; }),
      ...set.gaps.slice(0, 2).map(([prompt]) => ({ type: 'gap_fill' as const, prompt })),
      { type: 'short_answer' as const, prompt: set.write[0]! },
    ] };
  },
});
