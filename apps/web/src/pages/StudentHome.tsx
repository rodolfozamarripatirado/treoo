import { useCallback, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, fmtDate } from '../api';
import { CatchUp } from '../components/CatchUp';
import { CheckIn } from '../components/CheckIn';
import { Treo } from '../components/Treo';
import { WeekLine, type Rhythm } from '../components/Motivation';
import { ErrorNote, Loading } from '../components/ui';
import { useStudentLive } from '../components/useLive';
import { useLoad, useSession } from '../session';
import practise from '../art/student-practise.svg';
import tasks from '../art/student-tasks.svg';
import classes from '../art/student-classes.svg';
import progress from '../art/student-progress.svg';
import { isSkipped, type PendingOpinion } from './StudentOpinion';

interface Home {
  today: string; tasksToDo: number;
  daily: { status: 'new' | 'active' | 'done'; answered: number; total: number; mistakes: number; topic: string };
  rhythm: Rhythm;
  class: null | {
    id: string; scheduledOn: string; startTime: string | null; endTime: string | null; topic: string | null; groupName: string; roomName: string | null; siteName: string | null;
    canCheckIn: boolean; usesLocation: boolean; attendance: string | null; checkIn: 'at_school' | 'unverified' | null;
  };
}

/** "I'm not there yet" keeps the arrival question small for that class, so the rest of the page can be used from home. */
const LATER = 'treoo.checkin.later';
const readLater = () => { try { return sessionStorage.getItem(LATER); } catch { return null; } };

/** The student's start page: one thing to do now on top, and the four parts of the app below. */
export function StudentHome() {
  const { me } = useSession();
  const { data, error, reload, setData } = useLoad(() => api<Home>('/portal/home'), []);
  const [later, setLater] = useState(readLater);
  const putOff = (id: string | null) => { setLater(id); try { if (id) sessionStorage.setItem(LATER, id); else sessionStorage.removeItem(LATER); } catch { /* private browsing: it asks again */ } };
  const opinion = useLoad(() => api<{ recent: PendingOpinion[] }>('/teacher-feedback'), []);
  const arrived = useCallback((checkIn: 'at_school' | 'unverified') => setData((d) => d?.class ? { ...d, class: { ...d.class, checkIn } } : d), [setData]);
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;

  const first = me?.user.displayName.split(' ')[0] ?? '';
  const c = data.class;
  const canArrive = !!c?.canCheckIn && !c.checkIn;
  const arriving = canArrive && later !== c?.id;
  // Only the latest class is asked about; older ones are left alone.
  const latest = opinion.data?.recent[0];
  const pending = latest?.rating === null ? latest : undefined;
  return (
    <div className="shome">
      <section className="hello">
        {arriving && c
          ? <CheckIn sessionId={c.id} usesLocation={c.usesLocation} name={first} detail={[c.startTime ? `Class at ${c.startTime}` : 'Class today', c.roomName].filter(Boolean).join(', ')} onDone={arrived} onLater={() => putOff(c.id)} onClosed={() => { putOff(c.id); reload(); }} />
          : data.daily.status === 'done' ? <AskToPractise name={first} /> : <DailyPractice name={first} d={data.daily} arrived={!!c?.checkIn && !c.attendance} />}
        {!arriving && <WeekLine r={data.rhythm} />}
      </section>
      <div className="under">
        <LiveNow />
        {/* Right after "I'm here", the student needs to see that it worked before anything else. */}
        {!arriving && (pending && !canArrive && !c?.checkIn && !c?.attendance && !isSkipped(pending.sessionId)
          ? <div className="next"><span><b>How was your class?</b><span>With {pending.teacherName.split(' ')[0]}, {fmtDate(pending.scheduledOn)}</span></span><Link className="go-s" to={`/me/opinion/${pending.sessionId}`}>Tell us</Link></div>
          : <NextClass c={c} today={data.today} onArrive={canArrive ? () => { putOff(null); window.scrollTo(0, 0); } : undefined} />)}
        {!arriving && <CatchUp />}
        <nav className="four" aria-label="Treoo">
          <Link className="sky" to="/me/practice"><img src={practise} alt="" />Practise</Link>
          <Link className="coral" to="/me/tasks"><img src={tasks} alt="" />Tasks{data.tasksToDo > 0 && <em>{data.tasksToDo}<span className="sr-only"> to do</span></em>}</Link>
          <Link className="sun" to="/me/classes"><img src={classes} alt="" />Classes</Link>
          <Link className="mint" to="/me/progress"><img src={progress} alt="" />Progress</Link>
        </nav>
      </div>
    </div>
  );
}

