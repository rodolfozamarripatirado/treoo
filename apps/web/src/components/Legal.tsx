import { useEffect, useRef, useState, type ReactNode } from 'react';
import { fmtDate } from '../api';
import { ErrorNote, Loading } from './ui';
import { useLoad } from '../session';

export type Lang = 'en' | 'es';
export type DocKind = 'acknowledge' | 'agree' | 'consent' | 'info';
export interface DocText { slug: string; kind: DocKind; version: string; lang: Lang; title: string; summary: string[]; body: string; hash: string; gaps: string[]; draft: boolean }
export interface DocState {
  slug: string; kind: DocKind; version: string; title: Record<Lang, string>; signer: 'self' | 'guardian';
  current: { id: string; decision: 'signed' | 'yes' | 'no'; name: string; at: string; draft: boolean } | null;
}
export interface SignBody { document: string; lang: Lang; hash: string; decision: 'signed' | 'yes' | 'no'; name: string }

const LANG = 'treoo.legal.lang';
/** The language of the documents: the one chosen before on this device, or the one of the phone. */
export function useDocLang(): [Lang, (l: Lang) => void] {
  const [lang, set] = useState<Lang>(() => {
    try { const l = sessionStorage.getItem(LANG); if (l === 'en' || l === 'es') return l; } catch { /* storage may be blocked */ }
    return navigator.language.toLowerCase().startsWith('es') ? 'es' : 'en';
  });
  return [lang, (l) => { set(l); try { sessionStorage.setItem(LANG, l); } catch { /* storage may be blocked */ } }];
}

export const LangSwitch = ({ lang, onChange }: { lang: Lang; onChange: (l: Lang) => void }) => (
  <div className="lang" role="group" aria-label="Language of the document">
    {([['en', 'English'], ['es', 'Español']] as const).map(([l, name]) => <button key={l} type="button" lang={l} aria-pressed={lang === l} onClick={() => onChange(l)}>{name}</button>)}
  </div>
);

const bold = (s: string): ReactNode => s.split('**').map((x, i) => i % 2 ? <strong key={i}>{x}</strong> : x);
/** "## " heading, "- " list item and paragraphs: the only format the documents use. */
export function DocBody({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let items: string[] = [];
  const flush = () => { if (items.length) out.push(<ul key={out.length}>{items.map((x, i) => <li key={i}>{bold(x)}</li>)}</ul>); items = []; };
  for (const line of text.split('\n')) {
    if (line.startsWith('- ')) { items.push(line.slice(2)); continue; }
    flush();
    if (line.startsWith('## ')) out.push(<h3 key={out.length}>{line.slice(3)}</h3>);
    else if (line.trim()) out.push(<p key={out.length}>{bold(line)}</p>);
  }
  flush();
  return <>{out}</>;
}

export const DraftNote = ({ lang = 'en' }: { lang?: Lang }) => (
  <p className="notice warn small" lang={lang}>{lang === 'es' ? 'Borrador. Un abogado tiene que revisarlo; aún no está en vigor.' : 'Draft. A lawyer has to review it; it is not in force yet.'}</p>
);

export const answerOf = (d: DocState) => !d.current ? null
  : `${d.current.decision === 'yes' ? 'You said yes' : d.current.decision === 'no' ? 'You said no' : `Signed by ${d.current.name}`}, ${fmtDate(d.current.at, { day: 'numeric', month: 'short', year: 'numeric' })}`;

interface StepsProps {
  docs: DocState[];
  load: (slug: string, lang: Lang) => Promise<DocText>;
  send: (b: SignBody) => Promise<unknown>;
  onDone: () => void;
  /** Extra question before the name, for a parent. Returns an error to show, or null. */
  before?: ReactNode; check?: () => string | null;
  onCancel?: () => void;
}

/** One document per step, one signature per document. Nothing is ticked beforehand, and the name is typed by the person. */
export function SignSteps({ docs, load, send, onDone, before, check, onCancel }: StepsProps) {
  // The list is fixed when it opens, so signing one does not move the others.
  const [steps] = useState(docs);
  const [at, setAt] = useState(0);
  const [lang, setLang] = useDocLang();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const top = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const step = steps[at]!;
  const { data, error, reload } = useLoad(() => load(step.slug, lang), [step.slug, lang]);
  const doc = data?.slug === step.slug && data.lang === lang ? data : null;
  useEffect(() => { if (at) { window.scrollTo(0, 0); top.current?.focus({ preventScroll: true }); } }, [at]);

  const answer = async (decision: SignBody['decision']) => {
    if (!doc) return;
    const problem = check?.() ?? (name.trim().length < 2 ? 'Type your full name to sign.' : null);
    if (problem) { setErr(problem); if (!check?.()) field.current?.focus(); return; }
    setBusy(true); setErr(null);
    try {
      await send({ document: doc.slug, lang, hash: doc.hash, decision, name: name.trim() });
      if (at + 1 < steps.length) setAt(at + 1); else onDone();
    } catch (e) { setErr((e as Error).message); reload(); }
    finally { setBusy(false); }
  };
  return (
    <section className="sign stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="muted small" aria-live="polite">{steps.length > 1 ? `Document ${at + 1} of ${steps.length}` : 'Document'}</span>
        <LangSwitch lang={lang} onChange={setLang} />
      </div>
      <h1 ref={top} tabIndex={-1} lang={lang}>{step.title[lang]}</h1>
      {error && <ErrorNote msg={error} />}
      {!doc ? !error && <Loading /> : <>
        <div lang={lang} className="stack">
          <ul className="short">{doc.summary.map((x) => <li key={x}>{x}</li>)}</ul>
          {/* A new key folds the text again for the next document. */}
          <details key={`${doc.slug}`} className="whole"><summary>{lang === 'es' ? 'Leer el documento completo' : 'Read the whole document'}</summary><DocBody text={doc.body} /></details>
          {doc.draft && <DraftNote lang={lang} />}
        </div>
        {before}
        <label className="field">Your full name<input ref={field} value={name} maxLength={120} autoComplete="name" autoCapitalize="words" onChange={(e) => setName(e.target.value)} /></label>
        <ErrorNote msg={err} />
        {doc.kind === 'consent'
          ? <div className="yes-no"><button className="btn" disabled={busy} onClick={() => answer('yes')}>Yes, I agree</button><button className="btn" disabled={busy} onClick={() => answer('no')}>No</button></div>
          : <button className="btn primary wide" disabled={busy} onClick={() => answer('signed')}>{busy ? 'Signing…' : doc.kind === 'agree' ? 'Agree and sign' : 'I have read it. Sign'}</button>}
        {onCancel && <button className="btn quiet" onClick={onCancel}>Not now</button>}
      </>}
    </section>
  );
}
