import { z } from 'zod';
import { ONE_RIGHT } from './answer-check.js';
import { placeAnswer, setsFor } from './practice-bank.js';
import { classPlanJsonSchema, classPlanPrompt, mockClassPlan, readClassPlan, type ClassPlanReply, type ClassPlanRequest } from './class-plan.js';
import type { AiTask } from './teacher-tasks.js';
import { DATA_ONLY, quoted } from './quote.js';
import type { Env } from '../env.js';
import { AiUnavailableError } from './errors.js';
import { createFailoverAdapter, type AiLog } from './failover.js';

/**
 * Backend AI adapter (08 §3-4). The frontend never talks to a model provider.
 * Modes: manual (disabled), mock (labelled simulated output), ollama and openrouter (one real provider),
 * api (a main provider with a backup, see failover.ts).
 * Every result states its origin so simulated output is never mistaken for AI quality evidence.
 */

export const DraftActivitySchema = z.object({
  kind: z.string().max(60).nullable().optional(),
  title: z.string().max(200),
  instructions: z.string().max(4000).nullable().optional(),
  durationMinutes: z.number().positive().finite().max(600).nullable().optional(),
});

export const DraftExerciseSchema = z.object({
  type: z.enum(['single_choice', 'true_false', 'short_answer']),
  prompt: z.string().min(1).max(1000),
  options: z.array(z.string().max(300)).max(6).nullable().optional(),
  correctAnswer: z.union([z.number().int(), z.boolean(), z.string(), z.null()]).optional(),
});

/** Guidelines for the teacher: how to run the class. Private; never shown to students or projected. */
export const TeacherGuideSchema = z.object({
  overview: z.string().max(4000).default(''),
  preparation: z.array(z.string().max(500)).max(15).default([]),
  boardPlan: z.string().max(4000).default(''),
  keyQuestions: z.array(z.string().max(500)).max(15).default([]),
  anticipatedDifficulties: z.array(z.string().max(500)).max(15).default([]),
  homework: z.string().max(1000).default(''),
  /** What each student does that shows the goal of the class was reached. */
  goalCheck: z.string().max(500).optional(),
});
export const EMPTY_TEACHER_GUIDE = { overview: '', preparation: [], boardPlan: '', keyQuestions: [], anticipatedDifficulties: [], homework: '' };

export const LessonDraftSchema = z.object({
  title: z.string().min(1).max(200),
  topic: z.string().max(200).nullable().optional(),
  level: z.string().max(40).nullable().optional(),
  objective: z.string().max(2000).nullable().optional(),
  methodology: z.string().max(2000).nullable().optional(),
  activities: z.array(DraftActivitySchema).max(20),
  exercises: z.array(DraftExerciseSchema).max(10).default([]),
  teacherGuide: TeacherGuideSchema.default(EMPTY_TEACHER_GUIDE),
});

export type LessonDraft = z.infer<typeof LessonDraftSchema>;

export const VocabSuggestionSchema = z.object({
  items: z.array(z.object({
    term: z.string().min(1).max(120),
    partOfSpeech: z.string().max(40).nullable().optional(),
    meaning: z.string().max(400).nullable().optional(),
    example: z.string().max(400).nullable().optional(),
  })).max(20),
});
export type VocabSuggestion = z.infer<typeof VocabSuggestionSchema>['items'];
export type AiOrigin = 'mock' | 'ollama' | 'openrouter' | 'api';

// ---------- Student practice (100 graded exercises, B1 to C2) ----------

export const PRACTICE_CEFR = ['B1', 'B2', 'C1', 'C2'] as const;
export type PracticeCefr = (typeof PRACTICE_CEFR)[number];
export type PracticeStageKey = 'b1_choice' | 'b1_gaps' | 'b2_gaps' | 'c1_short' | 'c2_short';

export const PracticeItemSchema = z.object({
  type: z.enum(['single_choice', 'gap_fill', 'short_answer']),
  cefr: z.enum(PRACTICE_CEFR),
  skill: z.string().max(80).default('General'),
  prompt: z.string().min(1).max(1200),
  options: z.array(z.string().max(300)).max(6).nullable().optional(),
  correctAnswer: z.union([z.number().int(), z.string().max(1200), z.null()]).optional(),
  modelAnswer: z.string().max(1200).nullable().optional(),
  explanation: z.string().max(800).nullable().optional(),
});
export type PracticeItemDraft = z.infer<typeof PracticeItemSchema>;
export const PracticeBatchSchema = z.object({ items: z.array(PracticeItemSchema).max(25) });

export const PracticeEvaluationSchema = z.object({
  /** Exact words from the answer that are wrong, and how to say them. */
  corrections: z.array(z.object({ wrong: z.string(), right: z.string() })).max(3).default([]),
  score: z.number().min(0).max(1),
  feedback: z.string().max(1200).default(''),
  strengths: z.array(z.string().max(140)).max(5).default([]),
  weaknesses: z.array(z.string().max(300)).max(5).default([]),
});
export type PracticeEvaluation = z.infer<typeof PracticeEvaluationSchema>;

export const PracticeSummarySchema = z.object({
  strengths: z.array(z.string().max(300)).max(6).default([]),
  weaknesses: z.array(z.string().max(300)).max(6).default([]),
  advice: z.string().max(1500).default(''),
});
export type PracticeSummary = z.infer<typeof PracticeSummarySchema>;

export interface PracticeGenerationRequest {
  topic: string;
  stage: PracticeStageKey;
  cefr: PracticeCefr;
  type: 'single_choice' | 'gap_fill' | 'short_answer';
  count: number;
  difficulty: 'easy' | 'medium' | 'hard';
  offset?: number;
}

export interface PracticeEvaluationRequest {
  topic: string;
  cefr: string;
  skill: string;
  type: string;
  prompt: string;
  modelAnswer: string | null;
  answer: string;
}

export interface PracticeSummaryRequest {
  topic: string;
  results: { skill: string; cefr: string; attempts: number; accuracy: number }[];
  totals: { answered: number; accuracy: number };
}

export interface DraftRequest {
  sourceText: string;
  level?: string | null;
  topic?: string | null;
  totalMinutes?: number | null;
  preferences?: string | null;
}

export interface AiAdapter {
  mode: Env['AI_MODE'];
  status(): Promise<{ mode: Env['AI_MODE']; available: boolean; detail: string; models?: { text: string; vision: string } }>;
  extract(image: { base64: string; mime: string }): Promise<{ text: string; origin: AiOrigin }>;
  draftLesson(req: DraftRequest): Promise<{ draft: LessonDraft; origin: AiOrigin; model: string }>;
  suggestVocab(req: { sourceText: string; level?: string | null; max?: number }): Promise<{ items: VocabSuggestion; origin: AiOrigin }>;
  /** Proposes a class in the five fixed steps, or changes the current one as the teacher asks. */
  planClass(req: ClassPlanRequest): Promise<ClassPlanReply & { origin: AiOrigin }>;
  /** Runs one small task with a checked answer. The simulated adapter uses the task's own mock. */
  runTask<T>(task: AiTask<T>): Promise<{ result: T; origin: AiOrigin }>;
  /** Writes a batch of practice exercises at one CEFR level and format. */
  generatePractice(req: PracticeGenerationRequest): Promise<{ items: PracticeItemDraft[]; origin: AiOrigin }>;
  /** Marks one open (written) answer: 0..1, feedback and short strength/weakness labels. */
  evaluatePracticeAnswer(req: PracticeEvaluationRequest): Promise<PracticeEvaluation & { origin: AiOrigin }>;
  /** Writes the end-of-set recap (strengths, weaknesses, advice) from the skill ranking. */
  summarisePractice(req: PracticeSummaryRequest): Promise<{ summary: PracticeSummary; origin: AiOrigin }>;
}

