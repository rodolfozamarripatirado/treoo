import type { Att } from './Roll';

export interface ClassGoal { goal: { topicId: string; title: string; objective: string | null; check: string | null } | null; students: { id: string; displayName: string; state: 'reached' | 'practising' | 'not_started' }[] }

export const cameIn = (g: ClassGoal, roll: Record<string, Att | null>) => g.students.filter((s) => roll[s.id] === 'present' || roll[s.id] === 'late');

/** Optional: who can already do what the class was for. Nothing is saved unless the teacher marks somebody. */
export function GoalCheck({ data, roll, value, touched, onChange }: { data: ClassGoal; roll: Record<string, Att | null>; value: Record<string, boolean>; touched: boolean; onChange: (v: Record<string, boolean>) => void }) {
  const here = cameIn(data, roll);
  if (!data.goal || !here.length) return null;
  const all = here.every((s) => value[s.id]);
  return (
    <section className="goal-check">
      <h2>Who can do it now?</h2>
      <p>{data.goal.objective ?? data.goal.title}</p>
      {data.goal.check && <p className="muted small">{data.goal.check}</p>}
      <div className="chips">
        {here.map((s) => <button key={s.id} type="button" className="btn got" aria-pressed={!!value[s.id]} onClick={() => onChange({ ...value, [s.id]: !value[s.id] })}>{value[s.id] && <span aria-hidden="true">✓ </span>}{s.displayName}</button>)}
      </div>
      {here.length > 1 && !all && <button type="button" className="btn quiet" onClick={() => onChange({ ...value, ...Object.fromEntries(here.map((s) => [s.id, true])) })}>Everyone can</button>}
      <p className="muted small">{touched ? (all ? 'Your students see this in their progress.' : 'The others are saved as still practising. Your students see this in their progress.') : 'Optional. Tap the names of those who showed it.'}</p>
    </section>
  );
}
