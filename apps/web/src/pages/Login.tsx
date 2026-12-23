import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import practiseArt from '../art/student-practise.svg';
import teachArt from '../art/teach.svg';
import { api, type Role } from '../api';
import { tryBody, type TryStatus } from '../components/TrialBox';
import { ErrorNote, Logo } from '../components/ui';
import { Treo } from '../components/Treo';
import { useLoad, useSession } from '../session';

const DEMO = import.meta.env.VITE_DEMO !== 'false';
const ACCOUNTS: [string, string][] = [
  ['ana@northbridge.demo', 'Ana, teacher (two academies)'],
  ['olivia@northbridge.demo', 'Olivia, academy admin'],
  ['sam@northbridge.demo', 'Sam, student'],
  ['bruno@westport.demo', 'Bruno, teacher at another academy'],
];

/** The first screen: say who you are and start. No account is needed where trying is switched on. */
export function Login() {
  const { data, error } = useLoad(() => api<TryStatus>('/try'), []);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<Role | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const start = async (role: Role) => {
    setBusy(role); setErr(null);
    try { await api('/try', { body: tryBody(role, name) }); window.location.assign('/'); }
    catch (e) { setErr((e as Error).message); setBusy(null); }
  };
  if (!data && !error) return null;
  const open = !!data?.enabled;
  return (
    <main className="welcome">
      <div className="welcome-brand"><Logo size={30} /><strong>Treoo</strong></div>
      <div className="home-hi"><Treo mood="hello" /><h1>{open ? 'Hi, I’m Treo. Who are you?' : 'Hi, I’m Treo. Welcome back.'}</h1></div>
      {open && <>
        <label className="field">Your first name, if you like<input value={name} maxLength={40} autoComplete="given-name" onChange={(e) => setName(e.target.value)} /></label>
        <div className="big-tiles">
          <button className="t-teach" disabled={!!busy} onClick={() => start('teacher')}><img src={teachArt} alt="" />{busy === 'teacher' ? 'Opening…' : 'I’m a teacher'}</button>
          <button className="t-prepare" disabled={!!busy} onClick={() => start('student')}><img src={practiseArt} alt="" />{busy === 'student' ? 'Opening…' : 'I’m a student'}</button>
        </div>
        <button className="btn wide" disabled={!!busy} onClick={() => start('admin')}>{busy === 'admin' ? 'Opening…' : 'I run a school'}</button>
        <ErrorNote msg={err} />
        <p className="muted">You get your own practice school. The people in it are made up, so you can’t break anything. Don’t write real information about anyone. <Link to="/legal/trial">What we keep</Link></p>
      </>}
      {open ? <details><summary>I already have an account</summary><SignIn /></details> : <SignIn />}
      <p className="legal-links"><Link to="/legal">Privacy, terms and cookies</Link></p>
    </main>
  );
}

export function SignIn({ stay }: { stay?: boolean }) {
  const { refresh } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try { await api('/auth/login', { body: { email, password } }); await refresh(); if (!stay) window.history.replaceState(null, '', '/'); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="stack" noValidate>
      {error && <div className="notice error" role="alert"><p>{error}</p></div>}
      <label className="field">Email<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
      <label className="field">Password<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
      <button className="btn primary wide" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      {DEMO && (
        <div className="demo-accounts">
          <p className="muted">Shared demo accounts. Password: <code>Treoo-demo-2026</code></p>
          {ACCOUNTS.map(([em, label]) => <div key={em}><button type="button" onClick={() => { setEmail(em); setPassword('Treoo-demo-2026'); }}>{label}</button></div>)}
        </div>
      )}
    </form>
  );
}

/** Opened from a teacher's invitation: the person becomes a student of that class. */
export function Join() {
  const { code = '' } = useParams();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const join = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api('/try/join', { body: { code, name: name.trim() || null } }); window.location.assign('/'); }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  };
  return (
    <main className="welcome">
      <div className="welcome-brand"><Logo size={30} /><strong>Treoo</strong></div>
      <div className="home-hi"><Treo mood="hello" /><h1>Your teacher is waiting for you.</h1></div>
      <form className="stack" onSubmit={join}>
        <label className="field">Your first name<input value={name} maxLength={40} autoComplete="given-name" onChange={(e) => setName(e.target.value)} /></label>
        <ErrorNote msg={err} />
        <button className="btn primary wide" disabled={busy}>{busy ? 'Joining…' : 'Join the class'}</button>
        <p className="legal-links"><Link to="/legal/trial">What Treoo keeps about you</Link></p>
      </form>
    </main>
  );
}