/** The one thing to do today, chosen by Treoo: old mistakes first, then the latest class. */
function DailyPractice({ name, d, arrived }: { name: string; d: Home['daily']; arrived: boolean }) {
  const fix = d.mistakes ? `${d.mistakes} ${d.mistakes === 1 ? 'mistake' : 'mistakes'} to fix, then ` : 'Today: ';
  return (
    <>
      <Treo mood={arrived ? 'cheer' : 'hello'} />
      <h1>Hi {name}, ready for 5 minutes?</h1>
      <p>{d.status === 'active' ? `You’ve done ${d.answered} of ${d.total}.` : `${fix}${d.topic}`}</p>
      <Link className="go" to="/me/daily">{d.status === 'active' && d.answered > 0 ? 'Keep going' : 'Start'}</Link>
    </>
  );
}

function AskToPractise({ name }: { name: string }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [writing, setWriting] = useState(false);
  const go = (e: FormEvent) => { e.preventDefault(); navigate(`/me/practice${q.trim() ? `?topic=${encodeURIComponent(q.trim())}` : ''}`); };
  return (
    <>
      <Treo mood={writing ? 'listen' : 'cheer'} />
      <h1>Well done today, {name}! Want to practise more?</h1>
      <form className="tell" onSubmit={go}>
        <input value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setWriting(true)} onBlur={() => setWriting(false)} aria-label="What do you want to practise?" placeholder="Talking about my job" maxLength={600} autoComplete="off" enterKeyHint="go" />
        <button aria-label="Practise this"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg></button>
      </form>
    </>
  );
}

function NextClass({ c, today, onArrive }: { c: Home['class']; today: string; onArrive?: () => void }) {
  if (!c) return <div className="next"><span><b>No classes coming up</b><span>Your next class will show here.</span></span></div>;
  const place = [c.roomName, c.siteName].filter(Boolean).join(', ') || c.groupName;
  const said = c.attendance === 'present' || c.attendance === 'late' ? ['You’re in class', 'Your teacher confirmed it.']
    : c.attendance ? ['You’re marked as away', 'If that’s wrong, tell your teacher.']
    : c.checkIn === 'at_school' ? ['You’re checked in', 'Enjoy your class!']
    : c.checkIn ? ['Your teacher knows you’re here', 'They’ll confirm it in class.'] : null;
  if (said) return <div className={`next ${c.attendance && c.attendance !== 'present' && c.attendance !== 'late' ? '' : 'ok'}`} role="status"><span><b>{said[0]}</b><span>{said[1]}</span></span></div>;
  const tomorrow = new Date(`${today}T12:00:00Z`); tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const day = c.scheduledOn === today ? 'Today' : c.scheduledOn === tomorrow.toISOString().slice(0, 10) ? 'Tomorrow' : fmtDate(c.scheduledOn);
  return <div className="next"><span><b>{day}{c.startTime ? ` at ${c.startTime}` : ''}</b><span>{place}</span></span>{onArrive && <button className="go-s" onClick={onArrive}>I’m here</button>}</div>;
}

/** Only there while the teacher shows something: the board, a timer or pairs. */
function LiveNow() {
  const { data } = useStudentLive(8000);
  return data ? <div className="next live-now"><span><b>Your class is live</b><span>See what your teacher is showing</span></span><Link className="go-s" to="/me/live">Open</Link></div> : null;
}
