import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ApiError, api, fmtDate, today, type Exercise, type Group, type Lesson } from '../api';
import { Dialog, ErrorNote, Fold, Loading, RouteBar, useToast } from '../components/ui';
import { ExerciseSummary, showGaps } from '../components/Exercises';
import { useLoad, useMobile, useSession } from '../session';

type ClassState = 'planned' | 'to_confirm' | 'taught' | 'not_taught' | 'cancelled';
const STATE: Record<ClassState, [string, string]> = { planned: ['Planned', ''], to_confirm: ['To confirm', 'late'], taught: ['Taught', 'present'], not_taught: ['Not taught', 'absent'], cancelled: ['Cancelled', 'absent'] };
const StatePill = ({ state }: { state: ClassState }) => <span className={`pill ${STATE[state][1]}`}>{STATE[state][0]}</span>;
interface SessionRow { state: ClassState; id: string; scheduledOn: string; startTime: string | null; endTime: string | null; cancelledReason: string | null; topic: string | null; status: 'planned' | 'delivered' | 'cancelled'; publishedAt: string | null; groupId: string; groupName: string; lessonId: string | null }
interface SessionDetail {
  state: ClassState;
  id: string; scheduledOn: string; startTime: string | null; endTime: string | null; roomId: string | null; cancelledReason: string | null;
  publishedSnapshot: { lessonRevision: number; frozenAt: string } | null;
  topic: string | null; status: 'planned' | 'delivered' | 'cancelled'; publishedAt: string | null; sharedNotes: string | null; privateNotes: string | null;
  hasBoard: boolean; shareBoard: number; shareMaterial: number; group: Group; lesson: Lesson | null; roster: { id: string; displayName: string; status: Attendance | null }[]; exercises: Exercise[];
}
type Attendance = 'present' | 'absent' | 'late' | 'excused';
interface Room { id: string; name: string; siteName: string; capacity: number | null }
interface Clash { groupName: string; startTime: string; endTime: string; reason: 'teacher' | 'room' | 'group' }
const CLASH_TEXT = { teacher: 'same teacher', room: 'same room', group: 'same group' } as const;
export const hm = (t: string | null) => (t ? t.slice(0, 5) : '');
export const timeRange = (a: string | null, b: string | null) => (a && b ? `${hm(a)}–${hm(b)}` : '');

/** Runs a scheduling request; on a clash, asks the teacher before keeping the time anyway. */
function useClashGuard() {
  const [pending, setPending] = useState<{ clashes: Clash[]; retry: () => Promise<void> } | null>(null);
  /** Resolves false while the clash question is open, so callers do not report success too early. */
  const run = async (send: (confirmClash: boolean) => Promise<void>, onDone?: () => void): Promise<boolean> => {
    try { await send(false); return true; }
    catch (e) {
      if (e instanceof ApiError && e.code === 'schedule_clash') { setPending({ clashes: (e.details as { clashes: Clash[] }).clashes, retry: async () => { await send(true); onDone?.(); } }); return false; }
      throw e;
    }
  };
  const dialog = (
    <Dialog open={!!pending} onClose={() => setPending(null)} label="Schedule clash">
      <h2>This time overlaps another class</h2>
      <ul>{pending?.clashes.map((c, i) => <li key={i}>{c.groupName}, {c.startTime}–{c.endTime} ({CLASH_TEXT[c.reason]})</li>)}</ul>
      <div className="row"><button className="btn" onClick={() => setPending(null)}>Change the time</button><button className="btn danger" onClick={async () => { const p = pending; setPending(null); await p?.retry(); }}>Keep this time anyway</button></div>
    </Dialog>
  );
  return { run, dialog };
}

interface Use { id: string; title: string }
interface AssignmentRow { id: string; sessionId: string | null; prompt: string; dueOn: string | null; submitted: number; pendingReview: number }

