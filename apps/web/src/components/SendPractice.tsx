import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { useLoad } from '../session';
import { QuestionCheck, type Checked } from './Exercises';
import { Treo } from './Treo';
import { AiPill, ErrorNote } from './ui';

type Item = { type: 'single_choice'; prompt: string; options: string[]; answer: number } | { type: 'gap_fill' | 'short_answer'; prompt: string };
const toCheck = (x: Item): Checked => ({ type: x.type, prompt: x.prompt, topic: null, points: x.type === 'short_answer' ? 2 : 1, keep: true, ...(x.type === 'single_choice' ? { options: x.options, correctAnswer: x.answer } : {}) });
const inAWeek = () => { const d = new Date(); d.setDate(d.getDate() + 7); return d.toLocaleDateString('en-CA'); };

/** After a class: five short questions on what was taught, checked by the teacher and sent to every student. */
export function SendPractice({ sessionId }: { sessionId: string }) {
  const { data } = useLoad(() => api<{ sent: number }>(`/homework/${sessionId}`), [sessionId]);
  const [items, setItems] = useState<Checked[] | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const top = useRef<HTMLElement>(null);
  const open = !!items;
  useEffect(() => { if (open) top.current?.scrollIntoView({ block: 'start' }); }, [open]);
  const [origin, setOrigin] = useState<string | null>(null);
  const [checked, setChecked] = useState(true);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const kept = (items ?? []).filter((x) => x.keep);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr(null);
    try { await fn(); } catch (e) { if (e instanceof ApiError && e.status === 409) setSent(true); else setErr((e as Error).message); } finally { setBusy(false); }
  };
  const suggest = () => run(async () => { const d = await api<{ items: Item[]; origin: string; checked: boolean }>(`/homework/${sessionId}/suggest`, { method: 'POST' }); setItems(d.items.map(toCheck)); setEditing(null); setOrigin(d.origin); setChecked(d.checked); });
  const send = () => run(async () => {
    await api(`/homework/${sessionId}`, { body: { dueOn: inAWeek(), items: kept.map(({ keep: _k, ...x }) => x) } });
    setSent(true); setItems(null);
  });

  if (!data) return null;
  if (sent || data.sent > 0) return <p className="muted">Practice sent. Your students have it in Tasks.</p>;
  if (!items) return <><button className="btn wide" disabled={busy} onClick={suggest}>{busy ? 'Writing five questions…' : 'Send a short practice'}</button>{busy && <div className="treo-wait"><Treo mood="think" /><p className="muted">You’ll check them before they go out.</p></div>}<ErrorNote msg={err} /></>;
  return (
    <section ref={top} className="send-practice" aria-label="Practice to send">
      <div className="row"><h2>Check before you send</h2><AiPill origin={origin} /></div>
      <p>{checked ? 'The AI can be wrong. Read each marked answer. Change or remove any that is not right.' : 'These answers were not double-checked. Read each one carefully. Change or remove any that is not right.'}</p>
      <QuestionCheck items={items} onChange={setItems} editing={editing} onEditing={setEditing} />
      <ErrorNote msg={err} />
      <button className="btn primary wide" disabled={busy || editing !== null || !kept.length} onClick={send}>{busy ? 'Sending…' : editing !== null ? 'Finish your change first' : kept.length ? `Send ${kept.length} question${kept.length > 1 ? 's' : ''}` : 'Nothing to send'}</button>
      <button className="btn quiet wide" disabled={busy} onClick={() => setItems(null)}>Not now</button>
    </section>
  );
}