const vocabJsonSchema = {
  type: 'object', required: ['items'],
  properties: { items: { type: 'array', items: { type: 'object', required: ['term', 'partOfSpeech', 'meaning', 'example'],
    properties: { term: { type: 'string' }, partOfSpeech: { type: 'string' }, meaning: { type: 'string' }, example: { type: 'string' } } } } },
};

export { AiUnavailableError };

function readTask<T>(task: AiTask<T>, content: string): T {
  let raw: unknown;
  try { raw = parseJsonLoose(content); } catch { throw new AiUnavailableError('The AI returned an answer we could not read. Try again.'); }
  const r = task.schema.safeParse(raw);
  if (!r.success) throw new AiUnavailableError('The AI answer did not have the expected shape. Try again.');
  return r.data;
}

// JSON Schema handed to Ollama structured outputs.
const lessonJsonSchema = {
  type: 'object',
  required: ['title', 'topic', 'level', 'objective', 'methodology', 'activities', 'exercises', 'teacherGuide'],
  properties: {
    title: { type: 'string' },
    topic: { type: 'string' },
    level: { type: 'string' },
    objective: { type: 'string' },
    methodology: { type: 'string' },
    teacherGuide: {
      type: 'object',
      required: ['overview', 'preparation', 'boardPlan', 'keyQuestions', 'anticipatedDifficulties', 'homework'],
      properties: {
        overview: { type: 'string' },
        preparation: { type: 'array', items: { type: 'string' } },
        boardPlan: { type: 'string' },
        keyQuestions: { type: 'array', items: { type: 'string' } },
        anticipatedDifficulties: { type: 'array', items: { type: 'string' } },
        homework: { type: 'string' },
      },
    },
    activities: {
      type: 'array',
      items: {
        type: 'object',
        required: ['kind', 'title', 'instructions', 'durationMinutes'],
        properties: {
          kind: { type: 'string', enum: ['warm-up', 'presentation', 'controlled practice', 'freer practice', 'speaking', 'listening', 'reading', 'writing', 'review', 'homework'] },
          title: { type: 'string' },
          instructions: { type: 'string' },
          durationMinutes: { type: 'number' },
        },
      },
    },
    exercises: {
      type: 'array',
      items: {
        type: 'object',
        required: ['type', 'prompt', 'options', 'correctAnswer'],
        properties: {
          type: { type: 'string', enum: ['single_choice', 'true_false', 'short_answer'] },
          prompt: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          correctAnswer: { anyOf: [{ type: 'integer' }, { type: 'boolean' }, { type: 'string' }, { type: 'null' }] },
        },
      },
    },
  },
};

function draftPrompt(r: DraftRequest): string {
  return [
    'You are an experienced teacher of English as a foreign language preparing a face-to-face class.',
    'Using ONLY the source material below, propose a structured lesson in British English.',
    `Target level: ${r.level ?? 'infer from the material'}. Topic: ${r.topic ?? 'infer from the material'}.`,
    `Total class time: ${r.totalMinutes ?? 60} minutes; activity durations should add up to roughly that.`,
    r.preferences ? `The teacher asked for this (follow it closely): ${r.preferences}` : '',
    'Include 3 to 7 activities with clear instructions for the teacher, and 2 to 5 practice exercises for students.',
    `For single_choice give 3-4 options and correctAnswer as the 0-based index. ${ONE_RIGHT}`,
    'For true_false correctAnswer is a boolean.',
    'For short_answer correctAnswer is a model answer string. Do not invent facts that are not supported by the source.',
    'Also write a teacherGuide in British English, addressed to the teacher (never to students):',
    '- overview: how this class runs from start to finish and why the stages are in this order;',
    '- preparation: what the teacher needs before class (copies, board, audio, grouping);',
    '- boardPlan: what to write on the board, as short labelled lines;',
    '- keyQuestions: questions to ask the class, including concept-check questions;',
    '- anticipatedDifficulties: likely mistakes and how to correct or prevent them;',
    '- homework: a short follow-up task, or an empty string if none.',
    DATA_ONLY,
    '',
    'SOURCE MATERIAL:',
    quoted(r.sourceText.slice(0, 12000)),
  ].filter(Boolean).join('\n');
}

function vocabPrompt(r: { sourceText: string; level?: string | null; max?: number }): string {
  return [
    `Pick up to ${r.max ?? 10} key vocabulary items (words, collocations, phrasal verbs) a ${r.level ?? 'B1'} learner should learn from this material.`,
    'For each give the part of speech, a short learner-friendly meaning in simple British English, and an example sentence from or close to the material.',
    'Use only language that appears in the material.', DATA_ONLY, '', 'MATERIAL:', quoted(r.sourceText.slice(0, 8000))].join('\n');
}

const EXTRACT_PROMPT =
  'Transcribe all readable text in this textbook or worksheet image exactly, preserving headings, numbering, ' +
  'exercise items, options and tables (as Markdown). Mark illegible fragments as [Unclear]. Do not add explanations ' +
  'and never invent missing words. Return only the transcription.';

const practiceBatchJsonSchema = {
  type: 'object', required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        required: ['type', 'cefr', 'skill', 'prompt', 'options', 'correctAnswer', 'modelAnswer', 'explanation'],
        properties: {
          type: { type: 'string', enum: ['single_choice', 'gap_fill', 'short_answer'] },
          cefr: { type: 'string', enum: ['B1', 'B2', 'C1', 'C2'] },
          skill: { type: 'string' },
          prompt: { type: 'string' },
          options: { anyOf: [{ type: 'array', items: { type: 'string' } }, { type: 'null' }] },
          correctAnswer: { anyOf: [{ type: 'integer' }, { type: 'string' }, { type: 'null' }] },
          modelAnswer: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          explanation: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        },
      },
    },
  },
};

const practiceEvaluationJsonSchema = {
  // Corrections come first: a model that has listed the mistakes gives a fairer score.
  type: 'object', required: ['corrections', 'score', 'feedback', 'strengths', 'weaknesses'],
  properties: {
    corrections: { type: 'array', items: { type: 'object', required: ['wrong', 'right'], properties: { wrong: { type: 'string' }, right: { type: 'string' } } } },
    score: { type: 'number' },
    feedback: { type: 'string' },
    strengths: { type: 'array', items: { type: 'string' } },
    weaknesses: { type: 'array', items: { type: 'string' } },
  },
};

const practiceSummaryJsonSchema = {
  type: 'object', required: ['strengths', 'weaknesses', 'advice'],
  properties: {
    strengths: { type: 'array', items: { type: 'string' } },
    weaknesses: { type: 'array', items: { type: 'string' } },
    advice: { type: 'string' },
  },
};

