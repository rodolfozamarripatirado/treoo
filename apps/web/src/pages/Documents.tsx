import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { DocBody, DraftNote, LangSwitch, SignSteps, answerOf, useDocLang, type DocKind, type DocState, type DocText, type Lang } from '../components/Legal';
import { ErrorNote, Loading, Logo } from '../components/ui';
import { useLoad, useSession } from '../session';
import { SchoolDocuments } from './SchoolDocuments';

type Band = 'under13' | '13to17' | 'adult';
interface Mine { band: Band | null; askAge: boolean; docs: DocState[]; required: boolean; inForce: boolean; schoolReady: boolean; hasSchool: boolean }

const load = (slug: string, lang: Lang) => api<DocText>(`/legal/documents/${slug}?lang=${lang}`);
const send = (b: object) => api('/legal/sign', { body: b });

function AskAge({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = async (band: Band) => {
    setBusy(true); setErr(null);
    try { await api('/legal/age', { method: 'PUT', body: { band } }); onDone(); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <section className="stack sign">
      <h1>How old are you?</h1>
      <p>So we know who has to sign. If you are under 18, your parent or guardian signs too.</p>
      {([['under13', 'Under 13'], ['13to17', '13 to 17'], ['adult', '18 or over']] as const).map(([b, label]) => <button key={b} className="btn wide" disabled={busy} onClick={() => set(b)}>{label}</button>)}
      <ErrorNote msg={err} />
    </section>
  );
}

const toSign = (m: Mine) => m.docs.filter((d) => d.signer === 'self' && !d.current);

/** Before the first use, once the documents are in force: whatever this person has to sign, and nothing else. */
export function SignGate() {
  const { me, refresh, logout } = useSession();
  const { data, error, reload } = useLoad(() => api<Mine>('/legal/mine'), []);
  const [done, setDone] = useState(false);
  const admin = me?.active?.role === 'admin';
  const mine = data && !done ? toSign(data) : [];
  const next = () => { setDone(true); reload(); void refresh(); };
  return (
    <main className="welcome">
      <div className="welcome-brand"><Logo size={30} /><strong>Treoo</strong></div>
      {error ? <ErrorNote msg={error} /> : !data ? <Loading />
        : admin && !data.hasSchool ? <SchoolDetails onDone={reload} />
        : !admin && !data.schoolReady ? <section className="stack"><h1>Your school is not ready yet</h1><p>It still has to sign its own documents. Try again later, or tell your school.</p></section>
        : data.askAge ? <AskAge onDone={reload} />
        : mine.length ? <SignSteps key={mine[0]!.slug} docs={mine} load={load} send={send} onDone={next} />
        : <section className="stack"><h1>Now it’s your parent or guardian’s turn</h1><p>Your school sends them a link to read and sign. After that you can start.</p><button className="btn primary wide" onClick={() => { reload(); void refresh(); }}>Check again</button></section>}
      <button className="btn quiet" onClick={() => void logout()}>Sign out</button>
    </main>
  );
}

interface School { legalName: string; address: string; privacyEmail: string; retentionYears: number }
export function SchoolDetails({ school, onDone }: { school?: School | null; onDone: () => void }) {
  const [v, setV] = useState({ legalName: school?.legalName ?? '', address: school?.address ?? '', privacyEmail: school?.privacyEmail ?? '', retentionYears: school ? String(school.retentionYears) : '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!v.legalName.trim() || !v.address.trim() || !v.privacyEmail.trim() || !v.retentionYears) return setErr('Fill in the four boxes: the documents need them.');
    setBusy(true); setErr(null);
    try { await api('/legal/school', { method: 'PUT', body: { ...v, retentionYears: Number(v.retentionYears) } }); onDone(); } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <h2 style={{ margin: 0 }}>Your school in the documents</h2>
      <label className="field">Legal name<input value={v.legalName} autoComplete="organization" onChange={(e) => setV({ ...v, legalName: e.target.value })} /></label>
      <label className="field">Address<input value={v.address} autoComplete="street-address" onChange={(e) => setV({ ...v, address: e.target.value })} /></label>
      <label className="field">Email for privacy questions<input type="email" value={v.privacyEmail} onChange={(e) => setV({ ...v, privacyEmail: e.target.value })} /></label>
      <label className="field">How long you keep records after a person leaves <span className="hint">Treoo does not delete them by itself. You ask for it.</span>
        <select value={v.retentionYears} onChange={(e) => setV({ ...v, retentionYears: e.target.value })}><option value="">Choose</option>{[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{n === 1 ? '1 year' : `${n} years`}</option>)}</select></label>
      <ErrorNote msg={err} />
      <button className="btn primary" style={{ justifySelf: 'start' }} disabled={busy}>{busy ? 'Saving…' : 'Save details'}</button>
    </form>
  );
}

/** "Privacy and documents" in the menu: what I signed, my copies and my choice about location. */
export function Documents() {
  const { me } = useSession();
  const { data, error, reload } = useLoad(() => api<Mine>('/legal/mine'), []);
  const [signing, setSigning] = useState<DocState[] | null>(null);
  const [off, setOff] = useState<string | null>(null);
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  if (signing) return <div style={{ maxWidth: 560 }}><SignSteps docs={signing} load={load} send={send} onCancel={() => setSigning(null)} onDone={() => { setSigning(null); reload(); window.scrollTo(0, 0); }} /></div>;
  const admin = me?.active?.role === 'admin';
  const left = toSign(data);
  const parent = data.docs.filter((d) => d.signer === 'guardian' && !d.current).length;
  const turnOff = async (d: DocState) => {
    setOff(null);
    try { const lang = 'en'; const t = await load(d.slug, lang); await send({ document: d.slug, lang, hash: t.hash, decision: 'no', name: me!.user.displayName }); reload(); }
    catch (e) { setOff((e as Error).message); }
  };
  return (
    <div className="stack legal" style={{ maxWidth: 720 }}>
      <div className="page-head"><h1>Privacy and documents</h1></div>
      {!data.inForce && <DraftNote />}
      {admin && !data.hasSchool && <section className="sheet"><SchoolDetails onDone={reload} /></section>}
      {data.askAge && <section className="sheet"><AskAge onDone={reload} /></section>}
      {data.docs.length > 0 && (!admin || data.hasSchool) && (
        <section className="sheet stack">
          <h2 style={{ margin: 0 }}>{left.length ? `${left.length} to sign` : 'Your documents'}</h2>
          {left.length > 0 && <button className="btn primary wide" onClick={() => setSigning(left)}>{left.length === 1 ? 'Read and sign it' : 'Read and sign them one by one'}</button>}
          {parent > 0 && <p className="muted">{parent === 1 ? 'One is' : `${parent} are`} for your parent or guardian. Your school sends them a link.</p>}
          <ErrorNote msg={off} />
          <ul className="doc-list">
            {data.docs.map((d) => (
              <li key={d.slug}>
                <span><Link to={`/legal/${d.slug}`}>{d.title.en}</Link><span className="muted small">{answerOf(d) ?? (d.signer === 'guardian' ? 'Waiting for your parent or guardian' : d.kind === 'consent' ? 'You choose: yes or no' : 'Not signed yet')}</span></span>
                <span className="row">
                  {d.kind === 'consent' && d.current?.decision === 'yes' && <button className="btn" onClick={() => turnOff(d)}>Turn off</button>}
                  {d.kind === 'consent' && d.current?.decision === 'no' && d.signer === 'self' && <button className="btn" onClick={() => setSigning([d])}>Change</button>}
                  {d.current && <a className="btn quiet" href={`/api/legal/signatures/${d.current.id}/copy`} download>Download copy</a>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {admin && <SchoolDocuments version={data} onDetails={reload} />}
      <p><Link to="/legal">All of Treoo’s documents</Link></p>
    </div>
  );
}

/** Every document, for anybody, with or without an account. */
export function LegalPages() {
  const { slug } = useParams();
  const { me } = useSession();
  const [lang, setLang] = useDocLang();
  const list = useLoad(() => api<{ inForce: boolean; documents: { slug: string; kind: DocKind; title: Record<Lang, string> }[] }>('/legal/documents'), []);
  const doc = useLoad(() => slug ? load(slug, lang) : Promise.resolve(null), [slug, lang]);
  const error = list.error ?? doc.error;
  const d = doc.data?.slug === slug ? doc.data : null;
  return (
    <main className="legal-page">
      <div className="row" style={{ justifyContent: 'space-between' }}><Link className="welcome-brand" to="/"><Logo size={30} /><strong>Treoo</strong></Link><LangSwitch lang={lang} onChange={setLang} /></div>
      {error ? <ErrorNote msg={error} /> : !slug ? <>
        <h1>{lang === 'es' ? 'Privacidad y documentos legales' : 'Privacy and legal documents'}</h1>
        {list.data && !list.data.inForce && <DraftNote lang={lang} />}
        <ul className="doc-list">{list.data?.documents.map((x) => <li key={x.slug}><Link lang={lang} to={`/legal/${x.slug}`}>{x.title[lang]}</Link></li>)}</ul>
        {me && <p><Link to="/documents">Your signatures</Link></p>}
      </> : !d ? <Loading /> : <article lang={lang}>
        <h1>{d.title}</h1>
        {d.draft && <DraftNote lang={lang} />}
        <ul className="short">{d.summary.map((x) => <li key={x}>{x}</li>)}</ul>
        <DocBody text={d.body} />
        <p className="muted small">{lang === 'es' ? 'Versión' : 'Version'} {d.version}</p>
        <p><Link to="/legal">{lang === 'es' ? 'Todos los documentos' : 'All documents'}</Link></p>
      </article>}
    </main>
  );
}
