import { z } from 'zod';

/**
 * Every class follows the same five steps, so a teacher always knows what comes next:
 * bring back the last class, meet the new language, practise it with help, use it freely, check the goal.
 */
export const CLASS_STEPS = ['Start', 'Learn', 'Practise', 'Use it', 'Check'] as const;

export const PlanStepSchema = z.object({
  title: z.string().trim().min(1).max(200),
  instructions: z.string().trim().max(2000).default(''),
  minutes: z.number().positive().max(600),
});
export const ClassPlanSchema = z.object({
  /** What each student does that shows the goal was reached. */
  goalCheck: z.string().trim().max(500),
  steps: z.array(PlanStepSchema).length(CLASS_STEPS.length),
});
export type ClassPlan = z.infer<typeof ClassPlanSchema>;

export interface ClassPlanRequest {
  topic: string;
  goal: string | null;
  level: string | null;
  totalMinutes: number;
  /** What the teacher asked for, in their own words. Empty for a first proposal. */
  request: string | null;
  current: ClassPlan | null;
}
/** plan is null when the teacher only asked a question and nothing should change. */
export interface ClassPlanReply { reply: string; plan: ClassPlan | null; totalMinutes: number }

export const classPlanJsonSchema = {
  type: 'object', required: ['reply', 'totalMinutes', 'plan'],
  properties: {
    reply: { type: 'string' },
    totalMinutes: { type: 'number' },
    plan: {
      anyOf: [{
        type: 'object', required: ['goalCheck', 'steps'],
        properties: {
          goalCheck: { type: 'string' },
          steps: {
            type: 'array',
            items: {
              type: 'object', required: ['title', 'instructions', 'minutes'],
              properties: { title: { type: 'string' }, instructions: { type: 'string' }, minutes: { type: 'number' } },
            },
          },
        },
      }, { type: 'null' }],
    },
  },
};

export function classPlanPrompt(r: ClassPlanRequest): string {
  return [
    'You are an experienced teacher of English as a foreign language helping a colleague prepare one face-to-face class.',
    `Topic: ${r.topic}. Level: ${r.level ?? 'not given'}. Goal of the class: ${r.goal ?? `use ${r.topic} accurately`}.`,
    `The class lasts ${r.totalMinutes} minutes.`,
    'Every class has exactly these five steps, in this order:',
    '1 Start: bring back earlier work that this class needs. 2 Learn: meet the new language. 3 Practise: guided practice.',
    '4 Use it: students speak or write freely with it. 5 Check: a short task that shows who reached the goal.',
    'Every step must serve the goal. The room has a whiteboard; do not assume a projector or copies.',
    'For each step give a short title, one or two sentences telling the teacher what to do, and the minutes. Minutes must add up to the length of the class.',
    'goalCheck: one sentence saying what each student does that proves the goal was reached.',
    'Classroom content is in British English.',
    r.current ? `CURRENT CLASS (JSON): ${JSON.stringify(r.current)}` : '',
    r.request
      ? `THE TEACHER SAYS: ${r.request}\nChange only what they ask for and copy the rest word for word. If they only ask a question, answer it in "reply" and set plan to null. If they change the length of the class, set totalMinutes to the new length.`
      : 'Propose the complete class.',
    '"reply": one or two short sentences for the teacher, in the language the teacher used (English if they said nothing), saying what you propose or changed.',
    'Words such as Person_1 or Contact_1 stand for a real name or contact. Copy them exactly as written.',
    'Return JSON only.',
  ].filter(Boolean).join('\n');
}

const SHARES = [0.125, 0.165, 0.25, 0.335, 0.125];
/** Splits the class time over the five steps in blocks of 5 minutes; "Use it" absorbs the rounding. */
export function splitMinutes(total: number): number[] {
  const m = SHARES.map((x) => Math.max(5, Math.round((total * x) / 5) * 5));
  m[3] = Math.max(1, m[3]! + total - m.reduce((a, b) => a + b, 0));
  return m;
}

/** Validates model output and makes the minutes add up. Returns null when it does not have the expected shape. */
export function readClassPlan(raw: unknown, r: ClassPlanRequest): ClassPlanReply | null {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const reply = typeof d.reply === 'string' ? d.reply.trim().slice(0, 600) : '';
  const asked = Number(d.totalMinutes);
  const totalMinutes = Number.isFinite(asked) && asked >= 20 && asked <= 600 ? Math.round(asked) : r.totalMinutes;
  if (d.plan == null) return reply && r.request ? { reply, plan: null, totalMinutes: r.totalMinutes } : null;
  const p = ClassPlanSchema.safeParse(d.plan);
  if (!p.success) return null;
  const steps = p.data.steps.map((s) => ({ ...s, minutes: Math.max(1, Math.round(s.minutes)) }));
  const diff = totalMinutes - steps.reduce((a, s) => a + s.minutes, 0);
  if (diff && steps[3]!.minutes + diff >= 5) steps[3]!.minutes += diff;
  else if (diff) splitMinutes(totalMinutes).forEach((m, i) => { steps[i]!.minutes = m; });
  return { reply, plan: { ...p.data, steps }, totalMinutes };
}

