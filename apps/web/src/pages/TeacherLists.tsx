import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtDate } from '../api';
import { Treo, TreoSays } from '../components/Treo';
import { AiPill, ErrorNote, Loading } from '../components/ui';
import { lastGroup, useLoad, useMyGroups } from '../session';
import type { Dash } from './Today';

interface Waiting { id: string; studentId: string; studentName: string; groupName: string; prompt: string; type: string; answer: unknown; points: number; createdAt: string }

/** Marking one answer at a time. Treoo suggests a mark and a comment; the student sees them only once the teacher saves. */
export function MarkList() {
  const { data, error } = useLoad(() => api<{ items: Waiting[] }>('/assistant/marking'), []);
  const dash = useLoad(() => api<Dash>('/dashboard'), []);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [marked, setMarked] = useState<string[]>([]);
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  const left = data.items.filter((x) => !marked.includes(x.id));
  const now = left.find((x) => !skipped.includes(x.id));
  if (now) return <MarkOne key={now.id} item={now} count={left.length} onSaved={() => { setMarked([...marked, now.id]); window.scrollTo(0, 0); }} onSkip={() => setSkipped([...skipped, now.id])} />;
  return (
    <div className="phone">
      <TreoSays mood={!left.length && marked.length ? 'cheer' : 'rest'}>{left.length ? `${left.length} left for later.` : marked.length ? 'All marked. Nice work!' : 'Nothing to mark.'}</TreoSays>
      {left.length > 0 && <button className="btn primary wide" onClick={() => setSkipped([])}>Go back to them</button>}
      {!!dash.data?.toPublish.length && (
        <section>
          <h2>Not shared with students yet</h2>
          <ul className="list">{dash.data.toPublish.map((s) => (
            <li key={s.id}><Link className="list-link" to={`/classes/${s.id}`}><strong>{fmtDate(s.scheduledOn)}</strong><span /><span className="muted small">{[s.groupName, s.topic].filter(Boolean).join(', ')}</span></Link></li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}

function MarkOne({ item, count, onSaved, onSkip }: { item: Waiting; count: number; onSaved: () => void; onSkip: () => void }) {
  const tip = useLoad(() => api<{ score: number; comment: string; origin: string }>(`/assistant/marking/${item.id}`, { method: 'POST' }), [item.id]);
  const [score, setScore] = useState<number | null>(null);
  const [comment, setComment] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const waiting = !tip.data && !tip.error;
  const points = score ?? tip.data?.score ?? null;
  const text = comment ?? tip.data?.comment ?? '';
  const by = item.points <= 5 ? 0.5 : 1;
  const step = (d: number) => setScore(Math.min(item.points, Math.max(0, (points ?? 0) + d)));
  const save = async () => {
    setBusy(true); setErr(null);
    try { await api(`/attempts/${item.id}/review`, { method: 'PUT', body: { teacherScore: points, feedback: text.trim() || null } }); onSaved(); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <div className="phone">
      <div className="treo-line"><p className="muted" style={{ margin: 0 }}>{count === 1 ? 'Last one' : `${count} to mark`}</p><Treo mood={waiting ? 'think' : tip.error ? 'oops' : 'tell'} /></div>
      <h1>{item.studentName}</h1>
      <p>{item.prompt}</p>
      <blockquote className="answer">{typeof item.answer === 'string' ? item.answer : JSON.stringify(item.answer)}</blockquote>
      <div className="score" role="group" aria-label="Mark">
        <button className="btn" aria-label="Lower" disabled={points === 0} onClick={() => step(-by)}>−</button>
        <span aria-live="polite"><b>{points ?? (waiting ? '…' : '–')}</b> of {item.points}</span>
        <button className="btn" aria-label="Higher" disabled={points === item.points} onClick={() => step(by)}>+</button>
      </div>
      <div className="stack">
        <label className="field">Comment for {item.studentName.split(' ')[0]}<textarea rows={3} maxLength={3000} value={text} placeholder={waiting ? 'Reading the answer…' : ''} onChange={(e) => setComment(e.target.value)} /></label>
        {tip.data && <AiPill origin={tip.data.origin} />}
        {tip.error && <p className="muted small" style={{ margin: 0 }}>{tip.error}</p>}
        <ErrorNote msg={err} />
        <button className="btn primary wide" disabled={busy || points == null} onClick={save}>{busy ? 'Saving…' : 'Save mark'}</button>
        <button className="btn quiet wide" disabled={busy} onClick={onSkip}>Later</button>
      </div>
    </div>
  );
}

interface StudentRow { id: string; displayName: string; present: number; late: number; absent: number; excused: number; avgScore: number | null }

/** One group at a time, with the students who may need attention first. */
export function StudentList() {
  const groups = useMyGroups();
  const dash = useLoad(() => api<Dash>('/dashboard'), []);
  const [picked, setPicked] = useState(lastGroup.get);
  const groupId = (groups.data?.find((g) => g.id === picked) ?? groups.data?.[0])?.id ?? '';
  const list = useLoad(() => (groupId ? api<{ students: StudentRow[] }>(`/progress/group?groupId=${groupId}`) : Promise.resolve({ students: [] })), [groupId]);
  const goals = useLoad(() => (groupId ? api<{ total: number; reached: Record<string, number> }>(`/outcomes/group/${groupId}`) : Promise.resolve(null)), [groupId]);
  const reasons = new Map((dash.data?.attention ?? []).map((a) => [a.id, a.reasons]));
  const rows = [...(list.data?.students ?? [])].sort((a, b) => Number(reasons.has(b.id)) - Number(reasons.has(a.id)));
  const err = groups.error ?? list.error;
  return (
    <div className="phone">
      <h1>Students</h1>
      <ErrorNote msg={err} />
      {(groups.data?.length ?? 0) > 1 && <label className="field">Group<select value={groupId} onChange={(e) => { setPicked(e.target.value); lastGroup.set(e.target.value); }}>{groups.data!.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
      {!err && (!groups.data || !list.data) ? <Loading /> : rows.length === 0 ? !err && <div className="empty"><p>{groups.data?.length ? 'No students in this group yet.' : 'You have no groups yet. Your academy administrator can assign you one.'}</p></div> : (
        <ul className="list">{rows.map((s) => {
          const came = s.present + s.late, all = came + s.absent;
          return (
            <li key={s.id}><Link className="list-link" to={`/students/${s.id}`}>
              <strong>{s.displayName}</strong>{reasons.has(s.id) ? <span className="pill late">Look closer</span> : <span />}
              <span className="muted small">{reasons.get(s.id)?.join('; ') ?? [all ? `Came to ${came} of ${all} classes` : 'No attendance yet', goals.data?.total ? `${goals.data.reached[s.id] ?? 0} of ${goals.data.total} goals` : s.avgScore == null ? 'no marked tasks' : `tasks ${s.avgScore}%`].join(', ')}</span>
            </Link></li>
          );
        })}</ul>
      )}
      {rows.length > 0 && <Link className="btn quiet wide" style={{ marginTop: 14 }} to={`/report?group=${groupId}`}>School report for this group</Link>}
    </div>
  );
}
