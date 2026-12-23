import { randomInt } from 'node:crypto';

/** "None of the above" or "Both A and B" only make sense where they were written. */
const TIED = /\b(?:of|the) (?:the )?(?:above|below)\b|^(?:all|none|both|neither|either)\b.*\b(?:of (?:these|them)|\(?[A-F]\)? (?:and|or|nor) \(?[A-F]\)?(?!\w))/i;
const LETTER = /^\(?[A-F][).:]\s+/i;

/** Puts the options of a question in a random order, because an AI tends to write the right one first. */
export function mixOptions(options: string[], answer: number, random: (max: number) => number = randomInt): { options: string[]; answer: number } {
  if (options.some((o) => TIED.test(o.trim()))) return { options, answer };
  // "A) went" would keep its old letter in a new place.
  const lettered = options.every((o) => LETTER.test(o));
  const mixed = options.map((o, i) => ({ text: lettered ? o.replace(LETTER, '') : o, right: i === answer }));
  for (let i = mixed.length - 1; i > 0; i--) { const j = random(i + 1); [mixed[i], mixed[j]] = [mixed[j]!, mixed[i]!]; }
  return { options: mixed.map((m) => m.text), answer: mixed.findIndex((m) => m.right) };
}
