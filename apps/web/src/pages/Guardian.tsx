import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api';
import { SignSteps, answerOf, type DocState, type DocText } from '../components/Legal';
import { ErrorNote, Loading, Logo } from '../components/ui';
import { useLoad } from '../session';

interface Open { student: string; school: string; inForce: boolean; docs: DocState[] }

/** Opened from the link the school sends to a parent or guardian. They need no account. */
export function Guardian() {
  const { token = '' } = useParams();
  const { data, error, reload } = useLoad(() => api<Open>('/legal/guardian/open', { body: { token } }), [token]);
  const [relation, setRelation] = useState('');
  const [signing, setSigning] = useState<DocState[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const copy = async (id: string, slug: string) => {
    setErr(null);
    try {
      // The secret goes in the body, so the file is fetched here and then handed to the browser.
      const r = await fetch('/api/legal/guardian/copy', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, id }) });
      if (!r.ok) throw new Error('The copy could not be downloaded. Try again.');
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a'); a.href = url; a.download = `treoo-${slug}.html`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) { setErr((e as Error).message); }
  };
  const left = data?.docs.filter((d) => !d.current) ?? [];
  return (
    <main className="welcome">
      <div className="welcome-brand"><Logo size={30} /><strong>Treoo</strong></div>
      {!data ? error ? <ErrorNote msg={error} /> : <Loading />
        : signing ? (
          <SignSteps docs={signing} onCancel={() => setSigning(null)} onDone={() => { setSigning(null); reload(); window.scrollTo(0, 0); }}
            load={(slug, lang) => api<DocText>('/legal/guardian/document', { body: { token, slug, lang } })}
            send={(b) => api('/legal/guardian/sign', { body: { ...b, token, relation } })}
            check={() => relation ? null : 'Choose who you are to the student.'}
            before={<label className="field">You are {data.student}’s<select value={relation} onChange={(e) => setRelation(e.target.value)}><option value="">Choose</option><option>Mother</option><option>Father</option><option>Legal guardian</option></select></label>} />
        ) : <>
          <h1>{left.length ? `${data.student} needs your signature` : 'Thank you. Everything is signed'}</h1>
          <p>{left.length ? `${data.school} uses Treoo to teach English. As ${data.student} is under 18, you read and sign these documents, one by one.` : 'You can download your copies. To change your answer about location, use the button below.'}</p>
          {left.length > 0 && <button className="btn primary wide" onClick={() => setSigning(left)}>Start</button>}
          <ErrorNote msg={err} />
          <ul className="doc-list">{data.docs.map((d) => (
            <li key={d.slug}><span>{d.title.en}<span className="muted small">{answerOf(d) ?? (d.kind === 'consent' ? 'You choose: yes or no' : 'Not signed yet')}</span></span>
              <span className="row">{d.kind === 'consent' && d.current && <button className="btn" onClick={() => setSigning([d])}>Change</button>}
                {d.current && <button className="btn quiet" onClick={() => copy(d.current!.id, d.slug)}>Download copy</button>}</span></li>
          ))}</ul>
          <p className="muted small">Only {data.student}’s parent or guardian should sign here. If that is not you, close this page and tell the school.</p>
        </>}
    </main>
  );
}
