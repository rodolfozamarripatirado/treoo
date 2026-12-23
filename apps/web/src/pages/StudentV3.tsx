import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtDate, today } from '../api';
import { AssessmentList, type Assessment } from '../components/Assessments';
import { ErrorNote, Loading, useToast } from '../components/ui';
import { useLoad } from '../session';
import { KIND_LABEL, agenda, type CalEvent } from './Calendar';

const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export function MyCalendar() {
  const from = today(); const to = addDays(today(), 56);
  const { data, error, reload } = useLoad(() => api<{ classes: { id: string; scheduledOn: string; startTime: string | null; endTime: string | null; status: string; cancelledReason: string | null; topic: string | null; groupName: string; published: boolean }[]; due: { id: string; dueOn: string; prompt: string }[]; events: CalEvent[] }>(`/portal/calendar?from=${from}&to=${to}`), []);
  const [err, setErr] = useState<string | null>(null);
  const { toast, node } = useToast();
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  const items = [
    ...data.classes.map((c) => ({ date: c.scheduledOn.slice(0, 10), c })),
    // One line for all the tasks of a day: each question is in Tasks.
    ...[...new Set(data.due.map((d) => d.dueOn.slice(0, 10)))].map((date) => ({ date, d: data.due.filter((x) => x.dueOn.slice(0, 10) === date) })),
    ...data.events.map((e) => ({ date: e.startsOn, e })),
  ];
  const toggle = async (e: CalEvent) => {
    setErr(null);
    try { await api(`/portal/events/${e.id}/signup`, { method: e.signedUp ? 'DELETE' : 'POST' }); toast(e.signedUp ? 'You are not going now' : 'You are going'); reload(); }
    catch (x) { setErr((x as Error).message); }
  };
  return (
    <>
      <h1>Calendar</h1>
      <ErrorNote msg={err} />
      {items.length === 0 ? <p className="muted">Nothing coming up.</p> : agenda(items).map(([date, list]) => (
        <section key={date}>
          <h2 className="day-head">{fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long' })}{date === today() ? ' (today)' : ''}</h2>
          <ul className="list">{list.map((it, i) => (
            <li key={i}>
              {'c' in it && it.c && it.c.status === 'cancelled' ? <div className="list-link"><strong>{it.c.groupName}</strong><span className="pill absent">Cancelled</span><span className="muted small">{it.c.cancelledReason}</span></div>
                : 'c' in it && it.c && (it.c.published ? <Link className="list-link" to={`/me/classes/${it.c.id}`}><strong>{it.c.startTime ? `${it.c.startTime.slice(0, 5)} ` : ''}{it.c.groupName}</strong><span className="pill">Class</span><span className="muted small">{it.c.topic}</span></Link>
                : <div className="list-link"><strong>{it.c.startTime ? `${it.c.startTime.slice(0, 5)} ` : ''}{it.c.groupName}</strong><span className="pill">Class</span><span className="muted small">{it.c.topic ?? ''}</span></div>)}
              {'d' in it && it.d && <Link className="list-link" to="/me/tasks"><strong>{it.d.length === 1 ? '1 task' : `${it.d.length} tasks`}</strong><span className="pill draft">Last day</span><span className="muted small">Open my tasks</span></Link>}
              {'e' in it && it.e && (
                <div className="list-link">
                  <strong>{it.e.title}</strong><span className={`pill ${it.e.kind === 'holiday' ? 'absent' : it.e.kind === 'exam' ? 'draft' : 'ready'}`}>{KIND_LABEL[it.e.kind]}</span>
                  <span className="muted small">{[it.e.description?.trim().replace(/\.$/, ''), it.e.endsOn !== it.e.startsOn ? `until ${fmtDate(it.e.endsOn)}` : null, it.e.siteName, it.e.signupOpen && it.e.capacity ? `${Math.max(0, it.e.capacity - it.e.signups)} places left` : null].filter(Boolean).join(', ')}</span>
                  {it.e.signupOpen && <button className={`btn ${it.e.signedUp ? '' : 'primary'}`} style={{ gridColumn: '1 / -1', justifySelf: 'start' }} onClick={() => toggle(it.e!)}>{it.e.signedUp ? 'I can’t go' : 'I want to go'}</button>}
                </div>
              )}
            </li>
          ))}</ul>
        </section>
      ))}
      {node}
    </>
  );
}

interface ReviewItem { assignmentId: string; type: string; prompt: string; options: string[] | null; correctAnswer: unknown; points: number; topic: string | null; answer: unknown; score: number; feedback: string | null }

/** Review Centre: practise again what went wrong. Practice here is self-checked and does not change marks. */
export function ReviewMistakes() {
  const { data, error } = useLoad(() => api<ReviewItem[]>('/portal/review'), []);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  if (!data.length) return <div className="empty"><p>No mistakes to look at. If an answer is not right, it will show here.</p></div>;
  const show = (r: ReviewItem, v: unknown) => r.type === 'single_choice' ? r.options?.[v as number] : r.type === 'true_false' ? (v ? 'True' : 'False') : r.type === 'gap_fill' ? (v as string[][] | string[]).map((x) => (Array.isArray(x) ? x.join(' / ') : x)).join(', ') : String(v ?? '');
  return (
    <div className="stack">
      <p className="muted" style={{ margin: 0 }}>Think of the right answer, then look. This does not change your marks.</p>
      {data.map((r) => (
        <article key={r.assignmentId} className="sheet stack">
          <div className="muted small">{r.topic ?? 'General'}, {r.score} out of {r.points}</div>
          <h3 style={{ margin: 0 }}>{r.prompt}</h3>
          <p style={{ margin: 0 }}>Your answer: <strong>{show(r, r.answer)}</strong></p>
          {open[r.assignmentId] ? (<div className="notice info">{r.correctAnswer != null && <p>Correct answer: <strong>{show(r, r.correctAnswer)}</strong></p>}{r.feedback && <p>Your teacher says: {r.feedback}</p>}{r.correctAnswer == null && !r.feedback && <p>Ask your teacher about this one.</p>}</div>)
            : <button className="btn" style={{ justifySelf: 'start' }} onClick={() => setOpen({ ...open, [r.assignmentId]: true })}>{r.correctAnswer == null ? 'See what my teacher said' : 'Show the answer'}</button>}
        </article>
      ))}
    </div>
  );
}

interface Material { id: string; title: string; source: string | null; text: string | null; hasOriginal: boolean; isImage: boolean; sessionId: string | null; scheduledOn: string | null; topic: string | null; groupName: string }

/** One worksheet: read it here, or keep the original file. */
function Worksheet({ m }: { m: Material }) {
  const [open, setOpen] = useState(false);
  const original = `/api/portal/materials/${m.id}/original`;
  const readable = !!m.text || (m.hasOriginal && m.isImage);
  return (
    <article className="sheet stack">
      <div><strong>{m.title}</strong><div className="muted small">{[m.topic ?? m.groupName, m.scheduledOn && fmtDate(m.scheduledOn), m.source].filter(Boolean).join(', ')}</div></div>
      <div className="sheet-actions">
        {readable && <button className="btn primary" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Open'}<span className="sr-only"> {m.title}</span></button>}
        {m.hasOriginal && <a className="btn" href={`${original}?download=1`} download>Download<span className="sr-only"> {m.title}</span></a>}
      </div>
      {open && m.hasOriginal && m.isImage && <img src={original} alt={`Original of ${m.title}`} style={{ maxWidth: '100%', borderRadius: 8, border: '1px solid var(--rule)' }} />}
      {open && m.text && <div className="source-text">{m.text}</div>}
    </article>
  );
}

export function Library() {
  const { data, error } = useLoad(() => api<Material[]>('/portal/library'), []);
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  if (!data.length) return <div className="empty"><p>No worksheets yet. When your teacher shares one, it appears here.</p></div>;
  return <div className="stack">{data.map((m) => <Worksheet key={`${m.id}-${m.sessionId ?? m.groupName}`} m={m} />)}</div>;
}

/** The worksheets of one class, on the page of that class. */
export function ClassWorksheets({ sessionId }: { sessionId: string }) {
  const { data, error } = useLoad(() => api<Material[]>('/portal/library'), [sessionId]);
  if (error) return <ErrorNote msg={error} />;
  const mine = (data ?? []).filter((m) => m.sessionId === sessionId);
  if (!mine.length) return null;
  return <section className="stack" style={{ marginBottom: 16 }}><h2 style={{ margin: 0 }}>{mine.length === 1 ? 'Worksheet' : 'Worksheets'}</h2>{mine.map((m) => <Worksheet key={m.id} m={m} />)}</section>;
}

export function GoalsAndAssessments() {
  const goals = useLoad(() => api<{ id: string; text: string; targetDate: string | null; doneAt: string | null }[]>('/portal/goals'), []);
  const assessments = useLoad(() => api<Assessment[]>('/assessments/mine'), []);
  const [text, setText] = useState(''); const [date, setDate] = useState('');
  return (
    <>
      <details className="sheet more"><summary className="summary-head">My personal goals</summary><div className="stack">
        {(goals.data ?? []).map((g) => (
          <div key={g.id} className="row" style={{ justifyContent: 'space-between' }}>
            <label className="check"><input type="checkbox" checked={!!g.doneAt} onChange={async () => { await api(`/portal/goals/${g.id}`, { method: 'PUT', body: { done: !g.doneAt } }); goals.reload(); }} />
              <span style={{ textDecoration: g.doneAt ? 'line-through' : undefined }}>{g.text}{g.targetDate && <span className="muted small"> by {fmtDate(g.targetDate)}</span>}</span></label>
            <button className="btn quiet" onClick={async () => { await api(`/portal/goals/${g.id}`, { method: 'DELETE' }); goals.reload(); }}>Remove</button>
          </div>
        ))}
        <div className="row" style={{ alignItems: 'end' }}>
          <label className="field" style={{ flex: 1, minWidth: 200 }}>New goal<input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Watch one film a week in English" /></label>
          <label className="field" style={{ width: 170 }}>By<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <button className="btn" disabled={!text.trim()} onClick={async () => { await api('/portal/goals', { body: { text, targetDate: date || null } }); setText(''); setDate(''); goals.reload(); }}>Add goal</button>
        </div></div>
      </details>
      <details className="sheet more"><summary className="summary-head">My tests</summary>
      <p className="muted small">The levels (A1 to C2) are what your school thinks. They are not an official certificate.</p>
      {assessments.data ? <AssessmentList items={assessments.data} /> : <Loading />}
      </details>
    </>
  );
}