export function Classes() {
  const mobile = useMobile();
  const { hash, state } = useLocation();
  // Coming from a lesson: the class the teacher opens next gets it.
  const use = (state as { use?: Use } | null)?.use ?? null;
  const { me } = useSession();
  const nav = useNavigate();
  const sessions = useLoad(() => api<SessionRow[]>('/sessions'), []);
  const groups = useLoad(() => api<Group[]>('/groups'), []);
  const lessons = useLoad(() => api<{ id: string; title: string; topic: string | null }[]>('/lessons'), []);
  const [form, setForm] = useState({ groupId: '', lessonId: '', scheduledOn: today(), startTime: '', endTime: '', roomId: '' });
  const rooms = useLoad(() => api<Room[]>('/academy/rooms'), []);
  const guard = useClashGuard();
  const [err, setErr] = useState<string | null>(null);
  const myGroups = (groups.data ?? []).filter((g) => me?.active?.role === 'admin' || g.teacherId === me?.user.id);

  const schedule = async () => {
    setErr(null);
    try {
      await guard.run(async (confirmClash) => {
        const s = await api<{ id: string }>('/sessions', { body: { groupId: form.groupId, lessonId: form.lessonId || null, scheduledOn: form.scheduledOn, startTime: form.startTime || null, endTime: form.endTime || null, roomId: form.roomId || null, confirmClash } });
        nav(`/classes/${s.id}`);
      });
    } catch (e) { setErr((e as Error).message); }
  };
  const t = today();
  const upcoming = (sessions.data ?? []).filter((s) => s.scheduledOn >= t).sort((a, b) => `${a.scheduledOn}${a.startTime ?? ''}`.localeCompare(`${b.scheduledOn}${b.startTime ?? ''}`));
  const past = (sessions.data ?? []).filter((s) => s.scheduledOn < t);

  return (
    <>
      <div className="page-head"><div><h1>Classes</h1><p className="muted">Open a class to teach it, change it or see how it went.</p></div></div>
      <details className="sheet" open={!mobile || hash === '#new'} style={{ marginBottom: 24 }}>
        <summary className="summary-head">Schedule a class</summary>
        <ErrorNote msg={err} />
        {myGroups.length === 0 && groups.data ? <p className="muted">You have no groups assigned yet. An admin can assign you to a group.</p> : (
          <div className="grid-2">
            <label className="field">Group<select value={form.groupId} onChange={(e) => setForm({ ...form, groupId: e.target.value })}><option value="">Choose a group</option>{myGroups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
            <label className="field">Lesson<select value={form.lessonId} onChange={(e) => setForm({ ...form, lessonId: e.target.value })}><option value="">No lesson yet</option>{(lessons.data ?? []).map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</select></label>
            <label className="field">Date<input type="date" value={form.scheduledOn} onChange={(e) => setForm({ ...form, scheduledOn: e.target.value })} /></label>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <label className="field" style={{ flex: 1 }}>Starts<input type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} /></label>
              <label className="field" style={{ flex: 1 }}>Ends<input type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} /></label>
            </div>
            {(rooms.data ?? []).length > 0 && <label className="field">Room<select value={form.roomId} onChange={(e) => setForm({ ...form, roomId: e.target.value })}><option value="">No room</option>{rooms.data!.map((r) => <option key={r.id} value={r.id}>{r.siteName}, {r.name}</option>)}</select></label>}
            <div style={{ alignSelf: 'end' }}><button className="btn primary" disabled={!form.groupId} onClick={schedule}>Schedule class</button></div>
          </div>
        )}
      </details>
      <ErrorNote msg={sessions.error} />
      {!sessions.data ? <Loading /> : (
        <>
          {use && <div className="notice info"><p>Choose the class for <strong>{use.title}</strong>.</p></div>}
          <h2>Today and upcoming</h2>
          <SessionList use={use} rows={use ? upcoming.filter((s) => s.status === 'planned' && myGroups.some((g) => g.id === s.groupId)) : upcoming} empty="Nothing scheduled. Schedule a class above." />
          <h2 style={{ marginTop: 28 }}>Past classes</h2>
          <SessionList rows={past} limit={15} empty="No past classes yet." />
        </>
      )}
      {guard.dialog}
    </>
  );
}

function SessionList({ rows, empty, use, limit = Infinity }: { rows: SessionRow[]; empty: string; use?: Use | null; limit?: number }) {
  const mobile = useMobile();
  const [all, setAll] = useState(false);
  const most = mobile ? 5 : limit;
  const short = !all && rows.length > most + 1;
  if (!rows.length) return <p className="muted">{empty}</p>;
  return (<>
    <ul className="list">
      {(short ? rows.slice(0, most) : rows).map((s) => (
        <li key={s.id}>
          <Link className="list-link" to={`/classes/${s.id}`} state={use ? { use } : undefined}>
            <strong>{fmtDate(s.scheduledOn)}{s.startTime ? ` ${timeRange(s.startTime, s.endTime)}` : ''}, {s.groupName}</strong>
            <span className="row"><StatePill state={s.state} />{s.publishedAt && <span className="pill published">Shared</span>}</span>
            <span className="muted small">{s.status === 'cancelled' ? `Cancelled: ${s.cancelledReason ?? ''}` : s.topic ?? 'No topic yet'}</span>
          </Link>
        </li>
      ))}
    </ul>
    {short && <button className="btn quiet wide" onClick={() => setAll(true)}>Show all {rows.length}</button>}
  </>);
}