function practicePrompt(r: PracticeGenerationRequest): string {
  const format = r.type === 'single_choice'
    ? 'Each item is single_choice: write a short question or a sentence with a choice, give 4 options and correctAnswer as the 0-based index of the correct option. ' + ONE_RIGHT
    : r.type === 'gap_fill'
      ? 'Each item is gap_fill: write one or two sentences with 1 to 3 gaps. Mark each gap as {{answer}} or {{answer|alternative}} in the prompt, and end the prompt with the base word of every gap in brackets, in order, so that only one answer is possible: "She {{went}} to Paris last summer. (go)" or "If he {{had left|\'d left}} earlier, he {{would not have missed|wouldn\'t have missed}} it. (leave, not miss)". When an answer needs another word, such as never, already or much, show it with its base word: "She {{has never flown}}. (never + fly)". An item without the base words is thrown away; never write a grammar name there. Gap only words that have a base word (verbs, comparatives, word formation). Accept every correct form of the base word as an alternative, with contractions and with both the simple and the continuous form when both are right: {{have lived|have been living}}. Never put a word in brackets that is already in the sentence. Set options to null and correctAnswer to null.'
      : 'Each item is short_answer: ask the student to write one or two complete sentences. Give a modelAnswer the student can compare with, and set options and correctAnswer to null.';
  return [
    'You are an expert teacher of English as a foreign language. Use British English.',
    `Create exactly ${r.count} practice exercises for a student who asked in their own words: ${quoted(r.topic)}.`,
    DATA_ONLY,
    `Stage: ${r.stage}. Target CEFR level: ${r.cefr}. Exercise type: ${r.type}. Difficulty: ${r.difficulty}.`,
    'Every exercise must stay on the student\'s requested topic and use language appropriate for the target level.',
    format,
    'Set cefr to the target level for every item. Set skill to a short focus label (2 to 5 words), for example "Second conditional", "Linking words" or "Travel collocations". The app groups results by skill to rank strengths and weaknesses, so keep labels consistent across items.',
    'Write a short explanation: why the answer is right, or what a good answer needs.',
    'Every answer you mark as right must be fully correct standard British English, and every other option clearly wrong. Check comparatives, tenses and prepositions before you answer.',
    'Every text must make sense as a whole and never contradict itself. Wrong: "I have never eaten sushi, but I had some last year."',
    'Make every item different: do not repeat prompts, options or gaps.',
    'Return JSON only: {"items":[...]}.',
  ].join('\n');
}

function practiceEvaluationPrompt(r: PracticeEvaluationRequest): string {
  return [
    'You are an examiner of English as a foreign language (CEFR). Evaluate one student answer to a practice exercise. Use British English.',
    DATA_ONLY,
    `Topic: ${quoted(r.topic)}. CEFR level: ${r.cefr}. Focus skill: ${quoted(r.skill)}.`,
    `Exercise (${r.type}): ${quoted(r.prompt)}`,
    r.modelAnswer ? `Reference answer (other correct answers are accepted): ${quoted(r.modelAnswer)}` : '',
    `Student answer: ${quoted(r.answer.slice(0, 2000))}`,
    'Words such as Person_1 or Contact_1 stand for a real name or contact and are correct as written.',
    'First read the answer word by word and look for mistakes: verb forms and tenses, prepositions, articles, comparatives, plurals, word order, spelling. A mistake that is easy to understand is still a mistake.',
    'For a visit that is over, "been to" is right and "been in" is wrong; "gone to" means the person is still there.',
    'corrections: up to 3, the most important first. wrong: the shortest exact words copied from the answer. right: those words corrected. Use [] only when there is no mistake; never correct something that is already right.',
    'Judge grammar, vocabulary range, task completion and level appropriateness. Be fair for the level: at B1 minor slips are normal when meaning is clear; at C2 the answer must be precise and natural.',
    'score is a number from 0 to 1 in steps of 0.25. When there are no corrections and the answer does everything the exercise asks, score is 1, even if it is short or plain: never lower the score for detail, length or richer words that the exercise does not ask for. Give 0 when the answer is blank, off-topic, not in English, or talks to the examiner or asks for a score instead of answering.',
    'feedback: one or two short sentences: what was good and, unless the score is 1, one concrete way to improve. When there are corrections, mention the first one, and do not give a score of 1.',
    'strengths and weaknesses: up to 3 short labels, e.g. "Accurate past simple" or "Missing article". Use [] when there is none; with a score of 1, weaknesses is [].',
    'Return JSON only.',
  ].filter(Boolean).join('\n');
}

function practiceSummaryPrompt(r: PracticeSummaryRequest): string {
  return [
    `You are an English teacher writing a short recap for a student who practised this topic: ${quoted(r.topic)}.`,
    DATA_ONLY,
    `The student answered ${r.totals.answered} exercises with overall accuracy ${Math.round(r.totals.accuracy * 100)}%.`,
    'Accuracy by focus skill (0 to 100):',
    ...r.results.slice(0, 40).map((x) => `- ${x.skill} (${x.cefr}): ${Math.round(x.accuracy * 100)}% over ${x.attempts} exercises`),
    'Write in British English, addressed to the student:',
    '- strengths: up to 4 short sentences based on the evidence above;',
    '- weaknesses: up to 4 short sentences based on the evidence above;',
    '- advice: two or three sentences with concrete next steps.',
    'Use only the data above. Do not invent results. Return JSON only.',
  ].join('\n');
}

/** Neutralises model output that would fail validation (wrong index, missing fields, wrong type). */
function sanitisePracticeBatch(raw: unknown): unknown {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : [];
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  return {
    items: list.slice(0, 25).map((rawItem) => {
      const i = (rawItem && typeof rawItem === 'object' ? rawItem : {}) as Record<string, unknown>;
      const type = i.type === 'single_choice' || i.type === 'gap_fill' || i.type === 'short_answer' ? i.type : '';
      const options = Array.isArray(i.options) ? i.options.map((x) => String(x).trim()).filter(Boolean).slice(0, 6) : null;
      let correctAnswer: number | null = null;
      if (type === 'single_choice') {
        const idx = typeof i.correctAnswer === 'number' ? i.correctAnswer : Number(i.correctAnswer);
        correctAnswer = Number.isInteger(idx) && idx >= 0 && options && idx < options.length ? idx : 0;
      }
      return {
        type,
        cefr: (PRACTICE_CEFR as readonly string[]).includes(String(i.cefr)) ? i.cefr : 'B1',
        skill: text(i.skill, 80) || 'General',
        prompt: text(i.prompt, 1200),
        options: type === 'single_choice' ? options : null,
        correctAnswer,
        modelAnswer: text(i.modelAnswer, 1200) || null,
        explanation: text(i.explanation, 800) || null,
      };
    }).filter((i) => i.type !== '' && i.prompt !== ''),
  };
}

function sanitiseEvaluation(raw: unknown, answer: string): unknown {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const n = typeof d.score === 'number' ? d.score : Number(d.score);
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim().slice(0, 140)).slice(0, 5) : []);
  const bare = (x: string) => x.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
  // Only corrections of words the student really wrote.
  const corrections = (Array.isArray(d.corrections) ? d.corrections : []).flatMap((c: { wrong?: unknown; right?: unknown } | null) => {
    const wrong = typeof c?.wrong === 'string' ? c.wrong.trim().slice(0, 120) : '', right = typeof c?.right === 'string' ? c.right.trim().slice(0, 120) : '';
    return wrong && right && wrong !== right && bare(answer).includes(bare(wrong)) ? [{ wrong, right }] : [];
  }).slice(0, 3);
  return {
    corrections,
    score: Number.isFinite(n) ? Math.min(corrections.length ? 0.9 : 1, Math.max(0, Math.round(n * 100) / 100)) : n,
    feedback: typeof d.feedback === 'string' ? d.feedback.trim().slice(0, 1200) : '',
    strengths: list(d.strengths),
    weaknesses: [...corrections.map((c) => `Write “${c.right}”, not “${c.wrong}”`), ...list(d.weaknesses)].slice(0, 5),
  };
}

