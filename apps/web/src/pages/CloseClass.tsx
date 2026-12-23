import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api, today } from '../api';
import { Roll, rollRecords, startRoll, type Att } from '../components/Roll';
import { TreoSays } from '../components/Treo';
import { SendPractice } from '../components/SendPractice';
import { GoalCheck, cameIn, type ClassGoal } from '../components/GoalCheck';
import { boardPng, type BoardItem } from '../components/Board';
import type { TeacherLive } from '../components/useLive';
import { AiPill, ErrorNote, Loading } from '../components/ui';
import { lastGroup, useLoad } from '../session';
import { forgetPlace, type ClassInfo } from './Teach';

interface Draft { attendance: Record<string, Att>; unknown: string[]; notes: string; forStudents: string; nextTime: string; gotIt: string[]; notYet: string[]; origin: string }
const NEXT = 'Next time: ';
/** Private notes end with a "Next time" line; Prepare offers it when planning the following class. */
export const splitNotes = (all: string | null) => { const t = all ?? '', i = t.lastIndexOf(NEXT); return i < 0 ? { notes: t, next: '' } : { notes: t.slice(0, i).trim(), next: t.slice(i + NEXT.length).trim() }; };

/** After class: say how it went, check what Treoo wrote down, save. */
export function CloseClass() {
  const { id = '' } = useParams();
  const { data, error } = useLoad(() => api<ClassInfo>(`/sessions/${id}`), [id]);
  // The goal is a help, not a requirement: without it the class still closes.
  const goal = useLoad(() => api<ClassGoal>(`/outcomes/session/${id}`).catch((): ClassGoal => ({ goal: null, students: [] })), [id]);
  const live = useLoad(() => api<TeacherLive | null>(`/live/${id}`).catch(() => null), [id]);
  if (error) return <ErrorNote msg={error} />;
  if (!data || !goal.data) return <Loading />;
  return <CloseForm key={id} s={data} goal={goal.data} drawn={data.hasBoard ? [] : live.data?.board.items ?? []} />;
}

