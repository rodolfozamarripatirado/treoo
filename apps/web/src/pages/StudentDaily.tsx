import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { AiPill, ErrorNote } from '../components/ui';
import { NewAchievement } from '../components/Motivation';
import { Treo } from '../components/Treo';

interface Question {
  id: string; type: 'single_choice' | 'gap_fill'; skill: string; again: boolean; prompt: string; options?: string[]; gaps?: number;
  answered: boolean; answer?: number | string[]; score?: number; correctAnswer?: number | string[][] | null; explanation?: string | null;
}
interface Set {
  id: string; topic: string; origin: string; answered: number; total: number; writing: boolean; items: Question[];
  daily: null | { right: number; total: number; fixed: number; fixedSkills: string[]; again: string[] };
}

/** Five minutes a day: Treoo chooses the questions, the student only answers. */
export function StudentDaily() {
  const [set, setSet] = useState<Set | null>(null);
  const [err, setErr] = useState<string | null>(null);
  /** The question on screen stays after answering, so the student reads the result. */
  const [shown, setShown] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const open = useCallback(async () => {
    setErr(null);
    try {
      const s = await api<Set>('/portal/practice/daily', { method: 'POST' });
      setSet(s); setDone(!!s.daily); setShown(s.items.find((i) => !i.answered)?.id ?? null);
    } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { void open(); }, [open]);
  const next = set?.items.find((i) => !i.answered);
  const missing = !!set && !set.daily && set.items.length < set.total;
  const waiting = !!set && !set.daily && !shown;
  // The last questions are written while the student answers the first ones.
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!set || !(missing || waiting)) return;
    const t = setTimeout(async () => {
      try {
        const s = await (set.writing ? api<Set>(`/portal/practice/${set.id}`) : api<Set>('/portal/practice/daily', { method: 'POST' }));
        // An answer sent meanwhile is newer than this copy.
        setSet((cur) => (cur && s.answered < cur.answered ? { ...cur } : s));
      } catch { setTries((n) => n + 1); }
    }, set.writing ? 2000 : 4000);
    return () => clearTimeout(t);
  }, [set, missing, waiting, tries]);
  useEffect(() => { if (!shown && next) setShown(next.id); }, [shown, next]);

  if (err && !set) return <div className="one ready"><Treo mood="oops" /><h1>Your practice isn’t ready</h1><ErrorNote msg={err} /><button className="btn primary wide" onClick={() => void open()}>Try again</button><Link className="btn quiet wide" to="/me">Go home</Link></div>;
  if (!set) return <div className="one ready" role="status"><Treo mood="think" /><h1>Getting your 5 minutes ready…</h1></div>;
  if ((done || !shown) && set.daily) return <Result r={set.daily} topic={set.topic} />;
  const at = set.items.findIndex((i) => i.id === shown);
  const q = set.items[at];
  if (!q) return <div className="one ready" role="status"><Treo mood="think" /><h1>Well done, you’re fast!</h1><p>Your next question is almost ready.</p></div>;
  return (
    <>
      <div className="dots" role="img" aria-label={`Question ${at + 1} of ${set.total}`}>
        {set.items.map((i) => <i key={i.id} className={i.id === q.id && !i.answered ? 'now' : !i.answered ? '' : (i.score ?? 0) >= 1 ? 'yes' : 'no'} />)}
        {Array.from({ length: Math.max(0, set.total - set.items.length) }, (_, n) => <i key={n} />)}
      </div>
      <Ask key={q.id} q={q} set={set} topic={set.topic} last={!next && !missing} onAnswered={setSet} onNext={() => next ? setShown(next.id) : missing ? setShown(null) : setDone(true)} />
    </>
  );
}