function Part({ fold, title, action, children }: { fold: boolean; title: string; action?: ReactNode; children: ReactNode }) {
  if (fold) return <Fold title={title}>{action}{children}</Fold>;
  return <section className="sheet stack"><div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>{title}</h2>{action}</div>{children}</section>;
}

export function ClassDetail() {
  const { id } = useParams();
  const mobile = useMobile();
  const { me } = useSession();
  const use = (useLocation().state as { use?: Use } | null)?.use ?? null;
  const lessons = useLoad(() => api<{ id: string; title: string; topic: string | null }[]>('/lessons'), []);
  const [lessonId, setLessonId] = useState<string | null>(use?.id ?? null);
  const { toast, node } = useToast();
  const { data: s, error, reload } = useLoad(() => api<SessionDetail>(`/sessions/${id}`), [id]);
  const assigns = useLoad(() => (s ? api<AssignmentRow[]>(`/assignments?groupId=${s.group.id}`) : Promise.resolve([])), [s?.group.id]);
  const [att, setAtt] = useState<Record<string, Attendance>>({});
  const [notes, setNotes] = useState({ sharedNotes: '', privateNotes: '', shareBoard: false, shareMaterial: false });
  const [pick, setPick] = useState<Record<string, boolean>>({});
  const [due, setDue] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const rooms = useLoad(() => api<Room[]>('/academy/rooms'), []);
  const guard = useClashGuard();
  const [timing, setTiming] = useState({ scheduledOn: '', startTime: '', endTime: '', roomId: '' });
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!s) return;
    setTiming({ scheduledOn: s.scheduledOn.slice(0, 10), startTime: hm(s.startTime), endTime: hm(s.endTime), roomId: s.roomId ?? '' });
    setAtt(Object.fromEntries(s.roster.filter((r) => r.status).map((r) => [r.id, r.status!])));
    setNotes({ sharedNotes: s.sharedNotes ?? '', privateNotes: s.privateNotes ?? '', shareBoard: !!s.shareBoard, shareMaterial: !!s.shareMaterial });
  }, [s]);

  if (error) return <ErrorNote msg={error} />;
  if (!s) return <Loading />;
  const act = async (fn: () => Promise<unknown>, done: string) => { setErr(null); try { const r = await fn(); if (r !== false) { toast(done); reload(); } } catch (e) { setErr((e as Error).message); } };
  const setLesson = (next: string | null) => api(`/sessions/${s.id}`, { method: 'PUT', body: { scheduledOn: s.scheduledOn.slice(0, 10), topic: next === s.lesson?.id ? s.topic : lessons.data?.find((l) => l.id === next)?.topic ?? null, lessonId: next, startTime: hm(s.startTime) || null, endTime: hm(s.endTime) || null, roomId: s.roomId, confirmClash: true } });
  const choosing = !!use && s.lesson?.id !== use.id;
  // On a phone, before the class, attendance and notes wait folded: Start class takes the teacher through them.
  const ahead = mobile && s.status === 'planned';
  const mine = (assigns.data ?? []).filter((a) => a.sessionId === s.id);

  return (
    <>
      <Link className="back" to="/classes">Back to classes</Link>
      <div className="page-head">
        <div><h1>{fmtDate(s.scheduledOn, { weekday: 'long', day: 'numeric', month: 'long' })}{s.startTime ? `, ${timeRange(s.startTime, s.endTime)}` : ''}</h1><p className="muted">{[s.group.name, s.topic, rooms.data?.find((r) => r.id === s.roomId)?.name].filter(Boolean).join(', ')}</p></div>
        <div className="row">
          <StatePill state={s.state} />
          {mobile ? <>
            {s.status === 'planned' && !choosing && <Link className="btn primary" to={`/classes/${s.id}/teach`}>Start class</Link>}
            {s.status === 'planned' && !choosing && !s.lesson && me?.active?.role === 'teacher' && <Link className="btn" to={`/plan?group=${s.group.id}&class=${s.id}`}>Plan it</Link>}
          </> : s.lesson && s.status !== 'cancelled' && <Link className="btn primary" to={`/classes/${s.id}/present`}>Teach in class mode</Link>}
        </div>
      </div>
      <ErrorNote msg={err} />
      {s.status === 'cancelled' && <div className="notice warn"><p>This class is cancelled: {s.cancelledReason}. <button className="btn quiet" onClick={() => act(() => guard.run((confirmClash) => api(`/sessions/${s.id}/reinstate`, { body: { confirmClash } }).then(() => undefined), () => { toast('Class reinstated'); reload(); }), 'Class reinstated')}>Reinstate</button></p></div>}

      {s.status !== 'delivered' && (
        <details className="sheet" style={{ marginBottom: 16 }}>
          <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Date, time and room</summary>
          <div className="grid-2" style={{ marginTop: 12 }}>
            <label className="field">Date<input type="date" value={timing.scheduledOn} onChange={(e) => setTiming({ ...timing, scheduledOn: e.target.value })} /></label>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <label className="field" style={{ flex: 1 }}>Starts<input type="time" value={timing.startTime} onChange={(e) => setTiming({ ...timing, startTime: e.target.value })} /></label>
              <label className="field" style={{ flex: 1 }}>Ends<input type="time" value={timing.endTime} onChange={(e) => setTiming({ ...timing, endTime: e.target.value })} /></label>
            </div>
            {(rooms.data ?? []).length > 0 && <label className="field">Room<select value={timing.roomId} onChange={(e) => setTiming({ ...timing, roomId: e.target.value })}><option value="">No room</option>{rooms.data!.map((r) => <option key={r.id} value={r.id}>{r.siteName}, {r.name}</option>)}</select></label>}
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn" onClick={() => act(() => guard.run((confirmClash) => api(`/sessions/${s.id}`, { method: 'PUT', body: { scheduledOn: timing.scheduledOn, topic: s.topic, lessonId: s.lesson?.id ?? null, startTime: timing.startTime || null, endTime: timing.endTime || null, roomId: timing.roomId || null, confirmClash } }).then(() => undefined), () => { toast('Class updated'); reload(); }), 'Class updated')}>Save changes</button>
            {s.status === 'planned' && (cancelling ? (
              <span className="row"><input aria-label="Reason for cancelling" placeholder="Reason, e.g. bank holiday" value={reason} onChange={(e) => setReason(e.target.value)} style={{ width: 240 }} /><button className="btn danger" disabled={!reason.trim()} onClick={() => act(() => api(`/sessions/${s.id}/cancel`, { body: { reason } }), 'Class cancelled')}>Cancel this class</button></span>
            ) : <button className="btn quiet" style={{ color: 'var(--alert)' }} onClick={() => setCancelling(true)}>Cancel class…</button>)}
          </div>
        </details>
      )}

      <div className="grid-2" style={{ alignItems: 'start' }}>
        <section className="sheet stack">
          <h2 style={{ margin: 0 }}>Lesson</h2>
          {s.lesson ? (<><Link to={`/lessons/${s.lesson.id}`}><strong>{s.lesson.title}</strong></Link><RouteBar activities={s.lesson.activities} /></>) : <p className="muted">No lesson yet.</p>}
          {s.status === 'planned' && (lessons.data?.length ?? 0) > 0 && <div className="stack">
            <label className="field">{s.lesson ? 'Change the lesson' : 'Choose a lesson'}<select value={lessonId ?? s.lesson?.id ?? ''} onChange={(e) => setLessonId(e.target.value)}><option value="">No lesson</option>{lessons.data!.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</select></label>
            {lessonId !== null && lessonId !== (s.lesson?.id ?? '') && <button className="btn primary" style={{ justifySelf: 'start' }} onClick={() => act(async () => { await setLesson(lessonId || null); setLessonId(null); }, 'Lesson saved')}>Use this lesson</button>}
          </div>}
        </section>

        <Part fold={ahead} title="Attendance" action={<button className="btn quiet" onClick={() => setAtt(Object.fromEntries(s.roster.map((r) => [r.id, 'present' as Attendance])))}>Mark all present</button>}>
          {s.roster.length === 0 && <p className="muted">No students in this group yet.</p>}
          {s.roster.map((r) => (
            <div key={r.id} className="row" style={{ justifyContent: 'space-between' }}>
              <span>{r.displayName}</span>
              <select aria-label={`Attendance for ${r.displayName}`} style={{ width: 140 }} value={att[r.id] ?? ''} onChange={(e) => setAtt({ ...att, [r.id]: e.target.value as Attendance })}>
                <option value="">Not taken</option><option value="present">Present</option><option value="late">Late</option><option value="absent">Absent</option><option value="excused">Excused</option>
              </select>
            </div>
          ))}
          {s.roster.length > 0 && <button className="btn" style={{ justifySelf: 'start' }} onClick={() => act(() => api(`/sessions/${s.id}/attendance`, { method: 'PUT', body: { records: Object.entries(att).map(([studentId, status]) => ({ studentId, status })) } }), 'Attendance saved')}>Save attendance</button>}
        </Part>
      </div>

      <div style={{ marginTop: 16 }}><Part fold={ahead} title="What happened in class">
        <label className="field">Notes for students <span className="hint">They see these once you share the class.</span><textarea rows={3} value={notes.sharedNotes} onChange={(e) => setNotes({ ...notes, sharedNotes: e.target.value })} /></label>
        <label className="field">Private notes <span className="hint">Only you and academy admins see these.</span><textarea rows={2} value={notes.privateNotes} onChange={(e) => setNotes({ ...notes, privateNotes: e.target.value })} /></label>
        {s.hasBoard && (
          <div className="stack">
            <img src={`/api/sessions/${s.id}/board?v=${s.status}`} alt="Board from class mode" style={{ maxWidth: 420, background: '#11172b', borderRadius: 8 }} />
            <label className="check"><input type="checkbox" checked={notes.shareBoard} onChange={(e) => setNotes({ ...notes, shareBoard: e.target.checked })} />Share the board with students</label>
          </div>
        )}
        {s.lesson?.materialId && <label className="check"><input type="checkbox" checked={notes.shareMaterial} onChange={(e) => setNotes({ ...notes, shareMaterial: e.target.checked })} />Share the lesson’s worksheet in the students’ Library</label>}
        <div className="row">
          <button className="btn" onClick={() => act(() => api(`/sessions/${s.id}/deliver`, { body: notes }), 'Class record saved')}>{s.status === 'delivered' ? 'Save changes' : 'Mark as taught'}</button>
          {s.publishedAt
            ? <><span className="pill published">Shared {fmtDate(s.publishedAt)}</span><button className="btn quiet" onClick={() => act(() => api(`/sessions/${s.id}/unpublish`, { method: 'POST' }), 'Students no longer see it')}>Stop sharing</button></>
            : s.status !== 'cancelled' && <button className="btn primary" onClick={() => act(async () => { await api(`/sessions/${s.id}/deliver`, { body: notes }); await api(`/sessions/${s.id}/publish`, { method: 'POST' }); }, 'Shared with students')}>Share with students</button>}
        </div>
        {s.publishedAt && s.publishedSnapshot && s.lesson && (s.lesson.revision !== s.publishedSnapshot.lessonRevision ? (
          <div className="notice warn"><p>You changed this lesson after sharing it. Students still see the earlier one. <button className="btn quiet" onClick={() => act(() => api(`/sessions/${s.id}/publish`, { method: 'POST' }), 'Students now see the latest version')}>Update what students see</button></p></div>
        ) : <p className="muted small" style={{ margin: 0 }}>If you change the lesson later, students keep seeing this one until you update it here.</p>)}
        <p className="muted small">Students see the date, topic, activities, your notes for students and assigned tasks. They never see your private notes, teacher notes or answers.</p>
      </Part></div>

      <section className="sheet stack" style={{ marginTop: 16 }}>
        <h2 style={{ margin: 0 }}>Tasks for this class</h2>
        {mine.map((a) => <div key={a.id} className="row" style={{ justifyContent: 'space-between' }}><span>{showGaps(a.prompt)}</span><span className="muted small">{a.submitted} answered{a.pendingReview ? `, ${a.pendingReview} to mark` : ''}{a.dueOn ? `, due ${fmtDate(a.dueOn)}` : ''}</span></div>)}
        {s.exercises.length === 0 ? <p className="muted">Add exercises to the lesson to assign them here.</p> : (
          <>
            {s.exercises.map((e) => <label key={e.id} className="check" style={{ alignItems: 'flex-start' }}><input type="checkbox" checked={!!pick[e.id]} onChange={() => setPick({ ...pick, [e.id]: !pick[e.id] })} /><ExerciseSummary e={e} /></label>)}
            <div className="row">
              <label className="field" style={{ width: 180 }}>Due date<input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
              <label className="field" style={{ width: 130 }}>By (optional)<input type="time" value={dueTime} disabled={!due} onChange={(e) => setDueTime(e.target.value)} /></label>
              <button className="btn" style={{ alignSelf: 'end' }} disabled={!Object.values(pick).some(Boolean)} onClick={() => act(async () => { await api('/assignments', { body: { groupId: s.group.id, sessionId: s.id, exerciseIds: Object.keys(pick).filter((k) => pick[k]), dueOn: due || null, dueTime: (due && dueTime) || null } }); setPick({}); assigns.reload(); }, 'Tasks assigned')}>Assign to group</button>
            </div>
          </>
        )}
        {mobile && me?.active?.role === 'teacher' ? <Link to="/mark" className="small">Mark answers</Link> : <Link to={`/groups/${s.group.id}`} className="small">Mark answers in the group page</Link>}
      </section>
      {guard.dialog}
      {node}
    </>
  );
}
