import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, fmtDate } from '../../api';
import { BackgroundFields, Bar, ChangeList, Columns, DialogForm, Face, STATUS, Stat, count, fromBackground, hours, levelOf, money, points, toBackground, toCents, type TeacherStats } from '../../components/admin';
import { Dialog, ErrorNote, Loading, useToast } from '../../components/ui';
import { useLoad } from '../../session';

type Unit = 'hour' | 'class' | 'month';
interface Observation { id: string; observedOn: string; observerName: string; groupName: string | null; scores: Record<string, number>; average: number; strengths: string | null; nextSteps: string | null; sharedWithTeacher: boolean }
interface Card extends TeacherStats {
  email: string; today: string; currency: string;
  profile: { status: 'active' | 'on_leave' | 'ended'; hiredOn: string | null; endedOn: string | null; phone: string | null; englishLevel: string | null; certifications: string[]; experienceYears: number | null; specialties: string | null };
  rates: { id: string; unit: Unit; amountCents: number; effectiveFrom: string }[]; currentRate: { unit: Unit; amountCents: number } | null;
  hoursByMonth: { month: string; minutes: number }[];
  groupList: { id: string; name: string; schedule: string | null; students: number; attendanceRate: number | null; topicsTaught: number; topicsTotal: number; growth: number | null }[];
  studentList: { id: string; displayName: string; groupId: string; groupName: string; attendanceRate: number | null; first: number | null; last: number | null; change: number | null }[];
  feedbackDetail: { students: number; minimum: number; average: number | null; answers: number | null; distribution: number[] | null; comments: string[] };
  observationList: Observation[];
}
const CRITERIA: [string, string][] = [['planning', 'The class has a clear plan and goal'], ['clarity', 'Explanations are easy to follow'], ['participation', 'Every student takes part'], ['correction', 'Mistakes are corrected well'], ['classroom', 'Time and group are well managed']];
const PER: Record<Unit, string> = { hour: 'per hour', class: 'per class', month: 'per month' };
const long = { day: 'numeric', month: 'long', year: 'numeric' } as const;

