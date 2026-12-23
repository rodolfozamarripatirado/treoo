import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtDate, type Person } from '../../api';
import { DialogForm, Face, Stepper, count, hours, money, monthName, shiftMonth, toCents, useMonth } from '../../components/admin';
import { Dialog, ErrorNote, Loading, useToast } from '../../components/ui';
import { useLoad } from '../../session';

interface Line { teacherId: string; teacherName: string; classes: number; classMinutes: number; extraMinutes: number; items: { label: string; amountCents: number }[]; totalCents: number; warnings: string[] }
interface Pay {
  month: string; currency: string; lines: Line[]; totalCents: number; adjustments: { id: string; teacherId: string; label: string; amountCents: number }[];
  status: 'open' | 'approved' | 'paid'; approvedAt: string | null; approvedBy: string | null; paidAt: string | null; liveTotalCents: number; changedSince: boolean;
}
const CURRENCIES = ['EUR', 'USD', 'GBP', 'MXN', 'COP', 'ARS', 'CLP', 'PEN', 'BRL', 'CAD'];
const STEPS = [['open', 'Check hours'], ['approved', 'Approve'], ['paid', 'Pay']] as const;

/** The teacher of a line. Someone removed from the school has no page to open. */
const Who = ({ l, gone, children }: { l: Line; gone: boolean; children: ReactNode }) =>
  gone ? <span className="who">{children}</span> : <Link className="who" to={`/teachers/${l.teacherId}`}>{children}</Link>;

