import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, fmtDate } from '../api';
import { ErrorNote, Loading } from '../components/ui';
import { useLoad } from '../session';

export interface PendingOpinion { sessionId: string; scheduledOn: string; topic: string | null; teacherName: string; rating: number | null; comment: string | null; canEdit: boolean }

const KEY = 'treoo.opinion.skipped';
/** "Not now" hides the reminder for that class on this device; the student is never chased. */
export const isSkipped = (id: string) => { try { return localStorage.getItem(KEY) === id; } catch { return false; } };
const skip = (id: string) => { try { localStorage.setItem(KEY, id); } catch { /* private browsing: it will ask again */ } };

const FACES = [['Bad', 'M9 24q7-8 14 0'], ['Not great', 'M9 23q7-4 14 0'], ['OK', 'M10 22h12'], ['Good', 'M9 20q7 6 14 0'], ['Great', 'M8 19q8 11 16 0z']] as const;

export function StudentOpinion() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, error } = useLoad(() => api<{ recent: PendingOpinion[] }>('/teacher-feedback'), []);
  const [picked, setPicked] = useState<number | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [state, setState] = useState<'open' | 'busy' | 'sent'>('open');
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  const c = data.recent.find((r) => r.sessionId === id);
  if (!c || !c.canEdit) return <div className="one"><h1>This class is closed for opinions</h1><p>You can give one during the week after a class, and change it the same day.</p><Link className="btn primary wide" to="/me">Go home</Link></div>;
  if (state === 'sent') return <div className="one"><h1>Thank you!</h1><p>Your opinion helps make the next classes better.</p><Link className="btn primary wide" to="/me">Go home</Link></div>;

  const rating = picked ?? c.rating;
  const comment = text ?? c.comment ?? '';
  const send = async () => {
    setState('busy'); setErr(null);
    try { await api(`/teacher-feedback/${c.sessionId}`, { method: 'PUT', body: { rating, comment } }); setState('sent'); }
    catch (e) { setErr((e as Error).message); setState('open'); }
  };
  return (
    <div className="one">
      <h1>How was your class with {c.teacherName.split(' ')[0]}?</h1>
      <p>{fmtDate(c.scheduledOn, { weekday: 'long', day: 'numeric', month: 'long' })}{c.topic ? `, ${c.topic}` : ''}</p>
      <div className="faces" role="radiogroup" aria-label="Your opinion">
        {FACES.map(([label, mouth], i) => (
          <label key={label}>
            <input type="radio" className="sr-only" name="rating" checked={rating === i + 1} onChange={() => setPicked(i + 1)} />
            <svg viewBox="0 0 32 32" aria-hidden="true"><rect x="1" y="1" width="30" height="30" rx="10" /><circle cx="11" cy="12.500" r="2" /><circle cx="21" cy="12.500" r="2" /><path d={mouth} /></svg>
            {label}
          </label>
        ))}
      </div>
      {rating && <label className="field">Anything to add? (optional)<textarea rows={3} maxLength={500} value={comment} onChange={(e) => setText(e.target.value)} /></label>}
      <p className="small">Your name is never shown with your opinion.</p>
      <ErrorNote msg={err} />
      <button className="btn primary wide" disabled={!rating || state === 'busy'} onClick={() => void send()}>{state === 'busy' ? 'Sending…' : 'Send opinion'}</button>
      <button className="btn quiet wide" onClick={() => { skip(c.sessionId); navigate('/me'); }}>Not now</button>
    </div>
  );
}
