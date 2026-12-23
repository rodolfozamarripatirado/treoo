import { describe, expect, it } from 'vitest';
import { keepCorrect } from '../src/ai/answer-check.js';
import { createMockAdapter, type AiAdapter } from '../src/ai/adapter.js';
import { mixOptions } from '../src/lib/mix-options.js';

describe('order of the options', () => {
  it('puts the right answer in every place about as often, and never loses it', () => {
    const options = ['went', 'goed', 'gone', 'going'], places = [0, 0, 0, 0];
    for (let i = 0; i < 4000; i++) {
      const m = mixOptions(options, 0);
      expect(m.options[m.answer]).toBe('went');
      expect([...m.options].sort()).toEqual([...options].sort());
      places[m.answer]!++;
    }
    for (const n of places) expect(n).toBeGreaterThan(800);
    expect(options).toEqual(['went', 'goed', 'gone', 'going']);
  });

  it('takes away old letters and leaves options that name their place where they are', () => {
    const m = mixOptions(['A) went', 'B) goed'], 0, () => 0);
    expect(m).toEqual({ options: ['goed', 'went'], answer: 1 });
    for (const last of ['None of the above', 'All of the above', 'Both A and B', 'All of these']) expect(mixOptions(['x', 'y', last], 2, () => 0)).toEqual({ options: ['x', 'y', last], answer: 2 });
    for (const word of ['above', 'none', 'both', 'all']) expect(mixOptions([word, 'x'], 0, () => 0).options, word).toEqual(['x', word]);
  });
});

describe('only one possible answer', () => {
  const ask = async (prompt: string, options: string[], right: number[]) => {
    let sent = '';
    const ai: AiAdapter = { ...createMockAdapter(), runTask: async (t) => { if (t.name !== 'answer_check') return { origin: 'api', result: t.mock() }; sent = t.prompt; return { origin: 'api', result: t.schema.parse({ checks: [{ id: 0, right }] }) }; } };
    const kept = await keepCorrect(ai, [{ prompt, options }], (x) => ({ type: 'single_choice', ...x, answer: 0 }), (x) => x);
    return { kept: kept.length, sent };
  };

  it('checks each finished sentence alone and drops the question when two are right', async () => {
    const options = ['will be', 'is being', 'has'];
    const two = await ask('The rubbish ___ collected on Monday.', options, [0, 1]);
    expect(two.kept).toBe(0);
    expect(two.sent).toContain(JSON.stringify(options.map((o) => `The rubbish ${o} collected on Monday.`)));
    expect((await ask('The rubbish ___ collected on Monday.', options, [0])).kept).toBe(1);
  });

  it('keeps other questions as they are written', async () => {
    expect((await ask('Which sentence is correct?', ['I went.', 'I goed.'], [0])).sent).toContain('"question":"Which sentence is correct?","options":["I went.","I goed."]');
    expect((await ask('___ she ___ it?', ['Did / see', 'Did / saw'], [0])).sent).toContain('"options":["Did / see","Did / saw"]');
    expect((await ask('I go to ___ school.', ['-', 'the'], [0])).sent).toContain('"I go to school."');
  });
});