/** One page that answers: who is this teacher, how much do they teach, and how are their students doing. */
export function TeacherCard() {
  const { id } = useParams();
  const { data: t, error, reload } = useLoad(() => api<Card>(`/staff/teachers/${id}`), [id]);
  const [open, setOpen] = useState<'profile' | 'pay' | 'observe' | null>(null);
  const { toast, node } = useToast();
  if (error) return <ErrorNote msg={error} />;
  if (!t) return <Loading />;
  const p = t.profile, f = t.feedbackDetail;
  const close = () => setOpen(null);
  const saved = (msg: string) => { close(); reload(); toast(msg); };
  const facts = [p.englishLevel && `English: ${p.englishLevel}`, ...p.certifications, p.experienceYears !== null && `${count(p.experienceYears, 'year')} teaching`, p.specialties].filter(Boolean) as string[];

  return (
    <div className="adm">
      <Link className="back" to="/teachers">Back to teachers</Link>
      <section className="tc-head">
        <Face id={t.id} name={t.displayName} big />
        <div className="tc-name">
          <h1>{t.displayName}</h1>
          <p>{STATUS[p.status]}{p.hiredOn && ` since ${fmtDate(p.hiredOn, { month: 'long', year: 'numeric' })}`}{p.endedOn && `, until ${fmtDate(p.endedOn, long)}`} · {t.email}{p.phone && ` · ${p.phone}`}</p>
          <div className="tags">{facts.length ? facts.map((x) => <span key={x}>{x}</span>) : <span>No background added yet</span>}</div>
        </div>
        <div className="tc-level"><span>Teaching level</span><strong>{levelOf(t.observation)}</strong><span>{t.observations ? `${t.observation} of 5, ${count(t.observations, 'class evaluated', 'classes evaluated')}` : 'Evaluate a class to see it'}</span></div>
        <div className="row tc-acts"><button className="btn primary" onClick={() => setOpen('observe')}>Evaluate a class</button><button className="btn" onClick={() => setOpen('profile')}>Edit profile</button></div>
      </section>

      <div className="stats">
        <Stat label="Groups" value={t.groups} note="Assigned now" />
        <Stat label="Students" value={t.students} note="Each person counted once" />
        <Stat label="Hours this month" value={hours(t.minutes)} note={`${count(t.classes, 'class', 'classes')} taught${t.absences ? `, ${t.absences} missed` : ''}`} />
        <Stat label="Student progress" value={points(t.growth)} note={t.growthStudents ? `Points, first to latest test, ${count(t.growthStudents, 'student')}` : 'Needs two tests per student'} />
        <Stat label="Student opinion" value={t.feedback === null ? '—' : `${t.feedback} of 5`} note={t.feedback === null ? `Shown from ${f.minimum} students, now ${f.students}` : `From ${count(t.feedbackStudents, 'student')}`} />
      </div>

      <section className="card">
        <h2>Groups</h2>
        {t.groupList.length === 0 ? <p className="muted">No groups yet. Assign one from <Link to="/groups">Groups</Link>.</p> : (
          <div className="table-wrap"><table className="data soft"><thead><tr><th>Group</th><th className="num">Students</th><th className="num">Attendance</th><th>Topics taught</th><th className="num">Progress</th></tr></thead><tbody>
            {t.groupList.map((g) => <tr key={g.id}><td><Link to={`/groups/${g.id}`}>{g.name}</Link><br /><span className="muted small">{g.schedule}</span></td><td className="num">{g.students}</td><td className="num">{g.attendanceRate === null ? '—' : `${g.attendanceRate}%`}</td>
              <td>{g.topicsTotal ? <span className="bar-row"><Bar value={g.topicsTaught} max={g.topicsTotal} label={`${g.topicsTaught} of ${g.topicsTotal} topics taught`} />{g.topicsTaught} of {g.topicsTotal}</span> : '—'}</td><td className="num">{g.growth === null ? '—' : `${points(g.growth)} points`}</td></tr>)}
          </tbody></table></div>
        )}
      </section>

      <div className="two-up">
        <div className="stack">
        <section className="card">
          <h2>How each student is doing</h2>
          {t.studentList.length === 0 ? <p className="muted">No students yet.</p> : <ChangeList rows={t.studentList.map((s) => ({ key: s.id + s.groupId, text: s.displayName, name: <><Link to={`/students/${s.id}`}>{s.displayName}</Link>{s.attendanceRate !== null && <span className="muted small">{s.attendanceRate}% attendance</span>}</>, first: s.first, last: s.last }))} />}
        </section>
          <section className="card">
            <div className="card-head"><h2>Pay</h2><button className="btn" onClick={() => setOpen('pay')}>{t.currentRate ? 'Change pay' : 'Set pay'}</button></div>
            {t.currentRate ? <p className="big-line"><strong>{money(t.currentRate.amountCents, t.currency)}</strong> {PER[t.currentRate.unit]}, before tax</p> : <p className="muted">No pay agreed yet, so payroll shows 0.</p>}
            {t.rates.length > (t.currentRate ? 1 : 0) && <ul className="bare small muted">{t.rates.map((r) => <li key={r.id}>{money(r.amountCents, t.currency)} {PER[r.unit]} from {fmtDate(r.effectiveFrom, long)}</li>)}</ul>}
          </section>
        </div>
        <div className="stack">
          <section className="card">
            <h2>What students say</h2>
            {!f.distribution ? <p className="muted">{f.students ? `${count(f.students, 'student has', 'students have')} answered. ` : 'No answers yet. '}Opinions appear from {f.minimum} students, so nobody can guess who wrote them.</p> : <>
              <p className="big-line"><strong>{f.average}</strong> of 5, {count(f.answers!, 'answer')} from {f.students} students</p>
              <div className="dist">{[5, 4, 3, 2, 1].map((n) => <div key={n}><span>{n}</span><Bar value={f.distribution![n - 1]!} max={Math.max(...f.distribution!)} label={`${count(f.distribution![n - 1]!, 'answer')} with ${n} of 5`} /><span>{f.distribution![n - 1]}</span></div>)}</div>
              {f.comments.length > 0 && <ul className="quotes">{f.comments.slice(0, 6).map((c, i) => <li key={i}>{c}</li>)}</ul>}
            </>}
          </section>
          <section className="card">
            <h2>Hours worked</h2>
            <Columns what="Hours in class each month" data={t.hoursByMonth.map((m) => ({ month: m.month, value: m.minutes, label: hours(m.minutes) }))} />
          </section>
        </div>
      </div>

      <section className="card">
        <h2>Class evaluations</h2>
        {t.observationList.length === 0 ? <p className="muted">Visit a class, score five things from 1 to 5 and leave a next step.</p> : t.observationList.map((o) => (
          <article key={o.id} className="obs">
            <div><h3>{fmtDate(o.observedOn, long)}</h3><p className="muted small">{o.groupName && `${o.groupName}, `}by {o.observerName}</p>
              <label className="check small"><input type="checkbox" checked={o.sharedWithTeacher} onChange={async (e) => { try { await api(`/staff/observations/${o.id}/share`, { method: 'PUT', body: { shared: e.target.checked } }); saved(e.target.checked ? 'The teacher can see it now' : 'Hidden from the teacher'); } catch (x) { toast((x as Error).message); } }} />{t.displayName.split(' ')[0]} can see this</label></div>
            <div className="dist wide">{CRITERIA.map(([k, text]) => <div key={k}><span>{text}</span><Bar value={o.scores[k]!} max={5} label={`${text}: ${o.scores[k]} of 5`} /><span>{o.scores[k]}</span></div>)}</div>
            <div>{o.strengths && <p><b>Goes well</b><br />{o.strengths}</p>}{o.nextSteps && <p><b>Next step</b><br />{o.nextSteps}</p>}</div>
          </article>
        ))}
      </section>

      <Dialog open={open === 'observe'} onClose={close} label="Evaluate a class"><Observe t={t} onClose={close} onDone={() => saved('Evaluation saved')} /></Dialog>
      <Dialog open={open === 'profile'} onClose={close} label="Edit profile"><EditProfile t={t} onClose={close} onDone={() => saved('Profile saved')} /></Dialog>
      <Dialog open={open === 'pay'} onClose={close} label="Pay"><EditPay t={t} onClose={close} onDone={() => saved('Pay saved')} /></Dialog>
      {node}
    </div>
  );
}

