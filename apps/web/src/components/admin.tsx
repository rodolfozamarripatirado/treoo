import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ErrorNote } from './ui';

export interface TeacherStats {
  id: string; displayName: string; status: string; englishLevel: string | null; groups: number; students: number;
  classes: number; minutes: number; absences: number; attendanceRate: number | null;
  growth: number | null; growthStudents: number; observation: number | null; observations: number; lastObservedOn: string | null;
  feedback: number | null; feedbackStudents: number;
}

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const hours = (min: number) => `${Math.round(min / 6) / 10} h`;
export const money = (cents: number, currency: string) => new Intl.NumberFormat('en-IE', { style: 'currency', currency }).format(cents / 100);
export const points = (n: number | null) => (n === null ? '—' : `${n > 0 ? '+' : ''}${n}`);
export const monthName = (m: string, year = true) => new Date(`${m}-15T12:00:00`).toLocaleDateString('en-GB', year ? { month: 'long', year: 'numeric' } : { month: 'short' });
export const shiftMonth = (m: string, n: number) => { const [y, k] = m.split('-').map(Number) as [number, number]; return new Date(Date.UTC(y, k - 1 + n, 1)).toISOString().slice(0, 7); };
/** "18", "18.5" or "18,50" to cents; null when it is not an amount. */
export const toCents = (v: string) => { const t = v.trim().replace(',', '.'); return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : null; };

/** What the academy's own class observations say, in one word. */
export const levelOf = (avg: number | null) => avg === null ? 'Not observed yet' : avg >= 4.5 ? 'Outstanding' : avg >= 3.5 ? 'Solid' : avg >= 2.5 ? 'Growing' : 'Needs support';
export const STATUS: Record<string, string> = { active: 'Active', on_leave: 'On leave', ended: 'Left' };

const TINTS = ['#a9dcff', '#ffd84d', '#ffb3a1', '#a5e8c4', '#d6cbff'];
export function Face({ id, name, big }: { id: string; name: string; big?: boolean }) {
  const n = [...id].reduce((s, c) => s + c.charCodeAt(0), 0);
  return <span className={`face${big ? ' big' : ''}`} style={{ background: TINTS[n % TINTS.length] }} aria-hidden="true">{name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('')}</span>;
}

/** Treoo itself: the steps of the logo, with a face. */
export const Pal = () => (
  <svg className="pal" viewBox="0 0 260 190" aria-hidden="true"><ellipse cx="130" cy="178" rx="100" ry="9" fill="#1a37b4" /><path d="M34 176v-44a12 12 0 0112-12h34V84a12 12 0 0112-12h40V30a12 12 0 0112-12h70a12 12 0 0112 12v146z" fill="#ffe45c" /><path d="M196 18h18a12 12 0 0112 12v146h-30z" fill="#edc72e" /><g fill="#1b2340"><ellipse cx="152" cy="62" rx="7" ry="10" /><ellipse cx="184" cy="62" rx="7" ry="10" /></g><path d="M154 86c6 11 22 11 28 0" fill="none" stroke="#1b2340" strokeWidth="6" strokeLinecap="round" /></svg>
);

/** A number, what it is, and one line that says where it comes from. */
export function Stat({ label, value, note, to }: { label: string; value: ReactNode; note: string; to?: string }) {
  const body = <><span className="stat-label">{label}</span><strong>{value}</strong><span className="stat-note">{note}</span></>;
  return to ? <Link className="stat" to={to}>{body}</Link> : <div className="stat">{body}</div>;
}

export const Bar = ({ value, max = 100, label }: { value: number; max?: number; label: string }) => (
  <span className="bar" role="img" aria-label={label} title={label}><span style={{ width: `${max ? Math.min(100, (100 * value) / max) : 0}%` }} /></span>
);

