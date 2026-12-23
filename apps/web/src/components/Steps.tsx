import { type Activity } from '../api';

/** The five steps every class follows. Must match CLASS_STEPS in apps/api/src/ai/class-plan.ts. */
export const CLASS_STEPS = ['Start', 'Learn', 'Practise', 'Use it', 'Check'] as const;

export const isFiveSteps = (acts: Pick<Activity, 'kind'>[]) =>
  acts.length === CLASS_STEPS.length && acts.every((a, i) => a.kind === CLASS_STEPS[i]);

/** The class as a staircase drawn to scale: each step is one activity, as wide as its share of the class. */
export function Stairway({ activities, minutes, label }: { activities: Pick<Activity, 'durationMinutes'>[]; minutes: number | null; label: string }) {
  const known = activities.reduce((s, a) => s + (a.durationMinutes ?? 0), 0);
  const whole = Math.max(minutes ?? 0, known, 1);
  const n = activities.length;
  let at = 0;
  const y = (i: number) => 52 - (i / Math.max(n, 1)) * 44;
  const steps = activities.map((a, i) => { const from = at; at += ((a.durationMinutes ?? 0) / whole) * 320; return `M${from} ${y(i)}H${at}V${y(i + 1)}`; });
  return (
    <svg className="stairway" viewBox="0 0 320 60" preserveAspectRatio="none" role="img" aria-label={label}>
      <path d={steps.join('')} />
      {at < 319 && <path className="open" d={`M${at} ${y(n)}H320`} />}
    </svg>
  );
}
