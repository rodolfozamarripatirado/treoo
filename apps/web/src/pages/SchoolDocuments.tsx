import { useState } from 'react';
import { api, type Role } from '../api';
import { answerOf, type DocState } from '../components/Legal';
import { ErrorNote, Loading } from '../components/ui';
import { useLoad } from '../session';
import { SchoolDetails } from './Documents';

type Band = 'under13' | '13to17' | 'adult';
interface Person { id: string; displayName: string; role: Role; band: Band | null; docs: DocState[]; left: number }
interface Data { school: { legalName: string; address: string; privacyEmail: string; retentionYears: number } | null; people: Person[] }

/** Who has signed what in the school, and the link for the parents of students under 18. */
export function SchoolDocuments({ version, onDetails }: { version: unknown; onDetails: () => void }) {
  const { data, error, reload } = useLoad(() => api<Data>('/legal/school'), [version]);
  const [editing, setEditing] = useState(false);
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  const waiting = data.people.filter((p) => p.left || (p.role === 'student' && !p.band)).length;
  return (
    <>
      {data.school && <section className="sheet stack">
        {editing ? <SchoolDetails school={data.school} onDone={() => { setEditing(false); onDetails(); }} /> : <>
          <h2 style={{ margin: 0 }}>Your school in the documents</h2>
          <p style={{ margin: 0 }}>{data.school.legalName}, {data.school.address}<br />{data.school.privacyEmail}<br />Records kept {data.school.retentionYears === 1 ? '1 year' : `${data.school.retentionYears} years`} after a person leaves</p>
          <button className="btn" style={{ justifySelf: 'start' }} onClick={() => setEditing(true)}>Edit details</button>
        </>}
      </section>}
      <section className="sheet stack">
        <h2 style={{ margin: 0 }}>Signatures of your people</h2>
        <p className="muted" style={{ margin: 0 }}>{waiting ? `${waiting} of ${data.people.length} still have something to sign.` : 'Everybody has signed.'}</p>
        <ul className="doc-list">{data.people.map((p) => <PersonRow key={p.id} p={p} onChange={reload} />)}</ul>
      </section>
    </>
  );
}

function PersonRow({ p, onChange }: { p: Person; onChange: () => void }) {
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const parent = p.docs.filter((d) => d.signer === 'guardian' && !d.current).length;
  const needed = p.docs.filter((d) => d.kind !== 'consent').length;
  const status = p.role === 'student' && !p.band ? 'Age group missing' : p.left ? `${needed - p.left} of ${needed} signed` : 'All signed';
  const age = async (band: string) => { setErr(null); setLink(null); try { await api(`/legal/people/${p.id}/age`, { method: 'PUT', body: { band } }); onChange(); } catch (e) { setErr((e as Error).message); } };
  const invite = async () => {
    setErr(null); setCopied(false);
    try { const { token } = await api<{ token: string }>(`/legal/people/${p.id}/guardian`, { body: {} }); setLink(`${window.location.origin}/guardian/${token}`); } catch (e) { setErr((e as Error).message); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(link!); setCopied(true); } catch { /* the link can still be selected by hand */ } };
  return (
    <li className="person">
      <details>
        <summary><span><b>{p.displayName}</b><span className="muted small">{p.role[0]!.toUpperCase() + p.role.slice(1)}</span></span><span className={`pill ${status === 'All signed' ? 'ready' : 'draft'}`}>{status}</span></summary>
        <div className="stack">
          {p.role === 'student' && <label className="field">Age group <span className="hint">Check it with your own records: under 18, a parent or guardian signs.</span>
            <select value={p.band ?? ''} onChange={(e) => age(e.target.value)}>{!p.band && <option value="">Not set</option>}<option value="under13">Under 13</option><option value="13to17">13 to 17</option><option value="adult">18 or over</option></select></label>}
          {p.band && p.band !== 'adult' && <button className="btn" style={{ justifySelf: 'start' }} onClick={invite}>{parent ? 'Get the link for the parent' : 'Get a new link for the parent'}</button>}
          {link && <div className="notice info stack" role="status">
            <p>Send it to the parent or guardian yourself, to a phone or email you already have. Do not give it to the student.</p>
            <label className="field">Link for 30 days. It is not shown again.<input readOnly value={link} onFocus={(e) => e.target.select()} /></label>
            <button className="btn" style={{ justifySelf: 'start' }} onClick={copy}>{copied ? 'Link copied' : 'Copy link'}</button>
          </div>}
          <ErrorNote msg={err} />
          <ul className="doc-list">{p.docs.map((d) => <li key={d.slug}><span>{d.title.en}<span className="muted small">{d.current ? answerOf(d)!.replace(/^You said/, `${d.current.name} said`) : d.signer === 'guardian' ? 'Waiting for the parent' : d.kind === 'consent' ? 'No answer yet' : 'Not signed yet'}</span></span>
            {d.current && <a className="btn quiet" href={`/api/legal/signatures/${d.current.id}/copy`} download>Copy</a>}</li>)}</ul>
        </div>
      </details>
    </li>
  );
}
