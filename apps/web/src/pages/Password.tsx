import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { ErrorNote } from '../components/ui';
import { useSession } from '../session';

/** Each person changes their own password here, from the menu. */
export function Password() {
  const { me } = useSession();
  const [v, setV] = useState({ current: '', next: '', again: '' });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setErr(null);
    if (v.next.length < 10) return setErr('The new password needs at least 10 characters.');
    if (v.next !== v.again) return setErr('The two new passwords are not the same. Type them again.');
    setBusy(true);
    try { await api('/auth/password', { body: { current: v.current, next: v.next } }); setDone(true); }
    catch (x) { setErr((x as Error).message); }
    finally { setBusy(false); }
  };
  const field = (key: keyof typeof v, label: string, complete: string, hint?: string) => (
    <label className="field">{label}{hint && <span className="hint">{hint}</span>}
      <input type={show ? 'text' : 'password'} autoComplete={complete} spellCheck={false} autoCapitalize="none" required value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })} />
    </label>
  );
  return (
    <div style={{ maxWidth: 460 }}>
      <div className="page-head"><h1>Change password</h1></div>
      {!me?.user.canChangePassword ? <div className="sheet"><p>This is a practice account, so it has no password of its own to change.</p><Link className="btn" to="/">Go to your start page</Link></div>
        : done ? <div className="sheet stack" role="status"><h2>Your password is changed</h2><p>Use it the next time you sign in. Your other phones and computers are signed out.</p><Link className="btn primary" to="/">Go to your start page</Link></div>
        : (
          <form className="sheet stack" onSubmit={save} noValidate>
            <input type="email" autoComplete="username" value={me.user.email} readOnly hidden />
            {field('current', 'Password you use now', 'current-password')}
            {field('next', 'New password', 'new-password', 'At least 10 characters.')}
            {field('again', 'New password again', 'new-password')}
            <button type="button" className="btn quiet" style={{ justifySelf: 'start' }} aria-pressed={show} onClick={() => setShow(!show)}>{show ? 'Hide passwords' : 'Show passwords'}</button>
            <ErrorNote msg={err} />
            <button className="btn primary wide" disabled={busy || !v.current || !v.next || !v.again}>{busy ? 'Saving…' : 'Change password'}</button>
          </form>
        )}
    </div>
  );
}