interface FormProps { t: Card; onClose: () => void; onDone: () => void }

function Observe({ t, onClose, onDone }: FormProps) {
  const [v, setV] = useState({ observedOn: t.today, groupId: t.groupList[0]?.id ?? '', strengths: '', nextSteps: '', shared: true });
  const [scores, setScores] = useState<Record<string, number>>({});
  return (
    <DialogForm title={`Evaluate ${t.displayName.split(' ')[0]}’s class`} action="Save evaluation" onClose={onClose} disabled={CRITERIA.some(([k]) => !scores[k])}
      onSubmit={async () => { await api(`/staff/teachers/${t.id}/observations`, { body: { observedOn: v.observedOn, groupId: v.groupId || null, scores, strengths: v.strengths, nextSteps: v.nextSteps, sharedWithTeacher: v.shared } }); onDone(); }}>
      <div className="grid-2">
        <label className="field">Day<input type="date" required max={t.today} value={v.observedOn} onChange={(e) => setV({ ...v, observedOn: e.target.value })} /></label>
        <label className="field">Group<select value={v.groupId} onChange={(e) => setV({ ...v, groupId: e.target.value })}><option value="">Other</option>{t.groupList.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
      </div>
      <p className="muted small">Score all five: 1 = not yet, 5 = excellent</p>
      {CRITERIA.map(([k, text]) => (
        <fieldset key={k} className="rate5"><legend>{text}</legend>{[1, 2, 3, 4, 5].map((n) => <label key={n}><input type="radio" name={k} checked={scores[k] === n} onChange={() => setScores({ ...scores, [k]: n })} /><span>{n}</span></label>)}</fieldset>
      ))}
      <label className="field">What goes well<textarea value={v.strengths} onChange={(e) => setV({ ...v, strengths: e.target.value })} /></label>
      <label className="field">One next step<textarea value={v.nextSteps} onChange={(e) => setV({ ...v, nextSteps: e.target.value })} /></label>
      <label className="check"><input type="checkbox" checked={v.shared} onChange={(e) => setV({ ...v, shared: e.target.checked })} />Let the teacher see it</label>
    </DialogForm>
  );
}

function EditProfile({ t, onClose, onDone }: FormProps) {
  const p = t.profile;
  const [b, setB] = useState(toBackground(p));
  const [v, setV] = useState({ status: p.status, hiredOn: p.hiredOn ?? '', endedOn: p.endedOn ?? '', specialties: p.specialties ?? '' });
  return (
    <DialogForm title="Edit profile" action="Save profile" onClose={onClose}
      onSubmit={async () => { await api(`/staff/teachers/${t.id}/profile`, { method: 'PUT', body: { ...fromBackground(b), status: v.status, hiredOn: v.hiredOn || null, endedOn: v.endedOn || null, specialties: v.specialties } }); onDone(); }}>
      <BackgroundFields v={b} set={(x) => setB({ ...b, ...x })} />
      <label className="field">Good at<input value={v.specialties} onChange={(e) => setV({ ...v, specialties: e.target.value })} /></label>
      <div className="grid-2">
        <label className="field">Status<select value={v.status} onChange={(e) => setV({ ...v, status: e.target.value as typeof v.status })}>{Object.entries(STATUS).map(([k, x]) => <option key={k} value={k}>{x}</option>)}</select></label>
        <label className="field">First day<input type="date" value={v.hiredOn} onChange={(e) => setV({ ...v, hiredOn: e.target.value })} /></label>
        {v.status === 'ended' && <label className="field">Last day<input type="date" required value={v.endedOn} onChange={(e) => setV({ ...v, endedOn: e.target.value })} /></label>}
      </div>
    </DialogForm>
  );
}

function EditPay({ t, onClose, onDone }: FormProps) {
  const [unit, setUnit] = useState<Unit>(t.currentRate?.unit ?? 'hour');
  const [amount, setAmount] = useState(t.currentRate ? (t.currentRate.amountCents / 100).toFixed(2) : '');
  const [from, setFrom] = useState(t.rates.length ? t.today : t.profile.hiredOn ?? t.today);
  const cents = toCents(amount);
  return (
    <DialogForm title="Agreed pay" action="Save pay" onClose={onClose} disabled={!cents}
      onSubmit={async () => { await api(`/staff/teachers/${t.id}/rates`, { body: { unit, amountCents: cents, effectiveFrom: from } }); onDone(); }}>
      <div className="grid-2">
        <label className="field">Amount in {t.currency}, before tax<input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label className="field">Paid<select value={unit} onChange={(e) => setUnit(e.target.value as Unit)}><option value="hour">per hour</option><option value="class">per class</option><option value="month">per month</option></select></label>
      </div>
      <label className="field">From <span className="hint">Classes before this day keep the previous pay.</span><input type="date" required value={from} onChange={(e) => setFrom(e.target.value)} /></label>
    </DialogForm>
  );
}
