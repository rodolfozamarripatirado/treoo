import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, fmtDate, today } from '../api';
import { ErrorNote, Loading } from '../components/ui';
import { useLoad } from '../session';
import type { Profile } from './StudentProfile';

interface Topic { id: string; title: string; objective: string | null }
export interface CatchUpGroup {
  groupId: string; groupName: string; isNew: boolean; missed: Topic[];
  plan: { note: string | null; items: { topicId: string; title: string; objective: string | null; dueOn: string; doneOn: string | null }[] } | null;
}
const short = (d: string) => fmtDate(d, { day: 'numeric', month: 'short' });

/** For a student who joined late or missed classes: the missed topics are already found; the teacher sets the pace and sends it. */
export function CatchUpPlan() {
  const { id = '' } = useParams();
  const profile = useLoad(() => api<Profile>(`/students/${id}`), [id]);
  const { data, error, setData } = useLoad(() => api<{ groups: CatchUpGroup[] }>(`/catch-up/${id}`), [id]);
  const err = error ?? profile.error;
  if (err) return <ErrorNote msg={err} />;
  if (!data || !profile.data) return <Loading />;
  const name = profile.data.student.displayName.split(' ')[0]!;
  const useful = data.groups.filter((g) => g.plan || g.missed.length);
  return (
    <div className="phone">
      <Link className="back" to={`/students/${id}`}>{profile.data.student.displayName}</Link>
      {!useful.length && <div className="empty"><p>{name} has not missed any topic of the course.</p></div>}
      {useful.map((g) => <PlanForGroup key={g.groupId} studentId={id} name={name} g={g} many={useful.length > 1} onChange={(n) => setData({ groups: data.groups.map((x) => (x.groupId === n.groupId ? n : x)) })} />)}
    </div>
  );
}

function PlanForGroup({ studentId, name, g, many, onChange }: { studentId: string; name: string; g: CatchUpGroup; many: boolean; onChange: (g: CatchUpGroup) => void }) {
  const [editing, setEditing] = useState(!g.plan);
  // Topics already in the plan stay in the list even if the student has caught up on them since.
  const topics: Topic[] = [...(g.plan?.items.map((x) => ({ id: x.topicId, title: x.title, objective: x.objective })) ?? []), ...g.missed.filter((t) => !g.plan?.items.some((x) => x.topicId === t.id))];
  const [picked, setPicked] = useState<string[]>(() => (g.plan ? g.plan.items.map((x) => x.topicId) : topics.map((t) => t.id)));
  const [perWeek, setPerWeek] = useState(1);
  const [note, setNote] = useState(g.plan?.note ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<CatchUpGroup>, then: boolean) => { setBusy(true); setErr(null); try { onChange(await fn()); setEditing(then); window.scrollTo(0, 0); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const end = new Date(`${today()}T12:00:00Z`); end.setUTCDate(end.getUTCDate() + 7 * Math.ceil(picked.length / perWeek));

  if (!editing && g.plan) {
    const done = g.plan.items.filter((x) => x.doneOn).length;
    return (
      <section>
        <h1>{done === g.plan.items.length ? `${name} is caught up` : done ? `${done} of ${g.plan.items.length} done` : `${name} has the plan`}</h1>
        {many && <p className="muted">{g.groupName}</p>}
        <p>It’s on {name}’s start page.</p>
        <ol className="catch-steps">{g.plan.items.map((x) => <li key={x.topicId} className={x.doneOn ? 'done' : ''}><span>{x.title}</span><small>{x.doneOn ? `Done ${short(x.doneOn)}` : `By ${short(x.dueOn)}`}</small></li>)}</ol>
        <ErrorNote msg={err} />
        <div className="stack">
          <button className="btn wide" onClick={() => setEditing(true)}>Change the plan</button>
          <button className="btn quiet wide" disabled={busy} onClick={() => run(async () => { const n = await api<CatchUpGroup>(`/catch-up/${studentId}?groupId=${g.groupId}`, { method: 'DELETE' }); setPicked(n.missed.map((t) => t.id)); return n; }, true)}>Stop the plan</button>
        </div>
      </section>
    );
  }
  return (
    <section>
      <h1>{g.isNew ? `${name} is new` : `${name} missed ${topics.length === 1 ? 'a topic' : `${topics.length} topics`}`}</h1>
      <p>{many ? `${g.groupName}. ` : ''}{topics.length === 1 ? 'This is what the group already did.' : 'These are the topics the group already did. Tap one to leave it out.'}</p>
      <ul className="roll-list calm">{topics.map((t) => {
        const on = picked.includes(t.id);
        return <li key={t.id}><button type="button" role="switch" aria-checked={on} onClick={() => setPicked(on ? picked.filter((x) => x !== t.id) : [...picked, t.id])}><span>{t.title}{t.objective && <small>{t.objective}</small>}</span><span className={`att ${on ? 'present' : 'none'}`}>{on ? 'In the plan' : 'Left out'}</span></button></li>;
      })}</ul>
      <div className="stack">
        {topics.length > 1 && <div className="chips" role="group" aria-label="Topics each week">{[1, 2, 3].map((n) => <button key={n} type="button" className="btn got" aria-pressed={n === perWeek} onClick={() => setPerWeek(n)}>{n} a week</button>)}</div>}
        {picked.length > 0 && <p style={{ margin: 0 }}>Caught up by <strong>{short(end.toISOString())}</strong>.</p>}
        <label className="field">Message for {name} (optional)<textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <ErrorNote msg={err} />
        <button className="btn primary wide" disabled={busy || !picked.length} onClick={() => run(() => api<CatchUpGroup>(`/catch-up/${studentId}`, { method: 'PUT', body: { groupId: g.groupId, topicIds: picked, perWeek, note: note.trim() || null } }), false)}>{busy ? 'Sending…' : `Send the plan to ${name}`}</button>
        {g.plan && <button className="btn quiet wide" onClick={() => setEditing(false)}>Keep it as it is</button>}
      </div>
    </section>
  );
}