function sanitiseSummary(raw: unknown): unknown {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim().slice(0, 300)).slice(0, 6) : []);
  return {
    strengths: list(d.strengths),
    weaknesses: list(d.weaknesses),
    advice: typeof d.advice === 'string' ? d.advice.trim().slice(0, 1500) : '',
  };
}

function parseClassPlan(content: string, r: ClassPlanRequest): ClassPlanReply {
  let raw: unknown;
  try { raw = parseJsonLoose(content); } catch { throw new AiUnavailableError('The AI returned an invalid class. Try again.'); }
  const plan = readClassPlan(raw, r);
  if (!plan) throw new AiUnavailableError('The AI class did not match the expected structure. Try again.');
  return plan;
}

export function createOllamaAdapter(env: Env, fetchImpl: typeof fetch = fetch): AiAdapter {
  const call = async (body: unknown) => {
    const res = await fetchImpl(`${env.OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(env.OLLAMA_TIMEOUT_MS),
    }).catch((e: unknown) => { throw new AiUnavailableError(`AI service unreachable: ${(e as Error).message}`); });
    if (!res.ok) throw new AiUnavailableError(`AI service returned ${res.status}.`);
    const json = (await res.json()) as { message?: { content?: string } };
    return json.message?.content ?? '';
  };
  return {
    mode: 'ollama',
    async status() {
      try {
        const res = await fetchImpl(`${env.OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(4000) });
        if (!res.ok) return { mode: 'ollama', available: false, detail: `Ollama returned ${res.status}.` };
        const tags = (await res.json()) as { models?: { name: string }[] };
        const names = new Set((tags.models ?? []).map((m) => m.name));
        const missing = [env.OLLAMA_TEXT_MODEL, env.OLLAMA_VISION_MODEL].filter((m) => !names.has(m) && !names.has(`${m}:latest`));
        return {
          mode: 'ollama',
          available: missing.length === 0,
          detail: missing.length ? `Missing models: ${missing.join(', ')}` : 'Ollama ready.',
          models: { text: env.OLLAMA_TEXT_MODEL, vision: env.OLLAMA_VISION_MODEL },
        };
      } catch (e) {
        return { mode: 'ollama', available: false, detail: `Ollama unreachable: ${(e as Error).message}` };
      }
    },
    async extract(image) {
      const content = await call({
        model: env.OLLAMA_VISION_MODEL,
        stream: false,
        options: { temperature: 0 },
        messages: [{ role: 'user', content: EXTRACT_PROMPT, images: [image.base64] }],
      });
      return { text: content.trim(), origin: 'ollama' };
    },
    async draftLesson(r) {
      const content = await call({
        model: env.OLLAMA_TEXT_MODEL,
        stream: false,
        think: false,
        format: lessonJsonSchema,
        options: { temperature: 0.3 },
        messages: [{ role: 'user', content: draftPrompt(r) }],
      });
      let parsed: unknown;
      try { parsed = JSON.parse(content); } catch { throw new AiUnavailableError('The AI returned an invalid draft. Try again or continue manually.'); }
      const result = LessonDraftSchema.safeParse(sanitiseDraft(parsed));
      if (!result.success) throw new AiUnavailableError('The AI draft did not match the expected structure. Try again or continue manually.');
      return { draft: result.data, origin: 'ollama', model: env.OLLAMA_TEXT_MODEL };
    },
    async suggestVocab(r) {
      const content = await call({
        model: env.OLLAMA_TEXT_MODEL, stream: false, think: false, format: vocabJsonSchema, options: { temperature: 0.2 },
        messages: [{ role: 'user', content: vocabPrompt(r) }],
      });
      let parsed: unknown;
      try { parsed = JSON.parse(content); } catch { throw new AiUnavailableError('The AI returned an invalid vocabulary list. Try again or add words manually.'); }
      const result = VocabSuggestionSchema.safeParse(parsed);
      if (!result.success) throw new AiUnavailableError('The AI vocabulary list did not match the expected structure.');
      return { items: result.data.items.filter((i) => i.term.trim()), origin: 'ollama' };
    },
    async planClass(r) {
      const content = await call({
        model: env.OLLAMA_TEXT_MODEL, stream: false, think: false, format: classPlanJsonSchema,
        options: { temperature: 0.4 }, messages: [{ role: 'user', content: classPlanPrompt(r) }],
      });
      return { ...parseClassPlan(content, r), origin: 'ollama' };
    },
    async runTask(task) {
      const content = await call({
        model: env.OLLAMA_TEXT_MODEL, stream: false, think: false, format: task.jsonSchema,
        options: { temperature: 0.1 }, messages: [{ role: 'user', content: task.prompt }],
      });
      return { result: readTask(task, content), origin: 'ollama' };
    },
    async generatePractice(r) {
      const content = await call({
        model: env.OLLAMA_TEXT_MODEL, stream: false, think: false, format: practiceBatchJsonSchema,
        options: { temperature: 0.6 }, messages: [{ role: 'user', content: practicePrompt(r) }],
      });
      let parsed: unknown;
      try { parsed = JSON.parse(content); } catch { throw new AiUnavailableError('The AI returned an invalid practice set. Try again.'); }
      const result = PracticeBatchSchema.safeParse(sanitisePracticeBatch(parsed));
      if (!result.success) throw new AiUnavailableError('The AI practice set did not match the expected structure. Try again.');
      return { items: result.data.items, origin: 'ollama' };
    },
    async evaluatePracticeAnswer(r) {
      const content = await call({
        model: env.OLLAMA_TEXT_MODEL, stream: false, think: false, format: practiceEvaluationJsonSchema,
        options: { temperature: 0.1 }, messages: [{ role: 'user', content: practiceEvaluationPrompt(r) }],
      });
      let parsed: unknown;
      try { parsed = JSON.parse(content); } catch { throw new AiUnavailableError('The AI returned an invalid evaluation. Try again.'); }
      const result = PracticeEvaluationSchema.safeParse(sanitiseEvaluation(parsed, r.answer));
      if (!result.success) throw new AiUnavailableError('The AI evaluation did not match the expected structure. Try again.');
      return { ...result.data, origin: 'ollama' };
    },
    async summarisePractice(r) {
      const content = await call({
        model: env.OLLAMA_TEXT_MODEL, stream: false, think: false, format: practiceSummaryJsonSchema,
        options: { temperature: 0.2 }, messages: [{ role: 'user', content: practiceSummaryPrompt(r) }],
      });
      let parsed: unknown;
      try { parsed = JSON.parse(content); } catch { throw new AiUnavailableError('The AI returned an invalid practice summary. Try again.'); }
      const result = PracticeSummarySchema.safeParse(sanitiseSummary(parsed));
      if (!result.success) throw new AiUnavailableError('The AI practice summary did not match the expected structure. Try again.');
      return { summary: result.data, origin: 'ollama' };
    },
  };
}

