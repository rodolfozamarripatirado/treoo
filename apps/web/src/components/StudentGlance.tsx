import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtDate } from '../api';
import { useLoad } from '../session';
import type { CatchUpGroup } from '../pages/CatchUpPlan';
import type { Course } from '../pages/StudentGoals';
import type { Profile } from '../pages/StudentProfile';
import { ErrorNote } from './ui';

/** What matters most about a student right now: one fact, one thing to do. */
function glance(p: Profile): { fact: string; to?: string; action?: string } {
  const name = p.student.displayName.split(' ')[0]!;
  const taken = p.attendance.filter((a) => a.status).slice(0, 6);
  const missed = taken.filter((a) => a.status === 'absent').length;
  const waiting = p.topics.reduce((s, t) => s + t.pendingReview, 0);
  const plan = (topic: string) => `/plan?${new URLSearchParams({ ...(p.groups[0] ? { group: p.groups[0].id } : {}), about: topic })}`;
  const weak = [...p.topics].filter((t) => t.avgScore != null && t.avgScore < 60).sort((a, b) => a.avgScore! - b.avgScore!)[0];
  const skill = [...p.practice.ranking].filter((r) => r.attempts >= 5 && r.accuracyPct < 60).sort((a, b) => a.accuracyPct - b.accuracyPct)[0];
  if (missed >= 2) return { fact: `${name} missed ${missed} of the last ${taken.length} classes.` };
  if (weak) return { fact: `${name} finds ${weak.topic} hard.`, to: plan(weak.topic), action: 'Plan a class on it' };
  if (skill) return { fact: `${name} needs practice with ${skill.skill}.`, to: plan(skill.skill), action: 'Plan a class on it' };
  if (waiting) return { fact: `${name} is waiting for your mark.`, to: '/mark', action: 'Mark' };
  if (!taken.length && !p.topics.length && !p.practice.answered) return { fact: `Nothing recorded for ${name} yet.` };
  return { fact: `${name} is doing fine.` };
}

/** Whether the student is practising at home, in a few words. */
export const practising = (r: Profile['practice']['rhythm']) => !r.lastOn ? 'Not started yet'
  : r.weekDays ? `${r.weekDays} ${r.weekDays === 1 ? 'day' : 'days'} this week${r.streak > 1 ? `, ${r.streak} in a row` : ''}`
  : `Not yet this week, last on ${fmtDate(r.lastOn)}`;

/** Real progress: the goals of the course a teacher confirmed. Absent when the group has no goals. */
export function GoalLine({ studentId }: { studentId: string }) {
  const goals = useLoad(() => api<{ courses: Course[] }>(`/outcomes/student/${studentId}`), [studentId]);
  const courses = goals.data?.courses.filter((c) => c.total > 0) ?? [];
  return courses.map((c) => (
    <Link key={c.groupId} className="goal-line" to={`/students/${studentId}/goals`}>
      <span><strong>{c.reached} of {c.total}</strong> course goals reached{courses.length > 1 ? `, ${c.groupName}` : ''}</span>
      <span className="goal-steps" aria-hidden="true">{c.goals.map((x) => <i key={x.id} className={x.state} />)}</span>
    </Link>
  ));
}

const loadCatchUp = (id: string) => () => api<{ groups: CatchUpGroup[] }>(`/catch-up/${id}`);
const missedOf = (groups: CatchUpGroup[] | undefined) => (groups ?? []).filter((g) => !g.plan).reduce((n, g) => n + g.missed.length, 0);

/** The way into the catch-up plan. Absent when there is nothing to catch up on. */
export function CatchUpLine({ groups, studentId }: { groups: CatchUpGroup[] | undefined; studentId: string }) {
  const steps = (groups ?? []).flatMap((g) => g.plan?.items ?? []), missed = missedOf(groups);
  if (!steps.length && !missed) return null;
  return <p className="catch-line"><Link to={`/students/${studentId}/catch-up`}>{steps.length ? `Catch-up plan: ${steps.filter((x) => x.doneOn).length} of ${steps.length} done` : `Missed ${missed === 1 ? 'a topic' : `${missed} topics`}. Make a catch-up plan`}</Link></p>;
}
export const useCatchUp = (studentId: string) => useLoad(loadCatchUp(studentId), [studentId]).data?.groups;

export function StudentGlance({ p, onAll, onChange }: { p: Profile; onAll: () => void; onChange: () => void }) {
  const catchUp = useCatchUp(p.student.id);
  const missed = missedOf(catchUp), first = p.student.displayName.split(' ')[0]!;
  const usual = glance(p);
  // Several missed topics come first: the next classes build on them.
  const g = missed >= 2 ? { fact: catchUp!.some((x) => x.isNew && x.missed.length) ? `${first} is new and has ${missed} topics to catch up on.` : `${first} missed ${missed} topics.`, to: `/students/${p.student.id}/catch-up`, action: 'Make a catch-up plan' } : usual;
  const [note, setNote] = useState<string | null>(usual.to ? null : '');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const taken = p.attendance.filter((a) => a.status);
  const came = taken.filter((a) => a.status === 'present' || a.status === 'late').length;
  const scored = p.topics.filter((t) => t.avgScore != null).sort((a, b) => b.avgScore! - a.avgScore!);
  const best = scored[0], worst = scored.length > 1 ? scored[scored.length - 1] : undefined;
  const save = async () => {
    setBusy(true); setErr(null);
    try { await api(`/students/${p.student.id}/notes`, { body: { body: note } }); setNote(null); onChange(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="phone">
      <p className="muted" style={{ margin: 0 }}>{p.student.displayName}{p.groups[0] ? `, ${p.groups[0].name}` : ''}</p>
      <h1>{g.fact}</h1>
      {g.to && <Link className="btn primary wide" to={g.to}>{g.action}</Link>}
      {missed < 2 && <CatchUpLine groups={catchUp} studentId={p.student.id} />}
      <GoalLine studentId={p.student.id} />
      <dl className="facts">
        {taken.length > 0 && <div><dt>Classes</dt><dd>Came to {came} of {taken.length}</dd></div>}
        {best && <div><dt>Best at</dt><dd>{best.topic}, {best.avgScore}%</dd></div>}
        {worst && <div><dt>Hardest</dt><dd>{worst.topic}, {worst.avgScore}%</dd></div>}
        <div><dt>Practising</dt><dd>{practising(p.practice.rhythm)}</dd></div>
        {p.practice.accuracyPct != null && <div><dt>Practice at home</dt><dd>{p.practice.answered} answers, {p.practice.accuracyPct}% right</dd></div>}
        {p.notes[0] && <div><dt>Last note</dt><dd>{p.notes[0].body}</dd></div>}
      </dl>
      <div className="stack">
        <ErrorNote msg={err} />
        {note === null ? <button className="btn wide" onClick={() => setNote('')}>Write a note</button> : (
          <>
            <label className="field">Private note<span className="hint">Only teachers and admins see it.</span><textarea rows={2} maxLength={3000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
            <button className={`btn wide ${g.to ? '' : 'primary'}`} disabled={busy || !note.trim()} onClick={save}>Save note</button>
          </>
        )}
        <button className="btn quiet wide" onClick={onAll}>See everything</button>
      </div>
    </div>
  );
}
