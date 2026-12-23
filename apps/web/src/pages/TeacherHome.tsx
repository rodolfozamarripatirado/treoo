import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtDate } from '../api';
import markArt from '../art/mark.svg';
import prepareArt from '../art/prepare.svg';
import studentsArt from '../art/students.svg';
import teachArt from '../art/teach.svg';
import { AskField } from '../components/Ask';
import { Treo, TreoSays } from '../components/Treo';
import { AiPill } from '../components/ui';
import { useSession } from '../session';
import type { Dash } from './Today';

type Class = Dash['classes'][number];
type Moment = 'before' | 'during' | 'after' | 'later';
interface Answer { reply: string; to: string | null; action: string | null; origin: string | null }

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

/** The single next thing to do. */
function nextStep(d: Dash, now: string): { title: string; detail: string; label: string; to: string } {
  const f = pickFocus(d, now);
  const marks = d.toMark.reduce((s, m) => s + m.pending, 0);
  const mark = { title: `Mark ${marks} ${marks === 1 ? 'answer' : 'answers'}`, detail: 'I’ll suggest a mark for each one', label: 'Mark', to: '/mark' };
  if (!f) return marks ? mark : { title: 'No classes this week', detail: 'Add your next one', label: 'Add', to: '/classes#new' };
  const { c, moment } = f;
  const plan = `/plan?group=${c.groupId}&class=${c.id}`;
  const at = moment === 'later' ? [fmtDate(c.scheduledOn), c.startTime].filter(Boolean).join(', ') : c.startTime ? `Today, ${c.startTime}` : 'Today';
  if (moment === 'after') return { title: 'How did it go?', detail: c.groupName, label: 'Tell me', to: `/classes/${c.id}/close` };
  if (moment === 'during') return { title: 'In class now', detail: c.groupName, label: 'Open', to: `/classes/${c.id}/teach` };
  if (!c.lessonId) return { title: 'Plan your next class', detail: `${c.groupName}. ${at}`, label: 'Plan it', to: plan };
  if (moment === 'before') return { title: at, detail: `${c.groupName}. Your class is ready`, label: 'Start', to: `/classes/${c.id}/teach` };
  return marks ? mark : { title: at, detail: `${c.groupName}. Your class is ready`, label: 'See it', to: plan };
}

/** The teacher's start page on a phone: say what you need, do the next thing, or open one of the four parts of the job. */
export function TeacherHome({ data }: { data: Dash }) {
  const { me } = useSession();
  const [now, setNow] = useState(nowHm);
  useEffect(() => { const t = setInterval(() => setNow(nowHm()), 30_000); return () => clearInterval(t); }, []);
  const [said, setSaid] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const ask = async (text: string) => {
    setSaid(text); setAnswer(null); setErr(null);
    try { setAnswer(await api<Answer>('/assistant/ask', { body: { text } })); } catch (e) { setErr((e as Error).message); }
  };

  const step = nextStep(data, now);
  const today = data.classes.find((c) => c.status === 'planned' && c.scheduledOn.slice(0, 10) === data.today && (!c.endTime || c.endTime > now));
  const toPlan = data.classes.find((c) => c.status === 'planned' && !c.lessonId);
  return (
    <div className="home">
      <section className="home-top">
        <div className="home-hi"><Treo mood={said ? 'rest' : listening ? 'listen' : 'hello'} /><h1>Hi {me?.user.displayName.split(' ')[0]}, what do you need?</h1></div>
        <AskField label="Tell Treoo what you need" placeholder="Plan a speaking class" busy={!!said && !answer && !err} onAsk={ask} onListen={setListening} />
      </section>
      {said ? (
        <section className="talk" aria-live="polite">
          <p className="mine">{said}</p>
          {err ? <TreoSays mood="oops" role="alert">{err}</TreoSays> : <TreoSays mood={answer ? 'tell' : 'think'}>{answer ? answer.reply : 'One moment…'}</TreoSays>}
          {answer?.origin === 'mock' && <AiPill origin="mock" />}
          <div className="stack">
            {answer?.to && <Link className="btn primary wide" to={answer.to} state={{ ask: said }}>{answer.action}</Link>}
            {(answer || err) && <button className="btn wide" onClick={() => setSaid(null)}>Close</button>}
          </div>
        </section>
      ) : (
        <>
          <Link className="next-card" to={step.to}><span><strong>{step.title}</strong>{step.detail}</span><b>{step.label}</b></Link>
          <nav className="big-tiles" aria-label="Your work">
            <Link className="t-prepare" to={toPlan ? `/plan?group=${toPlan.groupId}&class=${toPlan.id}` : '/plan'}><img src={prepareArt} alt="" />Prepare</Link>
            <Link className="t-teach" to={today ? `/classes/${today.id}/teach` : '/classes'}><img src={teachArt} alt="" />Teach</Link>
            <Link className="t-mark" to="/mark"><img src={markArt} alt="" />Mark</Link>
            <Link className="t-students" to="/students"><img src={studentsArt} alt="" />Students</Link>
          </nav>
        </>
      )}
    </div>
  );
}