export function Payroll() {
  const now = new Date().toISOString().slice(0, 7);
  const [month, setMonth] = useMonth(now);
  const { data: p, error, reload } = useLoad(() => api<Pay>(`/staff/payroll?month=${month}`), [month]);
  const former = useLoad(() => api<Person[]>('/people/former'), []);
  const gone = new Set(former.data?.map((x) => x.id));
  const [adding, setAdding] = useState<Line | null>(null);
  const [approving, setApproving] = useState(false);
  const [paying, setPaying] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { toast, node } = useToast();
  const act = async (fn: () => Promise<unknown>, msg: string) => { setErr(null); try { await fn(); toast(msg); } catch (e) { setErr((e as Error).message); } finally { reload(); } };
  const ready = p && p.month === month ? p : null;
  // The step that comes next: an approved month waits for its payment.
  const at = ready ? { open: 0, approved: 2, paid: 3 }[ready.status] : 0;
  const issues = ready?.lines.filter((l) => l.warnings.length).length ?? 0;
  const approve = () => api(`/staff/payroll/${month}/approve`, { body: { totalCents: ready!.totalCents } });

  return (
    <div className="adm">
      <div className="adm-head"><h1>Payroll</h1><Stepper unit="month" label={monthName(month)} onPrev={() => setMonth(shiftMonth(month, -1))} onNext={() => setMonth(shiftMonth(month, 1))} nextDisabled={month >= now} /></div>
      <ErrorNote msg={error ?? err} />
      {!ready ? !error && <Loading /> : <>
        <section className="pay-top">
          <div><span>Total before tax</span><strong>{money(ready.totalCents, ready.currency)}</strong><span>{count(ready.lines.filter((l) => l.totalCents).length, 'teacher')}</span></div>
          <ol className="steps3">{STEPS.map(([k, text], i) => <li key={k} className={i < at ? 'done' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}>{text}</li>)}</ol>
          <div className="row">
            {ready.status === 'open' && <button className="btn go" disabled={!ready.lines.length} onClick={() => setApproving(true)}>Approve {monthName(month, false)}</button>}
            {ready.status === 'approved' && <><button className="btn go" onClick={() => setPaying(true)}>Mark as paid</button><button className="btn ghost" onClick={() => act(() => api(`/staff/payroll/${month}/reopen`, { method: 'POST' }), 'Open for changes')}>Reopen</button></>}
            {ready.status === 'paid' && <span>Paid on {fmtDate(ready.paidAt!, { day: 'numeric', month: 'long' })}</span>}
          </div>
        </section>
        {ready.changedSince && <div className="notice warn"><p>Hours or pay changed after this month was approved. It would now be {money(ready.liveTotalCents, ready.currency)}. {ready.status === 'approved' ? 'Reopen it to use the new amounts.' : 'Add the difference to the next month.'}</p></div>}

        <section className="card">
          {ready.lines.length === 0 ? <p className="muted">No teachers to pay this month.</p> : ready.lines.map((l) => (
            <article key={l.teacherId} className="pay-line">
              <Who l={l} gone={gone.has(l.teacherId)}><Face id={l.teacherId} name={l.teacherName} /><span><b>{l.teacherName}</b><span className="muted small">{count(l.classes, 'class', 'classes')}, {hours(l.classMinutes + l.extraMinutes)}{gone.has(l.teacherId) && ', no longer in the school'}</span></span></Who>
              <div className="pay-items">
                {l.items.map((i, n) => {
                  const a = ready.status === 'open' ? ready.adjustments.filter((x) => x.teacherId === l.teacherId)[n - (l.items.length - ready.adjustments.filter((x) => x.teacherId === l.teacherId).length)] : undefined;
                  return <div key={n}><span>{i.label}{a && <button className="link" onClick={() => act(() => api(`/staff/payroll/adjustments/${a.id}`, { method: 'DELETE' }), 'Removed')}>Remove</button>}</span><span>{money(i.amountCents, ready.currency)}</span></div>;
                })}
                {!l.items.length && <div className="muted">Nothing to pay</div>}
                {l.warnings.map((w) => <p key={w} className="warn-line">{w}{ready.status === 'open' && (/confirmed/.test(w) ? <> <Link to="/attendance">Confirm classes</Link></> : /No pay agreed/.test(w) && !gone.has(l.teacherId) ? <> <Link to={`/teachers/${l.teacherId}`}>Set pay</Link></> : null)}</p>)}
              </div>
              <strong className="num">{money(l.totalCents, ready.currency)}</strong>
              {ready.status === 'open' ? <button className="btn quiet" onClick={() => setAdding(l)} aria-label={`Add amount for ${l.teacherName}`}>Add amount</button> : <span />}
            </article>
          ))}
        </section>
        <div className="row foot">
          <a className="btn" href={`/api/staff/payroll?month=${month}&format=csv`}>Download for Excel</a>
          <label className="row small">Currency <select style={{ width: 'auto' }} value={ready.currency} disabled={ready.status !== 'open'} onChange={(e) => act(() => api('/staff/settings', { method: 'PUT', body: { currency: e.target.value } }), 'Currency saved. Amounts are not converted')}>{[...new Set([ready.currency, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}</select></label>
          <span className="muted small">Hours come from classes marked as taught. Treoo does not calculate taxes.</span>
        </div>
        <Dialog open={approving} onClose={() => setApproving(false)} label="Approve payroll">
          <DialogForm title={`Approve ${monthName(month)}?`} action={`Approve ${money(ready.totalCents, ready.currency)}`} onClose={() => setApproving(false)} onSubmit={async () => { await approve(); setApproving(false); reload(); toast('Month approved'); }}>
            <p>The amounts stay fixed. You can reopen the month until you mark it as paid.</p>
            {month === now && <p>This month is not over. Classes taught from now on will not be included.</p>}
            {issues > 0 && <p><b>{count(issues, 'teacher has', 'teachers have')} something to check.</b> You can still approve.</p>}
          </DialogForm>
        </Dialog>
        <Dialog open={paying} onClose={() => setPaying(false)} label="Mark as paid">
          <DialogForm title={`Did you pay ${monthName(month)}?`} action="Yes, mark as paid" onClose={() => setPaying(false)} onSubmit={async () => { await api(`/staff/payroll/${month}/paid`, { method: 'POST' }); setPaying(false); reload(); toast('Marked as paid'); }}>
            <p>Treoo does not send money. This only records that you paid {money(ready.totalCents, ready.currency)}, and it cannot be undone.</p>
          </DialogForm>
        </Dialog>
        <Dialog open={!!adding} onClose={() => setAdding(null)} label="Add an amount">{adding && <Amount line={adding} month={month} currency={ready.currency} onClose={() => setAdding(null)} onDone={() => { setAdding(null); reload(); toast('Amount added'); }} />}</Dialog>
      </>}
      {node}
    </div>
  );
}

function Amount({ line, month, currency, onClose, onDone }: { line: Line; month: string; currency: string; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ sign: 1, amount: '', label: '' });
  const cents = toCents(v.amount);
  return (
    <DialogForm title={`Add an amount for ${line.teacherName}`} action="Add amount" onClose={onClose} disabled={!cents || !v.label.trim()}
      onSubmit={async () => { await api('/staff/payroll/adjustments', { body: { teacherId: line.teacherId, month, label: v.label, amountCents: v.sign * cents! } }); onDone(); }}>
      <div className="choices two">{([[1, 'Pay more'], [-1, 'Take off']] as const).map(([s, text]) => <label key={s} className="choice"><input type="radio" name="sign" checked={v.sign === s} onChange={() => setV({ ...v, sign: s })} />{text}</label>)}</div>
      <label className="field">Amount in {currency}<input inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} /></label>
      <label className="field">Reason<input value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} /></label>
    </DialogForm>
  );
}
