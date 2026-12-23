import { useState } from 'react';
import { api, fmtDate, type Role } from '../api';
import { useLoad } from '../session';
import { ErrorNote } from './ui';

export interface Invited { invited: true; email: string; token: string }
export const wasInvited = (r: object): r is Invited => 'invited' in r;

/** The person already uses Treoo, so they decide: the administrator hands them this link. */
export function InviteLink({ v }: { v: Invited }) {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/invite/${v.token}`;
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); } catch { /* the link can still be selected by hand */ } };
  return (
    <div className="notice stack" role="status">
      <p><b>{v.email} already has a Treoo account.</b> Send them this link. They join your school when they accept it.</p>
      <label className="field">Link, for them only. It works for 14 days and is not shown again.<input readOnly value={link} onFocus={(e) => e.target.select()} /></label>
      <button type="button" className="btn" style={{ justifySelf: 'start' }} onClick={copy}>{copied ? 'Link copied' : 'Copy link'}</button>
    </div>
  );
}

/** Invitations nobody has answered yet. Shows nothing when there are none. */
export function PendingInvitations({ version }: { version: unknown }) {
  const { data, error, reload } = useLoad(() => api<{ id: string; email: string; role: Role; expiresAt: string }[]>('/invitations'), [version]);
  const [err, setErr] = useState<string | null>(null);
  const cancel = async (id: string) => { setErr(null); try { await api(`/invitations/${id}`, { method: 'DELETE' }); reload(); } catch (e) { setErr((e as Error).message); } };
  if (error || err) return <ErrorNote msg={error ?? err} />;
  if (!data?.length) return null;
  return (
    <section className="sheet stack" style={{ marginBottom: 20 }}>
      <h2>Waiting for an answer</h2>
      {data.map((i) => {
        const over = new Date(i.expiresAt) < new Date();
        return (
          <div key={i.id} className="row" style={{ justifyContent: 'space-between' }}>
            <span>{i.email}<br /><span className="muted small">{i.role[0]!.toUpperCase() + i.role.slice(1)}. {over ? 'The link ran out. Add them again for a new one.' : `Link works until ${fmtDate(i.expiresAt)}.`}</span></span>
            <button className="btn quiet" onClick={() => cancel(i.id)}>Cancel invitation</button>
          </div>
        );
      })}
    </section>
  );
}
