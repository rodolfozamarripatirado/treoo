import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { keepCorrect } from '../ai/answer-check.js';
import { AiUnavailableError } from '../ai/adapter.js';
import { ClassPlanSchema } from '../ai/class-plan.js';
import { ctx } from '../auth/context.js';
import { HttpError, badRequest } from '../lib/errors.js';
import { mixOptions } from '../lib/mix-options.js';
import { hiderFor } from '../lib/privacy.js';
import { optText, parse, reqText } from '../lib/validate.js';
import { getMaterial } from './materials.js';

export const aiRoutes: FastifyPluginAsync = async (app) => {
  const { db, ai } = app.svc;

  app.get('/status', async (req) => {
    ctx(req, 'admin', 'teacher');
    return ai.status();
  });

  /** Proposes or changes a class in five steps. Nothing is stored: the teacher saves it as a lesson. */
  app.post('/class-plan', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const body = parse(z.object({
      topic: reqText(200, 'Topic'),
      goal: optText(2000),
      level: optText(40),
      totalMinutes: z.number().int().min(20).max(600),
      request: optText(1000),
      current: ClassPlanSchema.nullable().optional().transform((v) => v ?? null),
    }), req.body);
    try {
      // Teachers write things like "Tomás needs more help", and a class can start from last week's notes.
      const people = await hiderFor(db, c);
      const { hide } = people;
      return people.show(await ai.planClass({
        ...body, topic: hide(body.topic), goal: body.goal && hide(body.goal), request: body.request && hide(body.request),
        current: body.current && { goalCheck: hide(body.current.goalCheck), steps: body.current.steps.map((s) => ({ ...s, title: hide(s.title), instructions: hide(s.instructions) })) },
      }));
    } catch (e) {
      if (e instanceof AiUnavailableError) throw new HttpError(503, 'ai_unavailable', `${e.message} You can still write the class yourself.`);
      throw e;
    }
  });

  /** Returns an unsaved proposal. Nothing is stored until the teacher reviews it and saves. */
  app.post('/draft', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const body = parse(z.object({
      materialId: z.string().uuid().optional(),
      sourceText: optText(50_000),
      level: optText(40),
      topic: optText(200),
      totalMinutes: z.number().positive().max(600).nullable().optional(),
      preferences: optText(4000),
    }), req.body);
    let text = body.sourceText;
    let topic = body.topic;
    if (!text && body.materialId) {
      const m = await getMaterial(db, c, body.materialId);
      text = m.extractedText;
      topic ??= m.title.replace(/^(unit|lesson)\s*\d+\s*[—–:-]\s*/i, '').trim() || null;
    }
    if (!text) throw badRequest('Add or review the source text first.');
    try {
      const people = await hiderFor(db, c);
      const made = await ai.draftLesson({ sourceText: people.hide(text), level: body.level, topic: topic && people.hide(topic), totalMinutes: body.totalMinutes ?? null, preferences: body.preferences && people.hide(body.preferences) });
      made.draft.exercises = made.draft.exercises.map((x) => {
        if (x.type !== 'single_choice' || typeof x.correctAnswer !== 'number' || !x.options?.[x.correctAnswer]) return x;
        const { options, answer } = mixOptions(x.options, x.correctAnswer);
        return { ...x, options, correctAnswer: answer };
      });
      let checked = true;
      try {
        made.draft.exercises = await keepCorrect(ai, made.draft.exercises, (x) => (
          x.type === 'single_choice' && typeof x.correctAnswer === 'number' ? { type: x.type, prompt: x.prompt, options: x.options ?? [], answer: x.correctAnswer }
            : x.type === 'true_false' && typeof x.correctAnswer === 'boolean' ? { type: x.type, prompt: x.prompt, answer: x.correctAnswer }
            : x.type === 'short_answer' && typeof x.correctAnswer === 'string' && x.correctAnswer.trim() ? { type: x.type, prompt: x.prompt, modelAnswer: x.correctAnswer } : null
        ), (x) => x, people.hide(text));
      } catch (e) {
        // The class itself is still useful; the teacher is told to read the answers with care.
        if (!(e instanceof AiUnavailableError)) throw e;
        checked = false;
      }
      return { ...people.show(made), checked };
    } catch (e) {
      if (e instanceof AiUnavailableError) throw new HttpError(503, 'ai_unavailable', `${e.message} You can still build the lesson manually.`);
      throw e;
    }
  });
};