/** Simulated planner: a fixed template plus a few requests it recognises. Never presented as real AI. */
export function mockClassPlan(r: ClassPlanRequest): ClassPlanReply {
  const m = splitMinutes(r.totalMinutes);
  const steps = [
    ['What do you remember?', 'Write three sentences from the last class with one word missing. Pairs complete them, then compare.'],
    [`Meet ${r.topic}`, `Put two clear examples of ${r.topic} on the board. Ask what is different and when we use each one.`],
    ['Right or wrong?', 'Write eight sentences on the board, half of them wrong. Pairs find and correct the mistakes.'],
    ['Interview a partner', `Students prepare four questions using ${r.topic}, interview a partner and tell the class one thing they learned.`],
    ['Two sentences before you go', `Each student writes two true sentences using ${r.topic}.`],
  ].map(([title, instructions], i) => ({ title: title!, instructions: instructions!, minutes: m[i]! }));
  const base: ClassPlan = r.current ?? { goalCheck: `Each student writes two true sentences using ${r.topic}, without help.`, steps };
  const same = (reply: string): ClassPlanReply => ({ reply: `Simulated AI: ${reply}`, plan: null, totalMinutes: r.totalMinutes });
  if (!r.request) return { reply: 'Simulated AI: here is a class in five steps. Change anything you like.', plan: { goalCheck: `Each student writes two true sentences using ${r.topic}, without help.`, steps }, totalMinutes: r.totalMinutes };
  const next = structuredClone(base);
  const q = r.request.toLowerCase();
  const mins = /(\d{2,3})\s*(?:min|-minute)/.exec(q);
  if (mins && Number(mins[1]) >= 20 && Number(mins[1]) <= 600) {
    const total = Number(mins[1]);
    splitMinutes(total).forEach((x, i) => { next.steps[i]!.minutes = x; });
    return { reply: `Simulated AI: same goal in ${total} minutes.`, plan: next, totalMinutes: total };
  }
  const change = (i: number, title: string, instructions: string, reply: string): ClassPlanReply => {
    next.steps[i] = { ...next.steps[i]!, title, instructions };
    return { reply: `Simulated AI: ${reply}`, plan: next, totalMinutes: r.totalMinutes };
  };
  const last = /last class:\s*([\s\S]+)/i.exec(r.request);
  if (last) return change(0, 'Finish what we left', last[1]!.trim(), 'Start now picks up what was left last time.');
  if (/\beasier\b|mas facil|más fácil/.test(q)) return change(2, 'Choose the right one', 'Write six sentences on the board with two options each. Pairs choose the right one and say why.', 'Practise now gives students options to choose from.');
  if (/\bharder\b|mas dificil|más difícil/.test(q)) return change(2, 'Change the sentence', 'Write six sentences on the board. Pairs rewrite each one as a question and as a negative, then add a reason.', 'Practise now asks students to rewrite sentences.');
  if (/\bshorter\b|mas corta|más corta/.test(q)) {
    const total = Math.max(20, r.totalMinutes - 15);
    if (total === r.totalMinutes) return same('This class is already as short as it can be.');
    splitMinutes(total).forEach((x, i) => { next.steps[i]!.minutes = x; });
    return { reply: `Simulated AI: same goal in ${total} minutes.`, plan: next, totalMinutes: total };
  }
  if (/board|pizarr|copies|copias/.test(q)) {
    next.steps[2] = { ...next.steps[2]!, title: 'Correct it on the board', instructions: 'Write eight sentences on the board, half of them wrong. Teams take turns to come up and correct one.' };
    return { reply: 'Simulated AI: Practise now needs only the board.', plan: next, totalMinutes: r.totalMinutes };
  }
  if (/speak|talk|habl|convers/.test(q)) {
    let moved = 0;
    for (const i of [1, 2]) { const take = Math.min(5, Math.max(0, next.steps[i]!.minutes - 5)); next.steps[i]!.minutes -= take; moved += take; }
    if (!moved) return same('Learn and Practise are already as short as they can be.');
    next.steps[3]!.minutes += moved;
    return { reply: `Simulated AI: I moved ${moved} minutes to Use it, where students speak freely.`, plan: next, totalMinutes: r.totalMinutes };
  }
  if (!r.current) return { reply: 'Simulated AI: here is a class in five steps. Change anything you like.', plan: base, totalMinutes: r.totalMinutes };
  if (/\b(plan|prepare|prepara\w*)\b/.test(q)) return same('This class is ready. Tell me what to change.');
  return same('I only understand a few requests, such as "easier", "shorter", "only the board" or "more speaking". Connect a real AI to ask for anything.');
}
