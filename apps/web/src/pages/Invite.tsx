import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { api, type Role } from '../api';
import { ErrorNote, Loading, Logo } from '../components/ui';
import { Treo } from '../components/Treo';
import { useLoad, useSession } from '../session';
import { SignIn } from './Login';

interface Invitation { academyName: string; role: Role; signedIn: boolean; mine: boolean; newPassword: boolean }

/** Opened from the link a school gives to somebody who already has an account. */
export function Invite() {
  const { token = '' } = useParams();
  const { me, logout } = useSession();
  const { data, error } = useLoad(() => api<Invitation>('/invitations/open', { body: { token } }), [token, me?.user.id]);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const accept = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api('/invitations/accept', { body: { token, password: data?.newPassword ? password : undefined } }); window.location.assign('/'); }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  };
  return (
    <main className="welcome">
      <div className="welcome-brand"><Logo size={30} /><strong>Treoo</strong></div>
      {!data ? error ? <><ErrorNote msg={error} /><a className="btn" href="/">Go to Treoo</a></> : <Loading /> : <>
        <div className="home-hi"><Treo mood="hello" /><h1>{data.academyName} invites you to join as {data.role === 'admin' ? 'an administrator' : `a ${data.role}`}.</h1></div>
        {!data.signedIn ? <><p>Sign in with the account you already have.</p><SignIn stay /></>
          : !data.mine ? <><p>This invitation is for another account. You are signed in as {me?.user.email}.</p><button className="btn" onClick={() => void logout()}>Sign out and use the other account</button></>
          : (
            <form className="stack" onSubmit={accept}>
              {data.newPassword && <label className="field">Choose a new password <span className="hint">At least 10 characters. Your first one was written by a school, so from now on only you will know it.</span><input type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} /></label>}
              <ErrorNote msg={err} />
              <button className="btn primary wide" disabled={busy}>{busy ? 'Joining…' : 'Join the school'}</button>
              <a className="btn wide" href="/">Not now</a>
            </form>
          )}
      </>}
    </main>
  );
}
