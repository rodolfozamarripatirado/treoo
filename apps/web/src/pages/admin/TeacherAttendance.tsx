import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtDate, type Person } from '../../api';
import { DialogForm, Stepper, count, hours } from '../../components/admin';
import { Dialog, ErrorNote, Loading, useToast } from '../../components/ui';
import { useLoad } from '../../session';

interface Cls {
  sessionId: string; date: string; startTime: string | null; endTime: string | null; groupName: string; topic: string | null;
  plannedTeacherId: string; plannedTeacherName: string; teacherId: string; teacherName: string;
  state: 'present' | 'late' | 'absent' | 'cancelled' | 'to_confirm' | 'scheduled'; scheduledMinutes: number | null; minutes: number; note: string | null;
}
interface Week { today: string; classes: Cls[]; entries: { id: string; teacherId: string; teacherName: string; date: string; minutes: number; description: string }[] }
const STATE: Record<Cls['state'], string> = { present: 'Taught', late: 'Late', absent: 'Did not come', cancelled: 'Cancelled', to_confirm: 'To confirm', scheduled: 'Coming up' };
const PILL: Record<Cls['state'], string> = { present: 'present', late: 'late', absent: 'absent', cancelled: '', to_confirm: 'late', scheduled: '' };
const plus = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);
const monday = (d: string) => plus(d, -((new Date(d).getUTCDay() + 6) % 7));
const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function TeacherAttendance() {
  const [from, setFrom] = useState(() => monday(localDay()));
  const week = useLoad(() => api<Week>(`/staff/attendance?from=${from}&to=${plus(from, 6)}`), [from]);
  const pending = useLoad(() => api<Cls[]>('/staff/attendance/pending'), []);
  const teachers = useLoad(() => api<Person[]>('/people?role=teacher'), []);
  const [edit, setEdit] = useState<Cls | null>(null);
  const [extra, setExtra] = useState(false);
  const { toast, node } = useToast();
  const refresh = (msg: string) => { setEdit(null); setExtra(false); week.reload(); pending.reload(); toast(msg); };
  const act = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); refresh(msg); } catch (e) { toast((e as Error).message); } };
  const when = (c: Cls) => c.startTime ? `${c.startTime}–${c.endTime}` : 'No time set';

  const w = week.data;
  const totals = new Map<string, { name: string; classes: number; late: number; missed: number; minutes: number }>();
  const row = (id: string, name: string) => totals.get(id) ?? totals.set(id, { name, classes: 0, late: 0, missed: 0, minutes: 0 }).get(id)!;
  for (const c of w?.classes ?? []) {
    if (c.state === 'present' || c.state === 'late') { const r = row(c.teacherId, c.teacherName); r.classes++; r.minutes += c.minutes; if (c.state === 'late') r.late++; }
    if (c.state === 'absent' || (['present', 'late'].includes(c.state) && c.teacherId !== c.plannedTeacherId)) row(c.plannedTeacherId, c.plannedTeacherName).missed++;
  }
  for (const e of w?.entries ?? []) row(e.teacherId, e.teacherName).minutes += e.minutes;
  const days = [...new Set((w?.classes ?? []).map((c) => c.date))];

  return (
    <div className="adm">
      <div className="adm-head"><h1>Teacher attendance</h1><button className="btn" onClick={() => setExtra(true)}>Add other work</button></div>
      <ErrorNote msg={week.error ?? pending.error} />

      {!!pending.data?.length && (
        <section className="confirm-box">
          <h2>Were these classes taught?</h2>
          {pending.data.map((c) => (
            <div key={c.sessionId} className="confirm-row">
              <span><b>{c.teacherName}</b><span>{fmtDate(c.date)}, {when(c)}, {c.groupName}</span></span>
              <span className="row"><button className="btn primary" onClick={() => act(() => api(`/staff/attendance/${c.sessionId}`, { method: 'PUT', body: { status: 'present' } }), 'Confirmed')}>Yes, taught</button><button className="btn" onClick={() => setEdit(c)}>Something changed</button></span>
            </div>
          ))}
        </section>
      )}

      <div className="adm-head"><h2>Week</h2><Stepper unit="week" label={`${fmtDate(from, { day: 'numeric', month: 'short' })} – ${fmtDate(plus(from, 6), { day: 'numeric', month: 'short', year: 'numeric' })}`} onPrev={() => setFrom(plus(from, -7))} onNext={() => setFrom(plus(from, 7))} /></div>
      {!w ? !week.error && <Loading /> : (
        <div className="week">
          <section className="card">
            {days.length === 0 ? <p className="muted">No classes this week.</p> : days.map((d) => (
              <div key={d}>
                <h3 className="day">{d === w.today ? 'Today' : fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
                {w.classes.filter((c) => c.date === d).map((c) => (
                  <div key={c.sessionId} className="cls">
                    <span className="cls-time">{when(c)}</span>
                    <span><b>{c.teacherName}</b><span className="muted">{c.groupName}{c.teacherId !== c.plannedTeacherId && `, instead of ${c.plannedTeacherName}`}{c.note && `. ${c.note}`}</span></span>
                    <span className={`pill ${PILL[c.state]}`}>{c.state === 'scheduled' && d === w.today ? 'Not marked yet' : STATE[c.state]}</span>
                    <span className="num">{c.state === 'present' || c.state === 'late' ? hours(c.minutes) : ''}</span>
                    {d <= w.today && c.state !== 'cancelled' ? <button className="btn quiet" onClick={() => setEdit(c)} aria-label={`Change ${c.groupName}, ${fmtDate(c.date)}`}>Change</button> : <span />}
                  </div>
                ))}
              </div>
            ))}
          </section>
          <div className="stack">
            <section className="card">
              <h2>By teacher</h2>
              {totals.size === 0 ? <p className="muted">Hours appear when classes are taught.</p> : [...totals.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, r]) => (
                <Link key={id} className="sum" to={`/teachers/${id}`}><span><b>{r.name}</b><span className="muted small">{[count(r.classes, 'class', 'classes'), r.late && `${r.late} late`, r.missed && `${r.missed} missed`].filter(Boolean).join(', ')}</span></span><b>{hours(r.minutes)}</b></Link>
              ))}
            </section>
            {w.entries.length > 0 && <section className="card"><h2>Other work</h2>{w.entries.map((e) => (
              <div key={e.id} className="sum"><span><b>{e.description}</b><span className="muted small">{e.teacherName}, {fmtDate(e.date)}</span></span><span className="row"><b>{hours(e.minutes)}</b><button className="btn quiet" onClick={() => act(() => api(`/staff/work-entries/${e.id}`, { method: 'DELETE' }), 'Removed')}>Remove</button></span></div>
            ))}</section>}
          </div>
        </div>
      )}
      <Dialog open={!!edit} onClose={() => setEdit(null)} label="What happened in this class">{edit && <EditClass c={edit} teachers={teachers.data ?? []} onClose={() => setEdit(null)} onDone={() => refresh('Attendance saved')} />}</Dialog>
      <Dialog open={extra} onClose={() => setExtra(false)} label="Add other work"><OtherWork teachers={teachers.data ?? []} onClose={() => setExtra(false)} onDone={() => refresh('Work added')} /></Dialog>
      {node}
    </div>
  );
}