function Ask({ q, set, topic, last, onAnswered, onNext }: { q: Question; set: Set; topic: string; last: boolean; onAnswered: (s: Set) => void; onNext: () => void }) {
  const [answer, setAnswer] = useState<number | string[] | null>(q.type === 'gap_fill' ? Array(q.gaps ?? 0).fill('') : null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (q.answered) nextRef.current?.focus({ preventScroll: true }); }, [q.answered]);
  const ready = Array.isArray(answer) ? answer.every((x) => x.trim()) : answer !== null;
  const send = async () => {
    setBusy(true); setErr(null);
    try {
      await api(`/portal/practice/${set.id}/items/${q.id}/answer`, { body: { answer } });
      onAnswered(await api<Set>(`/portal/practice/${set.id}`));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const right = (q.score ?? 0) >= 1;
  const parts = q.prompt.split('_____');
  return (
    <form className="one quiz" onSubmit={(e) => { e.preventDefault(); if (!q.answered && ready && !busy) void send(); }}>
      <div className="why"><span>{q.again ? 'Let’s fix this one' : topic}</span><AiPill origin={set.origin === 'mock' ? 'mock' : null} /><Treo mood={busy ? 'think' : err ? 'oops' : !q.answered ? 'rest' : right ? 'cheer' : 'encourage'} /></div>
      {q.type === 'gap_fill' ? (
        <p className="gaps">{parts.map((part, i) => (
          <span key={i}>{part}{i < parts.length - 1 && (q.answered
            ? <b>{(q.answer as string[])[i]}</b>
            : <input className="gap-input" aria-label={`Gap ${i + 1}`} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} value={(answer as string[])[i] ?? ''} onChange={(e) => { const a = [...(answer as string[])]; a[i] = e.target.value; setAnswer(a); }} />)}</span>
        ))}</p>
      ) : (
        <>
          <h1>{q.prompt}</h1>
          <div className="choices" role="radiogroup" aria-label="Answers">{q.options?.map((o, i) => (
            <label key={i} className={`choice ${q.answered && q.correctAnswer === i ? 'correct' : ''} ${q.answered && !right && q.answer === i ? 'wrong' : ''}`}>
              <input type="radio" name={q.id} disabled={q.answered} checked={(q.answered ? q.answer : answer) === i} onChange={() => setAnswer(i)} />{o}
            </label>
          ))}</div>
        </>
      )}
      <ErrorNote msg={err} />
      {q.answered ? (
        <>
          <div className={`notice ${right ? 'good' : 'warn'}`} role="status">
            <h3>{right ? (q.again ? 'Fixed!' : 'Correct!') : 'Not quite'}</h3>
            {!right && q.type === 'gap_fill' && <p>Answer: <strong>{(q.correctAnswer as string[][]).map((g) => g.join(' or ')).join(', ')}</strong></p>}
            {q.explanation && <p>{q.explanation}</p>}
          </div>
          <button ref={nextRef} type="button" className="btn primary wide" onClick={onNext}>{last ? 'See how I did' : 'Next'}</button>
        </>
      ) : <button className="btn primary wide" disabled={!ready || busy}>{busy ? 'Checking…' : 'Check'}</button>}
    </form>
  );
}

function Result({ r, topic }: { r: NonNullable<Set['daily']>; topic: string }) {
  return (
    <div className="one ready">
      <Treo mood="cheer" />
      <h1>{r.right === r.total ? 'Perfect! All of them right.' : 'Done for today!'}</h1>
      <p className="tally"><b>{r.right} of {r.total}</b> right</p>
      <NewAchievement />
      {r.fixed > 0
        ? <section className="fact"><b>{r.fixed === 1 ? '1 mistake fixed' : `${r.fixed} mistakes fixed`}</b><span>{r.fixedSkills.join(', ')}</span></section>
        : r.right > 0 && <section className="fact only"><b>You practised</b><span>{topic}</span></section>}
      {r.again.length > 0 && <section className="next"><span><b>{r.total - r.right === 1 ? '1 to try again' : `${r.total - r.right} to try again`} tomorrow</b><span>{r.again.join(', ')}</span></span></section>}
      <Link className="btn primary wide" to="/me">Finish</Link>
    </div>
  );
}
