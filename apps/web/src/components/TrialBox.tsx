import { useState } from 'react';
import { api, type Role } from '../api';
import { useLoad } from '../session';
import { ErrorNote } from './ui';

export interface TryStatus { enabled: boolean; trial: { host: boolean; code: string | null } | null }
export const tryBody = (role: Role, name: string) => ({ role, name: name.trim() || null, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
const SIDES: [Role, string][] = [['teacher', 'Teacher'], ['student', 'Student'], ['admin', 'School']];

/** For someone trying Treoo: look at the same school from another side, bring a student in, or start again. */
export function TrialBox({ role, folded }: { role: Role; folded?: boolean }) {
  const { data } = useLoad(() => api<TryStatus>('/try'), []);
  const [link, setLink] = useState<string | null>(null);
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!data?.trial?.host) return null;
  const go = async (path: string, body: object) => {
    setBusy(true); setErr(null);
    try { await api(path, { body }); window.location.assign('/'); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const invite = async () => {
    const url = `${window.location.origin}/join/${data.trial!.code}`;
    setLink(url);
    try { if (navigator.share) await navigator.share({ title: 'Join my class on Treoo', url }); else await navigator.clipboard.writeText(url); } catch { /* The link is on the screen. */ }
  };
  const box = (
    <section className="trial" aria-label="Trying Treoo">
      <strong>See it as</strong>
      <div className="trial-sides">{SIDES.map(([r, label]) => <button key={r} className="btn" aria-pressed={r === role} disabled={busy || r === role} onClick={() => go('/try/switch', { role: r })}>{label}</button>)}</div>
      <button className="btn" onClick={invite}>Invite a student</button>
      {link && <label className="field">Send this link<input readOnly value={link} onFocus={(e) => e.target.select()} /></label>}
      {again ? <>
        <p role="status">You get a new school. What you did in this one is lost.</p>
        <button className="btn danger" disabled={busy} onClick={() => go('/try', tryBody(role, ''))}>Yes, start again</button>
        <button className="btn quiet" disabled={busy} onClick={() => setAgain(false)}>Keep this one</button>
      </> : <button className="btn quiet" disabled={busy} onClick={() => setAgain(true)}>Start again</button>}
      <ErrorNote msg={err} />
    </section>
  );
  // The side menu of a computer is already full, so there it opens on request.
  return folded ? <details className="trial-fold" onToggle={(e) => e.currentTarget.open && e.currentTarget.scrollIntoView({ block: 'nearest' })}><summary>Change side</summary>{box}</details> : box;
}
