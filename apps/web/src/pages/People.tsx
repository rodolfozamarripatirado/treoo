import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Person, type Role } from '../api';
import { DialogForm } from '../components/admin';
import { InviteLink, PendingInvitations, wasInvited, type Invited } from '../components/Invitations';
import { Dialog, ErrorNote, Loading, useToast } from '../components/ui';
import { useLoad, useSession } from '../session';

const roleName = (r: Role) => r[0]!.toUpperCase() + r.slice(1);

export function People() {
  const [role, setRole] = useState<Role | ''>('');
  const people = useLoad(() => api<Person[]>(`/people${role ? `?role=${role}` : ''}`), [role]);
  const [form, setForm] = useState({ displayName: '', email: '', role: 'student' as Role, password: '' });
  const [err, setErr] = useState<string | null>(null);
  const former = useLoad(() => api<Person[]>('/people/former'), []);
  const [edit, setEdit] = useState<Person | null>(null);
  const [leaving, setLeaving] = useState<Person | null>(null);
  const { me } = useSession();
  const { toast, node } = useToast();
  const refresh = () => { people.reload(); former.reload(); };
  const bringBack = async (p: Person) => {
    try { await api(`/people/${p.id}/restore`, { method: 'POST', body: {} }); toast(`${p.displayName} is back`); refresh(); } catch (e) { toast((e as Error).message); }
  };
  const [invited, setInvited] = useState<Invited | null>(null);
  const add = async () => {
    setErr(null); setInvited(null);
    try {
      const r = await api<object>('/people', { body: { ...form, password: form.password || undefined } });
      if (wasInvited(r)) setInvited(r); else toast(`${form.displayName} added`);
      setForm({ displayName: '', email: '', role: form.role, password: '' }); people.reload();
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <>
      <div className="page-head"><div><h1>People</h1><p className="muted">Everyone with access to this school.</p></div></div>
      <details className="sheet" style={{ marginBottom: 20 }}>
        <summary className="summary-head">Add a person</summary>
        <div className="stack">
        <ErrorNote msg={err} />
        <div className="grid-2">
          <label className="field">Name<input value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></label>
          <label className="field">Email<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
          <label className="field">Role<select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}><option value="student">Student</option><option value="teacher">Teacher</option><option value="admin">Admin</option></select></label>
          <label className="field">First password <span className="hint">Only for new accounts. At least 10 characters. Write it down for them. Someone who already uses Treoo gets a link instead.</span><input autoComplete="off" spellCheck={false} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
        </div>
        <button className="btn primary" style={{ justifySelf: 'start' }} disabled={!form.displayName || !form.email} onClick={add}>Add person</button>
        {invited && <InviteLink v={invited} />}
        </div>
      </details>
      <PendingInvitations version={people.data} />
      <div className="tabs" role="tablist">
        {(['', 'student', 'teacher', 'admin'] as const).map((r) => <button key={r} role="tab" aria-selected={role === r} onClick={() => setRole(r)}>{r ? `${r[0]!.toUpperCase()}${r.slice(1)}s` : 'Everyone'}</button>)}
      </div>
      {!people.data ? <Loading /> : (
        <div className="table-wrap"><table className="data"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th aria-label="Actions" /></tr></thead><tbody>
          {people.data.map((p) => <tr key={p.id} className="mid"><td>{p.role === 'admin' ? p.displayName : <Link to={`/${p.role}s/${p.id}`}>{p.displayName}</Link>}</td><td>{p.email}</td><td>{roleName(p.role)}</td>
            <td><div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
              <button className="btn quiet" aria-label={`Edit ${p.displayName}`} onClick={() => setEdit(p)}>Edit</button>
              {p.id !== me?.user.id && <button className="btn quiet" aria-label={`Remove ${p.displayName}`} onClick={() => setLeaving(p)}>Remove</button>}
            </div></td></tr>)}
        </tbody></table></div>
      )}
      {!!former.data?.length && (
        <details className="sheet" style={{ marginTop: 20 }}>
          <summary className="summary-head">Removed people ({former.data.length})</summary>
          <div className="table-wrap"><table className="data"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th aria-label="Actions" /></tr></thead><tbody>
            {former.data.map((p) => <tr key={p.id} className="mid"><td>{p.displayName}</td><td>{p.email}</td><td>{roleName(p.role)}</td>
              <td style={{ textAlign: 'right' }}><button className="btn quiet" aria-label={`Bring back ${p.displayName}`} onClick={() => bringBack(p)}>Bring back</button></td></tr>)}
          </tbody></table></div>
        </details>
      )}
      <Dialog open={!!edit} onClose={() => setEdit(null)} label="Edit person">
        {edit && <DialogForm title="Edit person" action="Save changes" onClose={() => setEdit(null)} disabled={!edit.displayName.trim() || !edit.email.trim()}
          onSubmit={async () => { await api(`/people/${edit.id}`, { method: 'PUT', body: { displayName: edit.displayName, email: edit.email } }); setEdit(null); refresh(); toast('Changes saved'); }}>
          <label className="field">Name<input value={edit.displayName} onChange={(e) => setEdit({ ...edit, displayName: e.target.value })} /></label>
          <label className="field">Email <span className="hint">They sign in with this email. The password stays the same.</span><input type="email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></label>
        </DialogForm>}
      </Dialog>
      <Dialog open={!!leaving} onClose={() => setLeaving(null)} label="Remove person">
        {leaving && <DialogForm title={`Remove ${leaving.displayName}?`} action={`Remove ${leaving.displayName}`} onClose={() => setLeaving(null)}
          onSubmit={async () => { await api(`/people/${leaving.id}`, { method: 'DELETE' }); setLeaving(null); refresh(); toast(`${leaving.displayName} removed`); }}>
          <p>They can no longer open this school{leaving.role === 'student' ? ' and they leave their groups' : ''}. {leaving.role === 'student' ? 'Their attendance, marks and notes are kept.' : leaving.role === 'teacher' ? 'Their classes and pay are kept.' : 'Everything they did is kept.'}</p>
          <p className="muted">You can bring them back at any time from “Removed people”, at the end of this page.</p>
        </DialogForm>}
      </Dialog>
      {node}
    </>
  );
}
