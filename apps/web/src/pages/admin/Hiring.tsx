import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { BackgroundFields, DialogForm, count, fromBackground, toBackground } from '../../components/admin';
import { InviteLink, wasInvited, type Invited } from '../../components/Invitations';
import { Dialog, ErrorNote, Loading, useToast } from '../../components/ui';
import { useLoad } from '../../session';

type Stage = 'applied' | 'interview' | 'demo_class' | 'offer' | 'hired' | 'rejected';
interface Candidate { id: string; name: string; email: string; phone: string | null; stage: Stage; englishLevel: string | null; certifications: string[]; experienceYears: number | null; notes: string | null; hiredUserId: string | null }
const STAGES: { key: Stage; title: string; next: string; to: Stage }[] = [
  { key: 'applied', title: 'Applied', next: 'Move to interview', to: 'interview' },
  { key: 'interview', title: 'Interview', next: 'Move to demo class', to: 'demo_class' },
  { key: 'demo_class', title: 'Demo class', next: 'Move to offer', to: 'offer' },
  { key: 'offer', title: 'Offer', next: 'Hire', to: 'hired' },
];

export function Hiring() {
  const { data, error, reload } = useLoad(() => api<Candidate[]>('/staff/candidates'), []);
  const [edit, setEdit] = useState<Candidate | 'new' | null>(null);
  const [hire, setHire] = useState<Candidate | null>(null);
  const { toast, node } = useToast();
  const move = async (c: Candidate, stage: Stage, msg: string) => { try { await api(`/staff/candidates/${c.id}/stage`, { method: 'PUT', body: { stage } }); setEdit(null); reload(); toast(msg); } catch (e) { toast((e as Error).message); } };
  const closed = data?.filter((c) => c.stage === 'hired' || c.stage === 'rejected') ?? [];
  return (
    <div className="adm">
      <div className="adm-head"><h1>Hiring</h1><button className="btn primary" onClick={() => setEdit('new')}>Add a candidate</button></div>
      <ErrorNote msg={error} />
      {!data ? !error && <Loading /> : (
        <div className="board4">{STAGES.map((s) => {
          const here = data.filter((c) => c.stage === s.key);
          return (
            <section key={s.key}><h2>{s.title}{here.length > 0 && <span>{here.length}</span>}</h2>
              {here.length === 0 && <p className="muted small">Nobody here</p>}
              {here.map((c) => (
                <article key={c.id} className="cand">
                  <button className="cand-open" onClick={() => setEdit(c)}><b>{c.name}</b><span className="muted small">{[c.englishLevel, ...c.certifications, c.experienceYears !== null && `${count(c.experienceYears, 'year')} teaching`].filter(Boolean).join(', ') || 'No details yet'}</span>{c.notes && <span className="small">{c.notes}</span>}</button>
                  <button className="btn" onClick={() => s.to === 'hired' ? setHire(c) : move(c, s.to, `${c.name} moved`)}>{s.next}</button>
                </article>
              ))}
            </section>
          );
        })}</div>
      )}
      {closed.length > 0 && <details className="card"><summary>Finished ({closed.length})</summary>{closed.map((c) => (
        <div key={c.id} className="sum"><span><b>{c.name}</b><span className="muted small">{c.stage === 'hired' ? 'Hired' : 'Not selected'}</span></span>{c.stage === 'hired' ? c.hiredUserId && <Link to={`/teachers/${c.hiredUserId}`}>Open card</Link> : <button className="btn quiet" onClick={() => move(c, 'applied', `${c.name} is back`)}>Consider again</button>}</div>
      ))}</details>}
      <Dialog open={!!edit} onClose={() => setEdit(null)} label="Candidate">{edit && <Edit c={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onMove={move} onDone={() => { setEdit(null); reload(); toast('Candidate saved'); }} />}</Dialog>
      <Dialog open={!!hire} onClose={() => setHire(null)} label="Hire">{hire && <Hire c={hire} onClose={() => setHire(null)} />}</Dialog>
      {node}
    </div>
  );
}

function Edit({ c, onClose, onDone, onMove }: { c: Candidate | null; onClose: () => void; onDone: () => void; onMove: (c: Candidate, stage: Stage, msg: string) => void }) {
  const before = c && STAGES[STAGES.findIndex((s) => s.key === c.stage) - 1];
  const [v, setV] = useState({ name: c?.name ?? '', email: c?.email ?? '', notes: c?.notes ?? '' });
  const [b, setB] = useState(toBackground(c ?? { phone: null, englishLevel: null, certifications: [], experienceYears: null }));
  return (
    <DialogForm title={c ? c.name : 'New candidate'} action="Save candidate" onClose={onClose}
      onSubmit={async () => { await api(c ? `/staff/candidates/${c.id}` : '/staff/candidates', { method: c ? 'PUT' : 'POST', body: { ...v, ...fromBackground(b) } }); onDone(); }}>
      <div className="grid-2">
        <label className="field">Name<input required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
        <label className="field">Email<input type="email" required value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></label>
      </div>
      <BackgroundFields v={b} set={(x) => setB({ ...b, ...x })} />
      <label className="field">Notes<textarea value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></label>
      {c && <div className="row">{before && <button type="button" className="btn quiet" onClick={() => onMove(c, before.key, `${c.name} moved`)}>Back to {before.title.toLowerCase()}</button>}<button type="button" className="btn danger" onClick={() => onMove(c, 'rejected', 'Moved to Finished')}>Mark as not selected</button></div>}
    </DialogForm>
  );
}

function Hire({ c, onClose }: { c: Candidate; onClose: () => void }) {
  const [hiredOn, setHiredOn] = useState(new Date().toISOString().slice(0, 10));
  const [password, setPassword] = useState('');
  const [id, setId] = useState<string | null>(null);
  const [invited, setInvited] = useState<Invited | null>(null);
  if (invited) return <div className="stack"><h2>{c.name} has to accept</h2><InviteLink v={invited} /><p>They move to Finished when they accept.</p><div className="row"><button className="btn" onClick={onClose}>Close</button></div></div>;
  if (id) return <div className="stack"><h2>{c.name} is on the team</h2><p>Next, agree the pay and assign a group.</p><div className="row"><Link className="btn primary" to={`/teachers/${id}`}>Open teacher card</Link></div></div>;
  return (
    <DialogForm title={`Hire ${c.name}`} action={`Hire ${c.name.split(' ')[0]}`} onClose={onClose}
      onSubmit={async () => { const r = await api<{ teacherId: string } | Invited>(`/staff/candidates/${c.id}/hire`, { body: { hiredOn, password: password || undefined } }); if (wasInvited(r)) setInvited(r); else setId(r.teacherId); }}>
      <p>This creates a teacher account for {c.email}.</p>
      <label className="field">First day<input type="date" required value={hiredOn} onChange={(e) => setHiredOn(e.target.value)} /></label>
      <label className="field">First password <span className="hint">At least 10 characters. Write it down for them. Leave it empty if they already use Treoo: they get a link to accept.</span><input autoComplete="off" spellCheck={false} minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
    </DialogForm>
  );
}