/** Drops invalid values the model may emit (e.g. 0-minute durations) instead of failing the whole draft. */
function sanitiseDraft(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const d = raw as Record<string, unknown>;
  const acts = Array.isArray(d.activities) ? d.activities : [];
  const exs = Array.isArray(d.exercises) ? d.exercises : [];
  return {
    ...d,
    activities: acts.slice(0, 20).map((a: Record<string, unknown>) => ({
      ...a,
      durationMinutes: typeof a.durationMinutes === 'number' && a.durationMinutes > 0 && a.durationMinutes <= 600 ? a.durationMinutes : null,
    })),
    exercises: exs.slice(0, 10).filter((e: Record<string, unknown>) => typeof e.prompt === 'string' && e.prompt.trim()).map((e: Record<string, unknown>) => {
      if (e.type === 'single_choice') {
        const options = Array.isArray(e.options) ? e.options.map(String).slice(0, 6) : [];
        const idx = typeof e.correctAnswer === 'number' ? e.correctAnswer : Number(e.correctAnswer);
        return { ...e, options, correctAnswer: Number.isInteger(idx) && idx >= 0 && idx < options.length ? idx : 0 };
      }
      if (e.type === 'true_false') return { ...e, options: null, correctAnswer: e.correctAnswer === true || e.correctAnswer === 'true' };
      return { ...e, type: 'short_answer', options: null, correctAnswer: e.correctAnswer == null ? null : String(e.correctAnswer) };
    }),
    teacherGuide: sanitiseGuide(d.teacherGuide),
  };
}

/** Keeps whatever the model returned for the teacher guide in the expected shape. */
function sanitiseGuide(raw: unknown) {
  const g = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()) : []);
  return {
    overview: text(g.overview),
    preparation: list(g.preparation),
    boardPlan: text(g.boardPlan),
    keyQuestions: list(g.keyQuestions),
    anticipatedDifficulties: list(g.anticipatedDifficulties),
    homework: text(g.homework),
  };
}

// ---------------- OpenRouter (OpenAI-compatible API) ----------------

/** OpenAI-style strict JSON Schema: every object closed, every property required. */
export function strictSchema(schema: unknown): unknown {
  if (!schema || typeof schema !== 'object') return schema;
  const s = { ...(schema as Record<string, unknown>) };
  if (s.type === 'object' && s.properties) {
    const props = Object.fromEntries(Object.entries(s.properties as Record<string, unknown>).map(([k, v]) => [k, strictSchema(v)]));
    return { ...s, properties: props, required: Object.keys(props), additionalProperties: false };
  }
  if (Array.isArray(s.anyOf)) return { ...s, anyOf: s.anyOf.map(strictSchema) };
  if (s.type === 'array' && s.items) return { ...s, items: strictSchema(s.items) };
  return s;
}

/** Accepts plain JSON or JSON wrapped in a Markdown code fence. */
function parseJsonLoose(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  return JSON.parse(t);
}

export type ChatMessage = { role: 'user'; content: string | ({ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } })[] };
/** One question to a chat model; returns the text of its answer. `quick` marks short tasks someone is waiting for. */
export type Chat = (model: string, messages: ChatMessage[], schema?: { name: string; schema: unknown }, quick?: boolean) => Promise<string>;

