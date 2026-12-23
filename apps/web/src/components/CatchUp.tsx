import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtDate } from '../api';
import { useLoad } from '../session';
import { ErrorNote, Loading } from './ui';

interface Step { topicId: string; title: string; objective: string | null; dueOn: string; doneOn: string | null; sessionId: string | null }
interface Plan { groupId: string; groupName: string; note: string | null; items: Step[] }

/** One card on the student's start page while there is something to catch up on. */
export function CatchUp() {
  const { data } = useLoad(() => api<{ plans: Plan[] }>('/portal/catch-up'), []);
  const steps = data?.plans.flatMap((p) => p.items) ?? [];
  const next = steps.find((x) => !x.doneOn);
  if (!next) return null;
  return <div className="next"><span><b>Catch up</b><span>{next.title}, by {fmtDate(next.dueOn, { day: 'numeric', month: 'short' })}</span></span><Link className="go-s" to="/me/catch-up">Go</Link></div>;
}

/** The student's plan: one step open at a time, the rest in sight. */
export function MyCatchUp() {
  const { data, error, setData } = useLoad(() => api<{ plans: Plan[] }>('/portal/catch-up'), []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  const all = data.plans.flatMap((p) => p.items), done = all.filter((x) => x.doneOn).length;
  const next = all.find((x) => !x.doneOn);
  const mark = async (topicId: string) => {
    setBusy(true); setErr(null);
    try { await api(`/portal/catch-up/${topicId}`, { method: 'PUT', body: { done: true } }); setData(await api<{ plans: Plan[] }>('/portal/catch-up')); window.scrollTo(0, 0); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (!all.length) return <div className="empty"><p>You have nothing to catch up on.</p><Link className="btn primary" to="/me">Home</Link></div>;
  return (
    <div className="phone">
      <h1>{next ? `Step ${done + 1} of ${all.length}` : 'You’re all caught up!'}</h1>
      {next && data.plans.map((p) => p.note && <p key={p.groupId}>{p.note}</p>)}
      <ErrorNote msg={err} />
      {next ? (
        <section className="stack">
          <h2 style={{ margin: 0 }}>{next.title}</h2>
          {next.objective && <p style={{ margin: 0 }}>{next.objective}</p>}
          <p className="muted" style={{ margin: 0 }}>Finish it by {fmtDate(next.dueOn)}.</p>
          {next.sessionId && <Link className="btn wide" to={`/me/classes/${next.sessionId}`}>Read the class</Link>}
          <Link className="btn primary wide" to={`/me/practice?topic=${encodeURIComponent(next.title)}`}>Practise it</Link>
          <button className="btn quiet wide" disabled={busy} onClick={() => mark(next.topicId)}>{busy ? 'Saving…' : 'I’ve done this step'}</button>
        </section>
      ) : <Link className="btn primary wide" to="/me">Home</Link>}
      {all.length > 1 && <ol className="catch-steps">{all.map((x) => <li key={x.topicId} className={x.doneOn ? 'done' : x === next ? 'now' : ''}><span>{x.title}</span><small>{x.doneOn ? 'Done' : fmtDate(x.dueOn, { day: 'numeric', month: 'short' })}</small></li>)}</ol>}
    </div>
  );
}
