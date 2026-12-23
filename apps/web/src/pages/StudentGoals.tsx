import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, fmtDate } from '../api';
import { ErrorNote, Loading } from '../components/ui';
import { useLoad } from '../session';
import type { Profile } from './StudentProfile';

type State = 'reached' | 'practising' | 'not_started';
interface Goal { id: string; title: string; objective: string | null; state: State; reachedOn: string | null; evidence: string | null }
export interface Course { groupId: string; groupName: string; level: string | null; total: number; reached: number; practising: number; notStarted: number; goals: Goal[] }
const LABEL: Record<State, string> = { reached: 'Reached', practising: 'Practising', not_started: 'Not yet' };
const TONE: Record<State, string> = { reached: 'present', practising: 'late', not_started: 'none' };

/** Every goal of the course for one student. Changing one always asks how the teacher knows. */
export function StudentGoals() {
  const { id = '' } = useParams();
  const profile = useLoad(() => api<Profile>(`/students/${id}`), [id]);
  const { data, error, setData } = useLoad(() => api<{ courses: Course[] }>(`/outcomes/student/${id}`), [id]);
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  const courses = data.courses.filter((c) => c.total > 0);
  return (
    <div className="phone">
      <Link className="back" to={`/students/${id}`}>{profile.data?.student.displayName ?? 'Student'}</Link>
      {courses.length === 0 && <div className="empty"><p>This group has no course goals yet. Your academy adds them in Curriculum.</p></div>}
      {courses.map((c) => (
        <section key={c.groupId}>
          <h1>{c.reached} of {c.total} goals reached</h1>
          <p className="muted">{c.groupName}</p>
          <ul className="roll-list calm">{c.goals.map((g) => <GoalRow key={g.id} g={g} onSave={async (state, evidence) => {
            const r = await api<{ courses: Course[] }>(`/outcomes/student/${id}`, { method: 'PUT', body: { groupId: c.groupId, topicId: g.id, state, evidence } });
            setData({ courses: data.courses.map((x) => r.courses.find((y) => y.groupId === x.groupId) ?? x) });
          }} />)}</ul>
        </section>
      ))}
    </div>
  );
}

function GoalRow({ g, onSave }: { g: Goal; onSave: (state: State, evidence: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>(g.state === 'reached' ? 'practising' : 'reached');
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => { setBusy(true); setErr(null); try { await onSave(state, why.trim()); setOpen(false); setWhy(''); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => { setOpen(!open); setState(g.state === 'reached' ? 'practising' : 'reached'); }}>
        <span>{g.title}{g.evidence && <small>{g.reachedOn ? `${fmtDate(g.reachedOn, { day: 'numeric', month: 'short' })}. ` : ''}{g.evidence}</small>}</span>
        <span className={`att ${TONE[g.state]}`}>{LABEL[g.state]}</span>
      </button>
      {open && (
        <div className="stack goal-edit">
          {g.objective && <p style={{ margin: 0 }}>{g.objective}</p>}
          <div className="chips" role="group" aria-label="Change to">{(['reached', 'practising', 'not_started'] as const).filter((s) => s !== g.state).map((s) => <button key={s} type="button" className="btn got" aria-pressed={state === s} onClick={() => setState(s)}>{LABEL[s]}</button>)}</div>
          <label className="field">How do you know?<span className="hint">The student can read this.</span><textarea rows={2} maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
          <ErrorNote msg={err} />
          <button className="btn primary wide" disabled={busy || !why.trim()} onClick={save}>{busy ? 'Saving…' : 'Save goal'}</button>
        </div>
      )}
    </li>
  );
}
