import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtDate, fmtMinutes, type Lesson } from '../api';
import { Stairway } from '../components/Steps';
import { useLoad, useSession } from '../session';
import { greet, type Dash } from './Today';

type Class = Dash['classes'][number];
type Moment = 'before' | 'during' | 'after' | 'later';

const nowHm = () => new Date().toTimeString().slice(0, 5);
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const classMinutes = (c: { startTime: string | null; endTime: string | null }) => (c.startTime && c.endTime ? mins(c.endTime) - mins(c.startTime) : null);

/** The one class that matters now: the one being taught, then one about to start, then one left to close, then the next. */
function pickFocus(d: Dash, now: string): { c: Class; moment: Moment } | null {
  const open = d.classes.filter((c) => c.status === 'planned');
  const todays = open.filter((c) => c.scheduledOn.slice(0, 10) === d.today);
  const during = todays.find((c) => c.startTime && c.endTime && c.startTime <= now && now < c.endTime);
  if (during) return { c: during, moment: 'during' };
  const ahead = todays.find((c) => !c.startTime || c.startTime > now);
  if (ahead?.startTime && mins(ahead.startTime) - mins(now) <= 30) return { c: ahead, moment: 'before' };
  const ended = todays.find((c) => c.endTime && c.endTime <= now);
  if (ended) return { c: ended, moment: 'after' };
  if (ahead) return { c: ahead, moment: 'before' };
  const later = open.find((c) => c.scheduledOn.slice(0, 10) > d.today);
  return later ? { c: later, moment: 'later' } : null;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The teacher's start page on a phone: what is happening now, and the four parts of the job. */
export function TeacherHome({ data }: { data: Dash }) {
  const { me } = useSession();
  const [now, setNow] = useState(nowHm);
  useEffect(() => { const t = setInterval(() => setNow(nowHm()), 30_000); return () => clearInterval(t); }, []);
  const focus = pickFocus(data, now);
  const c = focus?.c;
  const lesson = useLoad(() => (c?.lessonId ? api<Lesson>(`/lessons/${c.lessonId}`).catch(() => null) : Promise.resolve(null)), [c?.lessonId]);
  const l = lesson.data?.id === c?.lessonId ? lesson.data : null;
  const length = c ? classMinutes(c) : null;
  const open = data.classes.filter((x) => x.status === 'planned');
  const unplanned = open.filter((x) => !x.lessonId).length;
  const marks = data.toMark.reduce((s, m) => s + m.pending, 0);
  const others = open.filter((x) => x.id !== c?.id).slice(0, 4);
  const day = (x: Class) => (x.scheduledOn.slice(0, 10) === data.today ? 'Today' : fmtDate(x.scheduledOn));
  const when = c ? [day(c), c.startTime].filter(Boolean).join(', ') : '';
  const planUrl = c ? `/plan?group=${c.groupId}&class=${c.id}` : '/plan';

  return (
    <div className="phone">
      <h1>{greet()}, {me?.user.displayName.split(' ')[0]}</h1>
      <p className="muted">{fmtDate(data.today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>

      {!focus || !c ? (
        <section className="now-card">
          <h2>No classes in the next 7 days</h2>
          <p>Schedule your next class, or plan one now and choose its date later.</p>
          <div className="acts"><Link className="btn go" to="/classes#new">Schedule a class</Link><Link className="btn" to="/plan">Plan a class</Link></div>
        </section>
      ) : (
        <section className="now-card">
          <p className="small">{{ before: 'Next class', during: 'In class now', after: 'Class finished', later: 'Next class' }[focus.moment]}: {focus.moment === 'during' && c.endTime ? `until ${c.endTime}` : when}</p>
          <h2>{c.groupName}</h2>
          {focus.moment === 'after' ? <p>Take attendance and write down what happened while it is fresh.</p>
            : !c.lessonId ? <p>This class has no plan yet.</p>
            : <p>{l?.objective ? <>Goal: {l.objective}</> : c.lessonTitle}</p>}
          {focus.moment !== 'after' && l && l.activities.length > 0 && (
            <>
              <Stairway activities={l.activities} minutes={length} label={`${fmtMinutes(l.totalMinutes)} planned${length ? ` of ${fmtMinutes(length)}` : ''}`} />
              <p className="small">{fmtMinutes(l.totalMinutes)} planned{length ? ` of ${fmtMinutes(length)}` : ''}</p>
            </>
          )}
          <div className="acts">
            {focus.moment === 'after' ? <Link className="btn go" to={`/classes/${c.id}`}>Close this class</Link>
              : !c.lessonId ? <><Link className="btn go" to={planUrl}>Plan this class</Link>{focus.moment === 'during' && <Link className="btn" to={`/classes/${c.id}`}>Take attendance</Link>}</>
              : focus.moment === 'later' ? <Link className="btn go" to={planUrl}>Review the plan</Link>
              : <><Link className="btn go" to={`/classes/${c.id}/present`}>Start class</Link><Link className="btn" to={focus.moment === 'during' ? `/classes/${c.id}` : planUrl}>{focus.moment === 'during' ? 'Take attendance' : 'Review the plan'}</Link></>}
          </div>
        </section>
      )}

      <nav className="tiles" aria-label="Your work">
        <Link to={unplanned && !c?.lessonId ? planUrl : '/plan'}><h2>Prepare</h2><span>{unplanned ? `${count(unplanned, 'class', 'classes')} without a plan` : open.length ? 'This week is planned' : 'Course goals and lessons'}</span></Link>
        <Link to="/classes"><h2>Teach</h2><span>{open.length ? `${count(open.length, 'class', 'classes')} this week` : 'Nothing scheduled'}</span></Link>
        <Link to="/mark"><h2>Mark</h2><span>{marks ? `${count(marks, 'answer', 'answers')} waiting` : 'Nothing waiting'}</span></Link>
        <Link to="/students"><h2>Students</h2><span>{data.attention.length ? `${data.attention.length} worth a closer look` : 'No one stands out'}</span></Link>
      </nav>

      {others.length > 0 && (
        <section>
          <h2>Coming up</h2>
          <ul className="list">{others.map((x) => (
            <li key={x.id}><Link className="list-link" to={x.lessonId ? `/classes/${x.id}` : `/plan?group=${x.groupId}&class=${x.id}`}>
              <strong>{[day(x), x.startTime].filter(Boolean).join(', ')}</strong><span className={`pill ${x.lessonId ? 'ready' : 'draft'}`}>{x.lessonId ? 'Planned' : 'No plan yet'}</span>
              <span className="muted small">{x.groupName}</span>
            </Link></li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}
