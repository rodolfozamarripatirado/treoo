import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, type Lesson } from '../api';
import { TreoSays } from '../components/Treo';
import { Roll, countHere, rollRecords, startRoll, type Att, type RollStudent } from '../components/Roll';
import { ErrorNote, Loading } from '../components/ui';
import { clock, useLeft } from '../components/Countdown';
import { useTeacherLive } from '../components/useLive';
import { useLoad } from '../session';

export interface ClassInfo { id: string; status: string; topic: string | null; group: { id: string; name: string }; lesson: Lesson | null; sharedNotes: string | null; privateNotes: string | null; shareBoard: number; hasBoard: boolean; shareMaterial: number; publishedAt: string | null; roster: RollStudent[] }

/** Where the teacher is in the class. Kept on the phone so a locked screen or a call loses nothing. */
interface Place { step: number; since: number }
const key = (id: string) => `treoo-teach:${id}`;
const readPlace = (id: string): Place => { try { const p = JSON.parse(localStorage.getItem(key(id)) ?? '') as Place; return Number.isInteger(p.step) && Date.now() - p.since < 6 * 3600_000 ? p : { step: -1, since: 0 }; } catch { return { step: -1, since: 0 }; } };
export const forgetPlace = (id: string) => { try { localStorage.removeItem(key(id)); } catch { /* storage may be blocked */ } };

/** Running a class from the phone: who is here, then one activity at a time. Private to the teacher. */
export function Teach() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { data, error } = useLoad(() => api<ClassInfo>(`/sessions/${id}`), [id]);
  const [place, setPlace] = useState(() => readPlace(id));
  const [roll, setRoll] = useState<Record<string, Att | null>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [now, setNow] = useState(Date.now);
  useEffect(() => { if (data) setRoll(startRoll(data.roster)); }, [data]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(t); }, []);
  // Keep the screen on while teaching, where the phone allows it.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null, off = false;
    const get = () => { if (document.visibilityState === 'visible') void navigator.wakeLock?.request('screen').then((l) => { if (off) void l.release(); else lock = l; }).catch(() => undefined); };
    get(); document.addEventListener('visibilitychange', get);
    return () => { off = true; document.removeEventListener('visibilitychange', get); void lock?.release(); };
  }, []);

  if (error) return <main className="teach"><ErrorNote msg={error} /><Link className="btn" to="/today">Home</Link></main>;
  if (!data) return <main className="teach"><Loading /></main>;
  const acts = data.lesson?.activities ?? [];
  const go = (step: number) => { const p = { step, since: Date.now() }; setPlace(p); setNow(Date.now()); setPicked([]); window.scrollTo(0, 0); try { localStorage.setItem(key(id), JSON.stringify(p)); } catch { /* storage may be blocked */ } };
  const step = Math.min(place.step, acts.length - 1);
  const act = step >= 0 ? acts[step] : null;

  const begin = async () => {
    setBusy(true); setErr(null);
    try {
      await api(`/sessions/${id}/attendance`, { method: 'PUT', body: { records: rollRecords(roll) } });
      if (acts.length) go(0); else nav(`/classes/${id}/close`);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  if (data.status === 'cancelled') return <main className="teach"><h1>This class is cancelled</h1><Link className="btn primary" to="/today">Home</Link></main>;
  if (!act) {
    const open = Object.values(roll).filter((v) => !v).length;
    return (
      <main className="teach">
        <header><Link to="/today">Home</Link><span>{data.group.name}</span></header>
        <h1>Who’s here?</h1>
        <p className="muted">Tap a name to change it.</p>
        {data.roster.length ? <Roll roster={data.roster} value={roll} onChange={setRoll} /> : <p>This group has no students yet.</p>}
        <footer>
          <ErrorNote msg={err} />
          {!acts.length && <p className="muted">This class has no plan. You can still take attendance and write how it went.</p>}
          {!acts.length && <Link className="btn wide" to={`/classes/${id}/tools`}>Class tools</Link>}
          <button className="btn primary wide" disabled={busy} onClick={begin}>{busy ? 'Saving…' : `${countHere(roll)} here${open ? `, ${open} not marked` : ''}. ${acts.length ? 'Start class' : 'Continue'}`}</button>
        </footer>
      </main>
    );
  }

  const left = act.durationMinutes ? Math.ceil(act.durationMinutes - (now - place.since) / 60_000) : null;
  const next = acts[step + 1];
  const here = data.roster.filter((s) => roll[s.id] === 'present' || roll[s.id] === 'late');
  const pick = () => { const fresh = here.filter((s) => !picked.includes(s.displayName)); const from = fresh.length ? fresh : here; const s = from[Math.floor(Math.random() * from.length)]; if (s) setPicked(fresh.length ? [...picked, s.displayName] : [s.displayName]); };
  const check = !next && data.lesson?.teacherGuide?.goalCheck;
  return (
    <main className="teach">
      <header><Link to="/today">Home</Link><button onClick={() => go(-1)}>Who’s here</button></header>
      <div className="stairs" role="img" aria-label={`Step ${step + 1} of ${acts.length}`}>{acts.map((_, i) => <i key={i} className={i < step ? 'done' : i === step ? 'now' : ''} style={{ height: 12 + ((i + 1) / acts.length) * 34 }} />)}</div>
      <p className="muted teach-kind">{act.kind ?? `Step ${step + 1}`}</p>
      <h1>{act.title || 'Activity'}</h1>
      {act.instructions && <p className="teach-do">{act.instructions}</p>}
      {check && <p className="teach-check"><strong>They got it if</strong> {check}</p>}
      {picked.length > 0 && <TreoSays key={picked.length} mood="tell" role="status">{`${picked[picked.length - 1]}, your turn!`}</TreoSays>}
      <footer>
        <div className="teach-bar">
          {left != null && <span className={left < 0 ? 'over' : ''}><b>{Math.abs(left)}</b> min {left < 0 ? 'over' : 'left'}</span>}
        </div>
        <div className="teach-two">
          {here.length > 1 && <button className="btn" onClick={pick}>Pick a student</button>}
          <ToolsLink id={id} />
        </div>
        {next ? <button className="btn primary wide" onClick={() => go(step + 1)}>Next: {next.kind ?? next.title ?? 'activity'}</button>
          : <button className="btn primary wide" onClick={() => nav(`/classes/${id}/close`)}>Finish class</button>}
        {step > 0 && <button className="btn quiet wide" onClick={() => go(step - 1)}>Go back a step</button>}
      </footer>
    </main>
  );
}

/** The way to the board, the timer and the pairs. While a timer runs, it shows the time left. */
function ToolsLink({ id }: { id: string }) {
  const timer = useTeacherLive(id, 5000).data?.timer ?? null;
  const left = useLeft(timer);
  return <Link className={`btn ${timer ? 'timing' : ''}`} to={`/classes/${id}/tools${timer ? '?tool=timer' : ''}`}>{timer ? (left ? `Timer ${clock(left)}` : 'Time’s up') : 'Class tools'}</Link>;
}