function EditClass({ c, teachers, onClose, onDone }: { c: Cls; teachers: Person[]; onClose: () => void; onDone: () => void }) {
  type What = 'present' | 'late' | 'other' | 'absent';
  const covered = c.teacherId !== c.plannedTeacherId;
  const [what, setWhat] = useState<What>(covered ? 'other' : c.state === 'late' || c.state === 'absent' ? c.state : 'present');
  const [who, setWho] = useState(covered ? c.teacherId : '');
  const [minutes, setMinutes] = useState(String(c.minutes || c.scheduledMinutes || ''));
  const [note, setNote] = useState(c.note ?? '');
  const first = c.plannedTeacherName.split(' ')[0];
  const options: [What, string][] = [['present', `${first} taught it`], ['late', `${first} was late or left early`], ['other', 'Another teacher covered it'], ['absent', 'Nobody taught it']];
  return (
    <DialogForm title="What happened in this class?" action="Save" onClose={onClose} disabled={what === 'other' && !who}
      onSubmit={async () => {
        const min = minutes === '' || Number(minutes) === c.scheduledMinutes ? null : Number(minutes);
        await api(`/staff/attendance/${c.sessionId}`, { method: 'PUT', body: { status: what === 'other' ? 'present' : what, teacherId: what === 'other' ? who : c.plannedTeacherId, minutes: what === 'absent' ? null : min, note } });
        onDone();
      }}>
      <p className="muted">{c.groupName}, {fmtDate(c.date)}</p>
      <div className="choices">{options.map(([k, text]) => <label key={k} className="choice"><input type="radio" name="what" checked={what === k} onChange={() => setWhat(k)} />{text}</label>)}</div>
      {what === 'other' && <label className="field">Who covered it<select value={who} onChange={(e) => setWho(e.target.value)}><option value="">Choose a teacher</option>{teachers.filter((t) => t.id !== c.plannedTeacherId).map((t) => <option key={t.id} value={t.id}>{t.displayName}</option>)}</select></label>}
      {what !== 'absent' && <label className="field">Minutes worked<input type="number" min={0} max={1440} value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>}
      <label className="field">Note<input value={note} onChange={(e) => setNote(e.target.value)} /></label>
    </DialogForm>
  );
}

function OtherWork({ teachers, onClose, onDone }: { teachers: Person[]; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ teacherId: '', workedOn: localDay(), hours: '1', description: '' });
  const min = Math.round(Number(v.hours.replace(',', '.')) * 60);
  return (
    <DialogForm title="Add other work" action="Add work" onClose={onClose} disabled={!v.teacherId || !v.description.trim() || !(min > 0)}
      onSubmit={async () => { await api('/staff/work-entries', { body: { teacherId: v.teacherId, workedOn: v.workedOn, minutes: min, description: v.description } }); onDone(); }}>
      <p className="muted">Meetings, tests or training. Paid by the hour to teachers with hourly pay.</p>
      <label className="field">Teacher<select value={v.teacherId} onChange={(e) => setV({ ...v, teacherId: e.target.value })}><option value="">Choose a teacher</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.displayName}</option>)}</select></label>
      <label className="field">What they did<input value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></label>
      <div className="grid-2">
        <label className="field">Day<input type="date" required value={v.workedOn} onChange={(e) => setV({ ...v, workedOn: e.target.value })} /></label>
        <label className="field">Hours<input inputMode="decimal" value={v.hours} onChange={(e) => setV({ ...v, hours: e.target.value })} /></label>
      </div>
    </DialogForm>
  );
}