function CloseForm({ s, goal, drawn }: { s: ClassInfo; goal: ClassGoal; drawn: BoardItem[] }) {
  const [keepBoard, setKeepBoard] = useState(true);
  const carried = (useLocation().state as { ask?: string } | null)?.ask ?? '';
  const old = splitNotes(s.privateNotes);
  const written = !!(s.privateNotes || s.sharedNotes);
  const [text, setText] = useState(carried);
  const [stage, setStage] = useState<'ask' | 'check' | 'done'>(written && !carried ? 'check' : 'ask');
  const [roll, setRoll] = useState(() => startRoll(s.roster));
  const [f, setF] = useState({ notes: old.notes, forStudents: s.sharedNotes ?? '', nextTime: old.next });
  const [got, setGot] = useState<Record<string, boolean>>(() => Object.fromEntries(goal.students.map((x) => [x.id, x.state === 'reached'])));
  const [gotTouched, setGotTouched] = useState(false);
  const [unknown, setUnknown] = useState<string[]>([]);
  const [origin, setOrigin] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [shared, setShared] = useState(!!s.publishedAt);
  const next = useLoad(() => api<{ id: string; scheduledOn: string; status: string; startTime: string | null }[]>(`/sessions?groupId=${s.group.id}&from=${today()}`), [s.group.id]);
  const nextClass = (next.data ?? []).filter((x) => x.status === 'planned' && x.id !== s.id).sort((a, b) => `${a.scheduledOn}${a.startTime ?? ''}`.localeCompare(`${b.scheduledOn}${b.startTime ?? ''}`))[0];

  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(null); try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const write = () => run(async () => {
    const d = await api<Draft>(`/assistant/close/${s.id}`, { body: { text: text.trim() } });
    setRoll({ ...roll, ...d.attendance }); setUnknown(d.unknown); setOrigin(d.origin);
    if (d.gotIt.length || d.notYet.length) { setGot({ ...got, ...Object.fromEntries([...d.gotIt.map((x) => [x, true]), ...d.notYet.map((x) => [x, false])]) }); setGotTouched(true); }
    const join = (a: string, b: string) => [a, b].filter(Boolean).join('\n');
    setF({ notes: join(f.notes, d.notes), forStudents: join(f.forStudents, d.forStudents), nextTime: join(f.nextTime, d.nextTime) });
    setStage('check'); window.scrollTo(0, 0);
  });
  const save = () => run(async () => {
    await api(`/sessions/${s.id}/attendance`, { method: 'PUT', body: { records: rollRecords(roll) } });
    const privateNotes = [f.notes.trim(), f.nextTime.trim() && NEXT + f.nextTime.trim()].filter(Boolean).join('\n');
    await api(`/sessions/${s.id}/deliver`, { body: { sharedNotes: f.forStudents.trim() || null, privateNotes: privateNotes || null, ...(drawn.length && keepBoard ? { board: await boardPng(drawn), shareBoard: true } : { shareBoard: !!s.shareBoard }), shareMaterial: !!s.shareMaterial } });
    if (goal.goal && gotTouched) await api(`/outcomes/session/${s.id}`, { method: 'PUT', body: { records: cameIn(goal, roll).map((x) => ({ studentId: x.id, state: got[x.id] ? 'reached' : 'practising' })) } });
    forgetPlace(s.id); lastGroup.set(s.group.id); setStage('done'); window.scrollTo(0, 0);
  });
  // Coming from the start page, the teacher has already said how it went.
  const started = useRef(false);
  useEffect(() => { if (carried && !started.current) { started.current = true; void write(); } /* once */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (stage === 'done') return (
    <div className="phone">
      <p className="muted" style={{ margin: 0 }}>{s.group.name}</p>
      <TreoSays mood="cheer">Done. Your class is saved.</TreoSays>
      <ErrorNote msg={err} />
      <div className="stack">
        <Link className="btn primary wide" to={`/plan?group=${s.group.id}${nextClass ? `&class=${nextClass.id}` : ''}`}>Plan the next class</Link>
        {shared ? <p className="muted">Your students can see this class.</p> : <button className="btn wide" disabled={busy} onClick={() => run(async () => { await api(`/sessions/${s.id}/publish`, { method: 'POST' }); setShared(true); })}>Show this class to your students</button>}
        <SendPractice sessionId={s.id} />
        <Link className="btn quiet wide" to="/library">Share a worksheet</Link>
        <Link className="btn quiet wide" to="/today">Home</Link>
      </div>
    </div>
  );
  if (stage === 'ask') return (
    <div className="phone">
      <h1>How did it go?</h1>
      <p className="muted">{s.group.name}. Write or dictate it your way, in English or Spanish.</p>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void write(); }}>
        <textarea rows={5} maxLength={4000} aria-label="How the class went" value={text} onChange={(e) => setText(e.target.value)} placeholder="Mei was absent. We didn’t finish the interviews. Homework: page 12." />
        <ErrorNote msg={err} />
        <button className="btn primary wide" disabled={busy || !text.trim()}>{busy ? 'Writing it up…' : 'Write it up for me'}</button>
        {busy ? <TreoSays mood="think" role="status">I’m putting your notes in order…</TreoSays>
          : <button type="button" className="btn quiet wide" onClick={() => { setErr(null); setStage('check'); }}>Fill it in myself</button>}
      </form>
    </div>
  );
  return (
    <div className="phone">
      <h1>{origin ? 'Is this right?' : 'How did it go?'}</h1>
      <div className="row"><p className="muted" style={{ margin: 0 }}>{s.group.name}</p><AiPill origin={origin} /></div>
      {unknown.length > 0 && <div className="notice mark"><p>I couldn’t match {unknown.join(', ')} to one student. Check the list.</p></div>}
      <Roll roster={s.roster} value={roll} onChange={setRoll} />
      <GoalCheck data={goal} roll={roll} value={got} touched={gotTouched} onChange={(v) => { setGot(v); setGotTouched(true); }} />
      <div className="stack">
        <label className="field">For your students<textarea rows={2} maxLength={2000} value={f.forStudents} onChange={(e) => setF({ ...f, forStudents: e.target.value })} /></label>
        {drawn.length > 0 && <label className="check"><input type="checkbox" checked={keepBoard} onChange={(e) => setKeepBoard(e.target.checked)} />Keep the board for your students</label>}
        <label className="field">Start with this next time<textarea rows={2} maxLength={1000} value={f.nextTime} onChange={(e) => setF({ ...f, nextTime: e.target.value })} /></label>
        <label className="field">Only for you<textarea rows={3} maxLength={8000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
        <ErrorNote msg={err} />
        <button className="btn primary wide" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save class'}</button>
      </div>
    </div>
  );
}