/** One column per month. Every value is written, so nothing depends on hovering. */
export function Columns({ data, what }: { data: { month: string; value: number; label: string }[]; what: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const first = data.findIndex((d) => d.value); // Months before the school's first class say nothing.
  if (first < 0) return <p className="muted">Nothing to show yet.</p>;
  data = data.slice(first);
  return (
    <div className="columns" role="list" aria-label={what}>
      {data.map((d) => (
        <div key={d.month} role="listitem" title={`${monthName(d.month)}: ${d.label}`} aria-label={`${monthName(d.month)}: ${d.label}`}>
          <span className="column"><b>{d.value ? d.label : '0'}</b><i style={{ height: Math.round((150 * d.value) / max) }} /></span>
          <span className="muted small">{monthName(d.month, false)}</span>
        </div>
      ))}
    </div>
  );
}

export interface Change { key: string; name: ReactNode; text: string; first: number | null; last: number | null }
/** First and latest assessment on the same 0–100 line. */
export function ChangeList({ rows }: { rows: Change[] }) {
  return (
    <div className="changes">
      <div className="legend small muted"><span><i className="dot-first" />First test</span><span><i className="dot-last" />Latest test</span></div>
      {rows.map((r) => (
        <div key={r.key} className="change">
          <span className="change-name">{r.name}</span>
          {r.first === null || r.last === null ? <span className="muted small change-none">Needs two tests to compare</span> : <>
            <span className="track" role="img" aria-label={`${r.text}: from ${r.first}% to ${r.last}%`} title={`From ${r.first}% to ${r.last}%`}>
              <i className="span" style={{ left: `${Math.min(r.first, r.last)}%`, width: `${Math.abs(r.last - r.first)}%` }} />
              <i className="dot-first" style={{ left: `${r.first}%` }} /><i className="dot-last" style={{ left: `${r.last}%` }} />
            </span>
            <b>{points(r.last - r.first)}</b>
          </>}
        </div>
      ))}
    </div>
  );
}

/** Month chosen in the address, so Back and links keep it. */
export function useMonth(fallback: string): [string, (m: string) => void] {
  const [q, set] = useSearchParams();
  const m = q.get('month');
  return [m && /^20\d{2}-(0[1-9]|1[0-2])$/.test(m) ? m : fallback, (v) => set({ month: v }, { replace: true })];
}
export function Stepper({ label, onPrev, onNext, nextDisabled, unit }: { label: string; onPrev: () => void; onNext: () => void; nextDisabled?: boolean; unit: string }) {
  return (
    <div className="stepper">
      <button onClick={onPrev} aria-label={`Previous ${unit}`}>‹</button><strong aria-live="polite">{label}</strong><button onClick={onNext} disabled={nextDisabled} aria-label={`Next ${unit}`}>›</button>
    </div>
  );
}

/** Form inside a dialog: one title, one main button, errors where the person is looking. */
export function DialogForm({ title, action, onSubmit, onClose, children, disabled }: { title: string; action: string; onSubmit: () => Promise<void>; onClose: () => void; children: ReactNode; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <form className="stack dialog-form" onSubmit={async (e) => {
      e.preventDefault(); setErr(null); setBusy(true);
      try { await onSubmit(); } catch (x) { setErr((x as Error).message); setBusy(false); }
    }}>
      <h2>{title}</h2>
      {children}
      <ErrorNote msg={err} />
      <div className="row"><button className="btn primary" disabled={busy || disabled}>{action}</button><button type="button" className="btn quiet" onClick={onClose}>Cancel</button></div>
    </form>
  );
}

export interface Background { phone: string; englishLevel: string; certifications: string; experienceYears: string }
export const toBackground = (p: { phone: string | null; englishLevel: string | null; certifications: string[]; experienceYears: number | null }): Background =>
  ({ phone: p.phone ?? '', englishLevel: p.englishLevel ?? '', certifications: p.certifications.join(', '), experienceYears: p.experienceYears?.toString() ?? '' });
export const fromBackground = (b: Background) => ({
  phone: b.phone || null, englishLevel: b.englishLevel || null, certifications: b.certifications.split(',').map((x) => x.trim()).filter(Boolean),
  experienceYears: b.experienceYears === '' ? null : Number(b.experienceYears),
});
export function BackgroundFields({ v, set }: { v: Background; set: (p: Partial<Background>) => void }) {
  return (
    <>
      <div className="grid-2">
        <label className="field">English level<select value={v.englishLevel} onChange={(e) => set({ englishLevel: e.target.value })}><option value="">Not set</option>{['B1', 'B2', 'C1', 'C2', 'Native'].map((x) => <option key={x}>{x}</option>)}</select></label>
        <label className="field">Years teaching<input type="number" min={0} max={70} value={v.experienceYears} onChange={(e) => set({ experienceYears: e.target.value })} /></label>
      </div>
      <label className="field">Certificates <span className="hint">Separate them with commas, e.g. CELTA, TEFL</span><input value={v.certifications} onChange={(e) => set({ certifications: e.target.value })} /></label>
      <label className="field">Phone<input type="tel" value={v.phone} onChange={(e) => set({ phone: e.target.value })} /></label>
    </>
  );
}