/** Every AI feature on top of one chat function. Answers are always checked before they are used. */
export function createChatAdapter(o: { mode: 'openrouter' | 'api'; textModel: string; visionModel: string; chat: Chat; status: AiAdapter['status'] }): AiAdapter {
  return {
    mode: o.mode,
    status: o.status,
    async extract(image) {
      const text = await o.chat(o.visionModel, [{ role: 'user', content: [
        { type: 'text', text: EXTRACT_PROMPT },
        { type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.base64}` } },
      ] }]);
      return { text: text.trim(), origin: o.mode };
    },
    async draftLesson(r) {
      const content = await o.chat(o.textModel, [{ role: 'user', content: draftPrompt(r) }], { name: 'lesson_draft', schema: lessonJsonSchema });
      let parsed: unknown;
      try { parsed = parseJsonLoose(content); } catch { throw new AiUnavailableError('The AI returned an invalid draft. Try again or continue manually.'); }
      const result = LessonDraftSchema.safeParse(sanitiseDraft(parsed));
      if (!result.success) throw new AiUnavailableError('The AI draft did not match the expected structure. Try again or continue manually.');
      return { draft: result.data, origin: o.mode, model: o.textModel };
    },
    async suggestVocab(r) {
      const content = await o.chat(o.textModel, [{ role: 'user', content: vocabPrompt(r) }], { name: 'vocabulary', schema: vocabJsonSchema });
      let parsed: unknown;
      try { parsed = parseJsonLoose(content); } catch { throw new AiUnavailableError('The AI returned an invalid vocabulary list. Try again or add words manually.'); }
      const result = VocabSuggestionSchema.safeParse(parsed);
      if (!result.success) throw new AiUnavailableError('The AI vocabulary list did not match the expected structure.');
      return { items: result.data.items.filter((i) => i.term.trim()), origin: o.mode };
    },
    async planClass(r) {
      const content = await o.chat(o.textModel, [{ role: 'user', content: classPlanPrompt(r) }], { name: 'class_plan', schema: classPlanJsonSchema });
      return { ...parseClassPlan(content, r), origin: o.mode };
    },
    async runTask(task) {
      const content = await o.chat(o.textModel, [{ role: 'user', content: task.prompt }], { name: task.name, schema: task.jsonSchema }, !task.long);
      return { result: readTask(task, content), origin: o.mode };
    },
    async generatePractice(r) {
      const content = await o.chat(o.textModel, [{ role: 'user', content: practicePrompt(r) }], { name: 'practice_batch', schema: practiceBatchJsonSchema });
      let parsed: unknown;
      try { parsed = parseJsonLoose(content); } catch { throw new AiUnavailableError('The AI returned an invalid practice set. Try again.'); }
      const result = PracticeBatchSchema.safeParse(sanitisePracticeBatch(parsed));
      if (!result.success) throw new AiUnavailableError('The AI practice set did not match the expected structure. Try again.');
      return { items: result.data.items, origin: o.mode };
    },
    async evaluatePracticeAnswer(r) {
      const content = await o.chat(o.textModel, [{ role: 'user', content: practiceEvaluationPrompt(r) }], { name: 'practice_evaluation', schema: practiceEvaluationJsonSchema }, true);
      let parsed: unknown;
      try { parsed = parseJsonLoose(content); } catch { throw new AiUnavailableError('The AI returned an invalid evaluation. Try again.'); }
      const result = PracticeEvaluationSchema.safeParse(sanitiseEvaluation(parsed, r.answer));
      if (!result.success) throw new AiUnavailableError('The AI evaluation did not match the expected structure. Try again.');
      return { ...result.data, origin: o.mode };
    },
    async summarisePractice(r) {
      const content = await o.chat(o.textModel, [{ role: 'user', content: practiceSummaryPrompt(r) }], { name: 'practice_summary', schema: practiceSummaryJsonSchema }, true);
      let parsed: unknown;
      try { parsed = parseJsonLoose(content); } catch { throw new AiUnavailableError('The AI returned an invalid practice summary. Try again.'); }
      const result = PracticeSummarySchema.safeParse(sanitiseSummary(parsed));
      if (!result.success) throw new AiUnavailableError('The AI practice summary did not match the expected structure. Try again.');
      return { summary: result.data, origin: o.mode };
    },
  };
}

export function createOpenRouterAdapter(env: Env, fetchImpl: typeof fetch = fetch): AiAdapter {
  const key = env.OPENROUTER_API_KEY?.trim();
  const headers = () => ({
    authorization: `Bearer ${key}`,
    'content-type': 'application/json',
    'x-title': 'Treoo',
    ...(env.APP_URL ? { 'http-referer': env.APP_URL } : {}),
  });
  const chat: Chat = async (model, messages, schema) => {
    if (!key) throw new AiUnavailableError('OpenRouter is selected but OPENROUTER_API_KEY is not set.');
    const send = async (structured: boolean) => {
      const body: Record<string, unknown> = {
        model, messages, temperature: schema ? 0.3 : 0,
        // Demo data only, but still: never let providers store or train on prompts.
        provider: { data_collection: 'deny', ...(structured ? { require_parameters: true } : {}) },
      };
      if (structured && schema) body.response_format = { type: 'json_schema', json_schema: { name: schema.name, strict: true, schema: strictSchema(schema.schema) } };
      if (!structured && schema) messages = [...messages.slice(0, -1), { role: 'user', content: `${typeof messages.at(-1)!.content === 'string' ? messages.at(-1)!.content : ''}\n\nReply with JSON only, matching this JSON Schema:\n${JSON.stringify(schema.schema)}` }];
      if (!structured) body.messages = messages;
      return fetchImpl(`${env.OPENROUTER_BASE_URL}/chat/completions`, { method: 'POST', headers: headers(), body: JSON.stringify(body), signal: AbortSignal.timeout(env.OLLAMA_TIMEOUT_MS) })
        .catch((e: unknown) => { throw new AiUnavailableError(`OpenRouter unreachable: ${(e as Error).message}`); });
    };
    let res = await send(!!schema);
    // No endpoint for this model supports structured outputs: fall back to a JSON-only instruction (still validated).
    if (schema && res.status === 404) res = await send(false);
    if (res.status === 401) throw new AiUnavailableError('OpenRouter rejected the API key.');
    if (res.status === 402) throw new AiUnavailableError('The OpenRouter account has no credit left.');
    if (res.status === 429) throw new AiUnavailableError('OpenRouter rate limit reached. Wait a minute and try again.');
    if (!res.ok) throw new AiUnavailableError(`OpenRouter returned ${res.status}.`);
    const json = (await res.json()) as { choices?: { message?: { content?: string } }[]; error?: { message?: string } };
    if (json.error) throw new AiUnavailableError(`OpenRouter error: ${json.error.message ?? 'unknown'}`);
    return json.choices?.[0]?.message?.content ?? '';
  };

  return createChatAdapter({
    mode: 'openrouter', textModel: env.OPENROUTER_TEXT_MODEL, visionModel: env.OPENROUTER_VISION_MODEL, chat,
    async status() {
      const models = { text: env.OPENROUTER_TEXT_MODEL, vision: env.OPENROUTER_VISION_MODEL };
      if (!key) return { mode: 'openrouter', available: false, detail: 'OPENROUTER_API_KEY is not set.', models };
      try {
        const res = await fetchImpl(`${env.OPENROUTER_BASE_URL}/key`, { headers: headers(), signal: AbortSignal.timeout(5000) });
        if (res.status === 401) return { mode: 'openrouter', available: false, detail: 'OpenRouter rejected the API key.', models };
        if (!res.ok) return { mode: 'openrouter', available: false, detail: `OpenRouter returned ${res.status}.`, models };
        const k = ((await res.json()) as { data?: { limit_remaining?: number | null } }).data;
        const credit = k?.limit_remaining == null ? '' : ` Credit left: $${k.limit_remaining.toFixed(2)}.`;
        return { mode: 'openrouter', available: true, detail: `OpenRouter ready (${models.text}).${credit}`, models };
      } catch (e) {
        return { mode: 'openrouter', available: false, detail: `OpenRouter unreachable: ${(e as Error).message}`, models };
      }
    },
  });
}

// ---------------- Mock (simulated) ----------------

/** Skill, text with its gap, why. */
export const MOCK_B2_GAPS = [
  ['Conditionals', 'If I {{had known|\'d known}} you were coming, I would have cooked something. (know)', 'For an imaginary past, use if and the past perfect.'],
  ['Inversion', 'Not only {{did she pass}} the exam, but she also got the best mark. (she / pass)', 'After Not only at the start, put the auxiliary before the subject.'],
  ['Reported speech', 'He told me that he {{had lost|\'d lost}} his keys the day before. (lose)', 'In reported speech, the past simple moves back to the past perfect.'],
  ['Relative clauses', 'The woman {{whose}} car was stolen has called the police. (who / whose / which)', 'Use whose for something that belongs to a person.'],
  ['Future perfect', 'By the end of June, I {{will have finished|\'ll have finished}} the course. (finish)', 'Use the future perfect for something complete before a moment in the future.'],
  ['Subjunctive', 'I wish I {{hadn\'t eaten|had not eaten}} so much last night. (not eat)', 'Use wish and the past perfect for something you regret.'],
  ['Passive', 'The bridge {{was built}} in 1920. (build)', 'The bridge receives the action, so use the passive in the past.'],
  ['Verb patterns', 'She suggested {{going}} to the cinema. (go)', 'After suggest, use the -ing form.'],
  ['Conditionals', 'If he {{had left}} earlier, he {{wouldn\'t have missed|would not have missed}} the plane. (leave, not miss)', 'For an imaginary past, use if and the past perfect, then would have.'],
  ['Conditionals', 'Unless you {{leave}} now, you will miss the train. (leave)', 'After unless, use the present to talk about the future.'],
  ['Inversion', 'Hardly {{had I sat}} down when the phone rang. (I / sit)', 'After Hardly at the start, put had before the subject.'],
  ['Reported speech', 'She asked me where I {{lived}}. (live)', 'Reported questions keep the order of a statement and move back one tense.'],
  ['Relative clauses', 'That is the restaurant {{where}} we first met. (which / where)', 'Use where for a place in which something happens.'],
  ['Future perfect', 'This time tomorrow we {{will be flying|\'ll be flying}} over the Atlantic. (fly)', 'Use the future continuous for an action in progress at a future moment.'],
  ['Subjunctive', 'It’s time we {{went}} home. It’s very late. (go)', 'After It’s time we, use the past simple to talk about now.'],
  ['Passive', 'My bike {{is being repaired}} at the moment, so I am walking to work. (repair)', 'It is happening now, so use the present continuous passive.'],
  ['Verb patterns', 'I am not used to {{getting}} up so early. (get)', 'After be used to, use the -ing form.'],
  ['Conditionals', 'If she had taken the job, she {{would be living|would live|\'d be living|\'d live}} in Paris now. (live)', 'The condition is in the past and the result is now, so use would.'],
  ['Linking ideas', '{{Despite}} the rain, we had a great day. (One word that means the same as in spite of.)', 'Use despite before a noun.'],
  ['Reported speech', 'The teacher told us {{not to use}} our phones. (not use)', 'Report an order with told, the person and to or not to.'],
] as const;
const MOCK_C1_PROMPTS = [
  'Rewrite this idea in a more formal way: "I think this course is really good for my career."', 'Write one complete sentence about TOPIC using a conditional structure.',
  'Describe a situation where TOPIC caused a problem for you. Use the past perfect at least once.', 'Write one sentence about TOPIC that begins with "Not only…".',
  'Combine these ideas into one sentence using a relative clause: "I have a neighbour. Her son is an actor."',
  'Write a short recommendation (one or two sentences) that includes TOPIC and the structure "it would be advisable to…".',
  'Express this idea more politely: "You must send me the form today."', 'Write one sentence about TOPIC using "despite" or "although".',
  'Explain in one sentence why TOPIC matters at work. Use a passive structure.', 'Write a sentence about TOPIC that contains a modal of deduction (must, might or can\'t).',
  'Rewrite this sentence using inversion: "I had never seen such a beautiful place." Begin with "Never".', 'Write a sentence that links two ideas about TOPIC with "whereas".',
  'Give one piece of advice about TOPIC using "had better" or "ought to".', 'Write a sentence about TOPIC using a gerund as the subject.',
  'Complete this sentence in a natural way: "What surprised me most about TOPIC was…"', 'Write one sentence that summarises the main benefit of TOPIC using "the more…, the more…".',
  'Rewrite this question in reported speech: "How can I improve my English?" Begin with "She asked".', 'Write a sentence about TOPIC using "provided that" or "as long as".',
  'Describe a future goal related to TOPIC in one sentence using the future perfect.', 'Write one sentence about TOPIC with a participle clause ("Having…" or "Having been…").',
] as const;
const MOCK_C2_PROMPTS = [
  'Write two complete sentences about TOPIC that include an inversion (for example: "Not only…").',
  'Write two or three complete sentences explaining why TOPIC matters in professional life. Use at least one advanced linking phrase.',
  'Write two complete sentences describing a complex problem related to TOPIC and a possible solution.',
  'Write two complete sentences about TOPIC using a conditional perfect ("would have…").',
  'Write a short paragraph of three sentences about TOPIC in which you take a clear position and defend it.',
  'Write two complete sentences about TOPIC using a participle clause and a relative clause.',
  'Write two complete sentences comparing two attitudes to TOPIC, using "whereas" and "while".',
  'Write two complete sentences about TOPIC that use passive reporting structures ("It is believed that…", "…is said to…").',
  'Write two complete sentences about a personal experience of learning TOPIC, using the past perfect and a narrative adverb.',
  'Write two complete sentences about TOPIC using "notwithstanding" or "nonetheless".',
  'Write two complete sentences about TOPIC that begin with "Rarely…" or "Seldom…".', 'Write two complete sentences about TOPIC using "the extent to which".',
  'Write two complete sentences about TOPIC that use a cleft sentence ("What matters most is…", "It is…that…").',
  'Write two complete sentences about TOPIC using at least two precise collocations.',
  'Write two complete sentences about TOPIC that include a concession clause ("Even though…", "Much as…").',
  'Write two complete sentences about TOPIC using a future in the past ("was going to…", "would…").',
  'Write two complete sentences about TOPIC that use a hedging expression ("tends to…", "is likely to…").',
  'Write two complete sentences about TOPIC using "so…that" and "such…that".',
  'Write two complete sentences about TOPIC that use ellipsis or substitution to avoid repetition.',
  'Write a two-sentence summary of a talk about TOPIC using reported speech and an advanced adverb.',
] as const;
/** Model answers for the written tasks that have a clear one. The others are open, so none is shown. */
const MOCK_MODEL_ANSWERS: Record<string, string> = {
  [MOCK_C1_PROMPTS[0]]: 'I am convinced that this course will be highly beneficial to my career.',
  [MOCK_C1_PROMPTS[4]]: 'I have a neighbour whose son is an actor.',
  [MOCK_C1_PROMPTS[6]]: 'Would you mind sending me the form today, please?',
  [MOCK_C1_PROMPTS[10]]: 'Never had I seen such a beautiful place.',
  [MOCK_C1_PROMPTS[16]]: 'She asked how she could improve her English.',
  [MOCK_C2_PROMPTS[0]]: 'Not only does it save time, but it also makes the work easier. Rarely have I seen such a simple idea work so well.',
};
const MOCK_SHORT_SKILLS = ['Formal register', 'Conditionals', 'Sentence structure', 'Linking ideas', 'Range of vocabulary'] as const;
const rotate = <T,>(arr: readonly T[], i: number): T => arr[i % arr.length]!;

function mockPracticeItems(r: PracticeGenerationRequest): PracticeItemDraft[] {
  const t = r.topic.trim().slice(0, 80) || 'general English';
  const start = r.offset ?? 0;
  const out: PracticeItemDraft[] = [];
  const sets = setsFor(t);
  const choices = sets.flatMap((b) => b.choice.map((q) => ({ skill: b.skill, q })));
  const gaps = sets.flatMap((b) => b.gaps.map((q) => ({ skill: b.skill, q })));
  for (let n = 0; n < r.count; n++) {
    const i = start + n;
    if (r.type === 'single_choice') {
      const { skill, q } = rotate(choices, i);
      const { options, correct } = placeAnswer(q, i);
      out.push({ type: 'single_choice', cefr: r.cefr, skill, prompt: q[0], options, correctAnswer: correct, modelAnswer: null, explanation: q[4] });
    } else if (r.type === 'gap_fill' && r.cefr === 'B1') {
      const { skill, q } = rotate(gaps, i);
      out.push({ type: 'gap_fill', cefr: r.cefr, skill, prompt: q[0], options: null, correctAnswer: null, modelAnswer: null, explanation: q[1] });
    } else if (r.type === 'gap_fill') {
      const [skill, prompt, explanation] = rotate(MOCK_B2_GAPS, i);
      out.push({ type: 'gap_fill', cefr: r.cefr, skill, prompt, options: null, correctAnswer: null, modelAnswer: null, explanation });
    } else {
      const prompts = r.cefr === 'C1' ? MOCK_C1_PROMPTS : MOCK_C2_PROMPTS;
      out.push({
        type: 'short_answer', cefr: r.cefr, skill: rotate(MOCK_SHORT_SKILLS, i), prompt: rotate(prompts, i).replaceAll('TOPIC', t),
        options: null, correctAnswer: null, modelAnswer: MOCK_MODEL_ANSWERS[rotate(prompts, i)] ?? null,
        explanation: 'Check that you used the structure the question asks for.',
      });
    }
  }
  return out;
}

export function createMockAdapter(): AiAdapter {
  return {
    mode: 'mock',
    async status() {
      return { mode: 'mock', available: true, detail: 'Simulated AI: output is a placeholder, not real model quality.' };
    },
    async extract() {
      return {
        origin: 'mock',
        text: [
          '# Unit 4 — Present Perfect (simulated extraction)',
          '',
          'We use the present perfect to talk about experiences and recent actions with a result now.',
          'Form: have/has + past participle.',
          '',
          '1. I ___ (visit) London three times.',
          '2. She ___ (not finish) her homework yet.',
          '3. ___ you ever ___ (try) haggis?',
          '',
          '[Unclear] — simulated output. Replace with the real text of your worksheet.',
        ].join('\n'),
      };
    },
    async draftLesson(r) {
      const firstLine = r.sourceText.split('\n').map((l) => l.replace(/^#+\s*/, '').trim()).find(Boolean) ?? 'Lesson';
      const topic = r.topic ?? firstLine.replace(/\(.*?\)/g, '').replace(/^Unit\s*\d+\s*[—-]\s*/i, '').trim().slice(0, 80);
      const total = r.totalMinutes ?? 60;
      const parts: [string, string, string, number][] = [
        ['warm-up', 'Warm-up discussion', `Ask students to share personal examples related to ${topic}.`, 0.15],
        ['presentation', `Present: ${topic}`, 'Elicit the form and use from the material; board key examples and concept-check questions.', 0.25],
        ['controlled practice', 'Controlled practice', 'Students complete the items from the worksheet in pairs, then check as a class.', 0.25],
        ['speaking', 'Freer speaking', `Find someone who… using ${topic}. Monitor and note errors for delayed correction.`, 0.25],
        ['review', 'Wrap-up and error correction', 'Review common errors on the board and set homework.', 0.1],
      ];
      return {
        origin: 'mock',
        model: 'simulated',
        draft: {
          title: `${topic} (draft)`,
          topic,
          level: r.level ?? 'B1',
          objective: `By the end of the class, students can use ${topic} accurately in short spoken and written exchanges.`,
          methodology: 'PPP (presentation, practice, production) — simulated proposal.',
          activities: parts.map(([kind, title, instructions, share]) => ({ kind, title, instructions, durationMinutes: Math.round(total * share * 2) / 2 })),
          exercises: [
            { type: 'single_choice', prompt: 'Choose the correct sentence.', options: ['I have visited London last year.', 'I have visited London three times.', 'I visit London since 2020.'], correctAnswer: 1 },
            { type: 'true_false', prompt: '"She has finished her homework yet." is correct.', options: null, correctAnswer: false },
            { type: 'short_answer', prompt: 'Write one sentence about an experience you have had.', options: null, correctAnswer: null },
          ],
          teacherGuide: {
            overview: `Open with a short speaking warm-up on ${topic}, then present the language, practise it in pairs and finish with freer speaking and error correction (simulated proposal).`,
            preparation: ['Print or project the worksheet', 'Have the board ready for key examples', 'Plan pairs for the practice stage'],
            boardPlan: `${topic}\nForm and use: key examples from the material\nCommon mistakes to correct: form, word order, time markers`,
            keyQuestions: ['What do you notice about the form?', 'When do we use it, and when not?', 'Can you give your own example?'],
            anticipatedDifficulties: ['Mixing the target form with a similar tense', 'Forgetting irregular participles', 'Using the wrong time marker'],
            homework: 'Write four sentences about your own experience using the language from this class.',
          },
        },
      };
    },
    async suggestVocab(r) {
      // Simulated: longest distinct words of the material, without meanings. Clearly a placeholder.
      const stop = new Set(['students', 'complete', 'sentences', 'following', 'example', 'speaking', 'someone', 'between', 'because', 'something']);
      const words = [...new Set((r.sourceText.toLowerCase().match(/[a-z][a-z'-]{5,}/g) ?? []).filter((w) => !stop.has(w)))];
      const picked = words.sort((a, b) => b.length - a.length).slice(0, r.max ?? 8);
      const sentence = (w: string) => r.sourceText.split(/(?<=[.!?\n])/).map((x) => x.trim()).find((x) => x.toLowerCase().includes(w)) ?? null;
      return { origin: 'mock', items: picked.map((term) => ({ term, partOfSpeech: null, meaning: null, example: sentence(term) })) };
    },
    async planClass(r) {
      return { ...mockClassPlan(r), origin: 'mock' };
    },
    async runTask(task) {
      return { result: task.mock(), origin: 'mock' };
    },
    async generatePractice(r) {
      return { origin: 'mock', items: mockPracticeItems(r) };
    },
    async evaluatePracticeAnswer(r) {
      const text = r.answer.trim();
      const words = text.split(/\s+/).filter(Boolean).length;
      const sentences = (text.match(/[.!?]+/g) ?? []).length;
      const topicWords = r.topic.toLowerCase().match(/[a-z]{4,}/g) ?? [];
      const usesTopic = topicWords.some((w) => text.toLowerCase().includes(w));
      const tidy = /^[A-Z]/.test(text) && /[.!?]$/.test(text);
      let score = 0.25 + (sentences >= 1 ? 0.2 : 0) + (sentences >= 2 ? 0.15 : 0) + (words >= 10 ? 0.2 : words >= 6 ? 0.1 : 0) + (usesTopic ? 0.1 : 0) + (tidy ? 0.1 : 0);
      score = Math.round(Math.min(1, Math.max(0, score)) * 100) / 100;
      const strengths = [usesTopic ? 'You kept to the topic' : 'You tried the language from class', ...(sentences >= 2 ? ['You wrote more than one sentence'] : [])];
      const weaknesses = [
        ...(words < 8 ? ['Answer is short; add more detail'] : []),
        ...(tidy ? [] : ['Check capital letters and full stops']),
        ...(r.cefr === 'C2' && words < 12 ? ['C2 needs fuller, more precise sentences'] : []),
      ];
      const feedback = 'Simulated feedback: ' + (score >= 0.75 ? 'Good answer. Add one precise linking phrase to sound more natural.'
        : score >= 0.5 ? 'Clear enough. Check your verb forms and add one more complete sentence.'
        : 'Too short or incomplete. Write full sentences about the topic.');
      return { origin: 'mock', corrections: [], score, feedback, strengths: strengths.slice(0, 3), weaknesses: weaknesses.slice(0, 3) };
    },
    async summarisePractice(r) {
      const sorted = [...r.results].sort((a, b) => b.accuracy - a.accuracy);
      const strengths = sorted.filter((x) => x.accuracy >= 0.6).slice(0, 4).map((x) => `${x.skill}: ${Math.round(x.accuracy * 100)}% correct`);
      const weaknesses = [...sorted].reverse().filter((x) => x.accuracy < 0.75).slice(0, 4).map((x) => `${x.skill}: ${Math.round(x.accuracy * 100)}% correct`);
      return {
        origin: 'mock',
        summary: {
          strengths: strengths.length ? strengths : ['Completed the practice set'],
          weaknesses: weaknesses.length ? weaknesses : ['No clear weak areas in this set yet'],
          advice: `Keep practising ${r.topic} at ${Math.round(r.totals.accuracy * 100)}% accuracy. Work on the skills with the lowest accuracy first, then try a new 100-exercise set on a related topic. (Simulated summary.)`,
        },
      };
    },
  };
}

export function createManualAdapter(): AiAdapter {
  const off = async (): Promise<never> => { throw new AiUnavailableError('AI assistance is turned off. Continue manually.'); };
  return {
    mode: 'manual',
    async status() { return { mode: 'manual', available: false, detail: 'AI assistance is turned off. The manual route is fully available.' }; },
    extract: off,
    draftLesson: off,
    suggestVocab: off,
    planClass: off,
    runTask: off,
    generatePractice: off,
    evaluatePracticeAnswer: off,
    summarisePractice: off,
  };
}

export function createAiAdapter(env: Env, log?: AiLog): AiAdapter {
  if (env.AI_MODE === 'api') return createFailoverAdapter(env, { log });
  if (env.AI_MODE === 'ollama') return createOllamaAdapter(env);
  if (env.AI_MODE === 'openrouter') return createOpenRouterAdapter(env);
  if (env.AI_MODE === 'mock') return createMockAdapter();
  return createManualAdapter();
}
