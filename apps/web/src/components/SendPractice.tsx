import { useState } from 'react';
import { api, ApiError } from '../api';
import { useLoad } from '../session';
import { Treo } from './Treo';
import { AiPill, ErrorNote } from './ui';

type Item = { type: 'single_choice'; prompt: string; options: string[]; answer: number } | { type: 'gap_fill' | 'short_answer'; prompt: string };
const GAP = /(\{\{[^{}]+\}\})/;
const inAWeek = () => { const d = new Date(); d.setDate(d.getDate() + 7); return d.toLocaleDateString('en-CA'); };

/** After a class: five short questions on what was taught, checked by the teacher and sent to every student. */
export function SendPractice({ sessionId }: { sessionId: string }) {
  const { data } = useLoad(() => api<{ sent: number }>(`/homework/${sessionId}`), [sessionId]);
  const [items, setItems] = useState<Item[] | null>(null);
  const [origin, setOrigin] = useState<string | null>(null);
  const [checked, setChecked] = useState(true);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr(null);
    try { await fn(); } catch (e) { if (e instanceof ApiError && e.status === 409) setSent(true); else setErr((e as Error).message); } finally { setBusy(false); }
  };
  const suggest = () => run(async () => { const d = await api<{ items: Item[]; origin: string; checked: boolean }>(`/homework/${sessionId}/suggest`, { method: 'POST' }); setItems(d.items); setOrigin(d.origin); setChecked(d.checked); });
  const send = () => run(async () => {
    await api(`/homework/${sessionId}`, { body: { dueOn: inAWeek(), items: items!.map((x) => ({ type: x.type, prompt: x.prompt, topic: null, points: x.type === 'short_answer' ? 2 : 1, ...(x.type === 'single_choice' ? { options: x.options, correctAnswer: x.answer } : {}) })) } });
    setSent(true); setItems(null);
  });

  if (!data) return null;
  if (sent || data.sent > 0) return <p className="muted">Practice sent. Your students have it in Tasks.</p>;
  if (!items) return <><button className="btn wide" disabled={busy} onClick={suggest}>{busy ? 'Writing five questions…' : 'Send a short practice'}</button>{busy && <div className="treo-wait"><Treo mood="think" /><p className="muted">You’ll check them before they go out.</p></div>}<ErrorNote msg={err} /></>;
  return (
    <section className="send-practice" aria-label="Practice to send">
      <div className="row"><h2>Check before you send</h2><AiPill origin={origin} /></div>
      <p>{checked ? 'The AI can be wrong. Read each marked answer and remove any that is not right.' : 'These answers were not double-checked. Read each one carefully and remove any that is not right.'}</p>
      <ol>
        {items.map((x, i) => (
          <li key={x.prompt + i}>
            <div>
              <p>{x.prompt.split(GAP).map((part, k) => GAP.test(part) ? <mark key={k}>{part.slice(2, -2).split('|').join(' / ')}</mark> : part)}</p>
              {x.type === 'single_choice' && <ul>{x.options.map((o, k) => <li key={k}>{k === x.answer ? <mark>{o}</mark> : o}</li>)}</ul>}
              {x.type === 'short_answer' && <p className="muted">You mark this one.</p>}
            </div>
            <button className="btn quiet" aria-label={`Remove question ${i + 1}`} onClick={() => setItems(items.filter((_, k) => k !== i))}>Remove</button>
          </li>
        ))}
      </ol>
      <ErrorNote msg={err} />
      <button className="btn primary wide" disabled={busy || !items.length} onClick={send}>{busy ? 'Sending…' : `I’ve checked, send ${items.length}`}</button>
      <button className="btn quiet wide" disabled={busy} onClick={() => setItems(null)}>Not now</button>
    </section>
  );
}
