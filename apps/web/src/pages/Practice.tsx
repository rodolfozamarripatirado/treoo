import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError, api, fmtDate } from '../api';
import { AiPill, ErrorNote, Loading } from '../components/ui';
import { Treo, type Mood } from '../components/Treo';
import { useLoad } from '../session';

interface Summary { strengths: string[]; weaknesses: string[]; advice: string }
interface SessionRow {
  id: string; topic: string; status: 'active' | 'completed'; origin: string; summary: Summary | null;
  createdAt: string; completedAt: string | null; answered: number; total: number;
}
interface ItemView {
  id: string; position: number; stage: string; cefr: string; type: 'single_choice' | 'gap_fill' | 'short_answer' | 'true_false';
  skill: string; prompt: string; gaps?: number; options?: string[]; answered: boolean;
  answer?: number | boolean | string | string[] | null; score?: number; feedback?: string;
  strengths?: string[]; weaknesses?: string[]; correctAnswer?: number | string[][] | null;
  modelAnswer?: string | null; explanation?: string | null;
}
interface SessionDetail extends SessionRow { items: ItemView[]; writing: boolean }
interface RankRowData { skill: string; attempts: number; accuracyPct: number }
interface Profile {
  totals: { sessions: number; completed: number; answered: number; accuracyPct: number | null };
  ranking: RankRowData[]; strengths: RankRowData[]; weaknesses: RankRowData[];
  latestSummary: { topic: string; completedAt: string | null; origin: string; summary: Summary | null } | null;
  sessions: SessionRow[];
}

const STAGES = [
  { key: 'b1_choice', label: 'Choose the answer' },
  { key: 'b1_gaps', label: 'Write the missing words' },
  { key: 'b2_gaps', label: 'Missing words, harder' },
  { key: 'c1_short', label: 'Write a sentence' },
  { key: 'c2_short', label: 'Write more' },
] as const;
const STAGE_LABEL: Record<string, string> = Object.fromEntries(STAGES.map((s) => [s.key, s.label]));

export function Practice() {
  const { id } = useParams();
  return id ? <PracticeSession key={id} id={id} /> : <PracticeHome />;
}

const IDEAS = ['Talking about the past', 'Job interviews', 'Travel and directions'];

function PracticeHome() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'record' ? 'record' : 'new';
  const [topic, setTopic] = useState(params.get('topic') ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sessions = useLoad(() => api<SessionRow[]>('/portal/practice'), []);
  const words = useLoad(() => api<{ due: boolean }[]>('/portal/vocab'), []);
  const due = (words.data ?? []).filter((w) => w.due).length;
  const active = (sessions.data ?? []).filter((s) => s.status === 'active');
  const finished = (sessions.data ?? []).filter((s) => s.status === 'completed');
  const start = async () => {
    setBusy(true); setErr(null);
    try {
      const s = await api<SessionRow>('/portal/practice', { body: { topic } });
      navigate(`/me/practice/${s.id}`);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const row = (s: SessionRow) => (
    <li key={s.id}><Link className="list-link" to={`/me/practice/${s.id}`}><strong>{s.topic}</strong><span className="muted">{s.status === 'completed' ? fmtDate(s.completedAt ?? s.createdAt) : `${s.answered} of ${s.total}`}</span></Link></li>
  );
  return (
    <>
      <h1>Practise</h1>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'new'} onClick={() => setParams({}, { replace: true })}>Practise</button>
        <button role="tab" aria-selected={tab === 'record'} onClick={() => setParams({ tab: 'record' }, { replace: true })}>My results</button>
      </div>
      {tab === 'record' ? <PracticeRecord /> : (
        <>
          <section className="stack">
            <label className="field big-field">What do you want to practise?
              <textarea rows={2} value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={600} />
            </label>
            {!topic && <div className="chips">{IDEAS.map((i) => <button key={i} className="btn" onClick={() => setTopic(i)}>{i}</button>)}</div>}
            <ErrorNote msg={err} />
            <button className="btn primary wide" disabled={busy || topic.trim().length < 3} onClick={() => void start()}>{busy ? 'Writing your exercises…' : 'Start practising'}</button>
            {busy ? <div className="treo-wait" role="status"><Treo mood="think" /><p>I’m choosing exercises for you.</p></div>
              : <p className="muted small" style={{ margin: 0 }}>It goes from easy to hard. Stop when you want: Treoo saves your place.</p>}
          </section>
          {due > 0 && <Link className="next" to="/me/vocab"><span><b>Review {due} {due === 1 ? 'word' : 'words'}</b><span>From your classes</span></span><i className="go-s">Review</i></Link>}
          {active.length > 0 && <><h2>Keep going</h2><ul className="list">{active.map(row)}</ul></>}
          {finished.length > 0 && <><h2>Finished</h2><ul className="list">{finished.map(row)}</ul></>}
        </>
      )}
    </>
  );
}

function PracticeRecord() {
  const { data, error } = useLoad(() => api<Profile>('/portal/practice/profile'), []);
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  if (!data.totals.answered) return <div className="empty"><p>Answer some exercises first. Then you’ll see what you do well here.</p><Link className="btn primary" to="/me/practice">Start practising</Link></div>;
  return (
    <div className="stack">
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <section className="sheet stack">
          <h2 style={{ margin: 0 }}>My practice</h2>
          <p style={{ fontFamily: 'var(--display)', fontSize: '2rem', margin: 0 }}>{data.totals.answered} {data.totals.answered === 1 ? 'answer' : 'answers'}</p>
          <p className="muted" style={{ margin: 0 }}>{data.totals.accuracyPct == null ? '' : `${data.totals.accuracyPct}% right`}</p>
        </section>
        {data.latestSummary?.summary && <section className="sheet stack">
          <h2 style={{ margin: 0 }}>Your last practice</h2>
          {(
            <>
              <div className="muted small">From “{data.latestSummary.topic}”{data.latestSummary.completedAt ? `, ${fmtDate(data.latestSummary.completedAt)}` : ''}</div>
              {data.latestSummary.summary.strengths.length > 0 && <div><strong>You do this well</strong><ul style={{ margin: '4px 0 0', paddingLeft: 20 }}>{data.latestSummary.summary.strengths.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
              {data.latestSummary.summary.weaknesses.length > 0 && <div><strong>Practise more</strong><ul style={{ margin: '4px 0 0', paddingLeft: 20 }}>{data.latestSummary.summary.weaknesses.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
              {data.latestSummary.summary.advice && <p style={{ margin: 0 }}>{data.latestSummary.summary.advice}</p>}
            </>
          )}
        </section>}
      </div>
      {data.strengths.length > 0 && <section className="sheet stack">
        <h2 style={{ margin: 0 }}>You do this well</h2>
        {data.strengths.map((r) => <RankBar key={r.skill} r={r} />)}
      </section>}
      {data.weaknesses.length > 0 && <section className="sheet stack">
        <h2 style={{ margin: 0 }}>Practise more</h2>
        {data.weaknesses.map((r) => <RankBar key={r.skill} r={r} />)}
      </section>}
      {data.ranking.length > data.strengths.length + data.weaknesses.length && (
        <section className="sheet stack">
          <h2 style={{ margin: 0 }}>All your results</h2>
          <ol style={{ margin: 0, paddingLeft: 20 }}>{data.ranking.map((r) => <li key={r.skill}>{r.skill}: {r.accuracyPct}% right</li>)}</ol>
        </section>
      )}
    </div>
  );
}

function RankBar({ r }: { r: RankRowData }) {
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}><strong>{r.skill}</strong><span className="muted small">{r.accuracyPct}% right</span></div>
      <div className="meter"><span style={{ width: `${r.accuracyPct}%` }} /></div>
    </div>
  );
}

type Compare = { message: string; modelAnswer: string | null; explanation: string | null };

function PracticeSession({ id }: { id: string }) {
  const { data, error, reload } = useLoad(() => api<SessionDetail>(`/portal/practice/${id}`), [id]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [answer, setAnswer] = useState<number | string | string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /** The example to compare with when the AI cannot check a written answer. */
  const [compare, setCompare] = useState<Compare | null>(null);
  /** The exercise just checked. Treo reacts to that one only, not to older answers being read again. */
  const [justChecked, setJustChecked] = useState<string | null>(null);
  useEffect(() => { setAnswer(null); setErr(null); setCompare(null); }, [currentId]);
  // The rest of a set is written while the student works, so look for new exercises until it is complete.
  const missing = !!data && data.status === 'active' && data.items.length < data.total;
  const writing = !!data?.writing;
  const [asked, setAsked] = useState(false);
  const more = async () => { try { await api(`/portal/practice/${id}/more`, { method: 'POST' }); } catch { /* the button stays */ } reload(); };
  useEffect(() => {
    if (!missing) return;
    if (!writing && !asked) { setAsked(true); void more(); return; }
    if (!writing) return;
    const t = setTimeout(reload, 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  // Stay on the exercise on screen when new ones arrive before it.
  const openId = data?.items.find((i) => !i.answered)?.id;
  useEffect(() => { if (!currentId && openId) setCurrentId(openId); }, [currentId, openId]);

  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  const firstOpen = data.items.find((i) => !i.answered);
  const current = data.items.find((i) => i.id === currentId) ?? firstOpen;
  const nextOpen = current ? data.items.find((i) => i.position > current.position && !i.answered) ?? data.items.find((i) => i.id !== current.id && !i.answered) : undefined;
  const answeredInStage = (stage: string) => data.items.filter((i) => i.stage === stage && i.answered).length;
  /** First open exercise of the stage, or its first exercise to review when the stage is finished. */
  const jumpToStage = (stage: string) => { const inStage = data.items.filter((i) => i.stage === stage); const target = inStage.find((i) => !i.answered) ?? inStage[0]; if (target) setCurrentId(target.id); };
  const neighbour = (step: -1 | 1) => current && data.items.find((i) => i.position === current.position + step && i.answered);
  const setGap = (idx: number, val: string) => {
    const arr = Array.isArray(answer) ? [...answer] : Array(current?.gaps ?? 0).fill('');
    arr[idx] = val; setAnswer(arr);
  };
  const send = async (selfScore?: 0 | 0.5 | 1) => {
    if (!current) return;
    setBusy(true); setErr(null);
    try {
      setCurrentId(current.id);
      await api(`/portal/practice/${id}/items/${current.id}/answer`, { body: { answer, selfScore } });
      setCompare(null); setJustChecked(current.id);
      reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'ai_unavailable' && e.details) setCompare({ ...(e.details as Compare), message: e.message });
      else setErr((e as Error).message);
    } finally { setBusy(false); }
  };
  const displayAnswer = (i: ItemView) => i.type === 'single_choice' ? i.options?.[i.answer as number]
    : i.type === 'gap_fill' ? (i.answer as string[]).join(', ')
    : String(i.answer ?? '');
  const mood: Mood = busy ? 'think' : err || compare ? 'oops' : current?.answered && current.id === justChecked ? ((current.score ?? 0) >= 1 ? 'cheer' : 'encourage') : 'rest';
  const ready = answer !== null && answer !== '' && (!Array.isArray(answer) || answer.every((x) => x.trim() !== ''));

  return (
    <>
      <Link className="back" to="/me/practice">All practice</Link>
      <div className="page-head"><h1 className="small-title">{data.topic}</h1><AiPill origin={data.origin} /></div>
      <div className="stages" role="group" aria-label="Parts, from easy to hard">
        {STAGES.map((s, n) => (
          <button key={s.key} aria-current={current?.stage === s.key ? 'step' : undefined} aria-label={`Part ${n + 1}: ${s.label}, ${answeredInStage(s.key)} of 20 answered`} onClick={() => jumpToStage(s.key)}>
            <i><span style={{ width: `${answeredInStage(s.key) * 5}%` }} /></i>{n + 1}
          </button>
        ))}
      </div>

      {current ? (
        <section className="sheet stack">
          <div className="treo-line"><span className="muted small">{STAGE_LABEL[current.stage] ?? current.stage}, {current.position + 1} of {data.total}</span><Treo mood={mood} /></div>

          {current.answered ? (
            <>
              {current.type === 'gap_fill' ? (
                <div className="stack" style={{ gap: 6 }}>
                  <h3 style={{ margin: 0 }}>{current.prompt}</h3>
                  <p className="muted small" style={{ margin: 0 }}>Your answers: <strong>{(Array.isArray(current.answer) ? current.answer : []).join(', ') || '—'}</strong></p>
                </div>
              ) : <h3 style={{ margin: 0 }}>{current.prompt}</h3>}
              <div className={`notice ${(current.score ?? 0) >= 1 ? 'good' : 'warn'}`} role="status">
                <h3>{(current.score ?? 0) >= 1 ? 'Correct!' : (current.score ?? 0) > 0 ? 'Almost there' : 'Not quite'}</h3>
                {current.feedback && !/^((not )?correct[.!]?( Read the explanation to see why\.)?|You filled 0 of .*)$/i.test(current.feedback) && <p>{current.feedback}</p>}
                {current.explanation && <p>{current.explanation}</p>}
              </div>
              {current.type !== 'gap_fill' && current.answer !== undefined && <p style={{ margin: 0 }}>Your answer: <strong>{displayAnswer(current)}</strong></p>}
              {(current.score ?? 0) < 1 && current.type === 'single_choice' && typeof current.correctAnswer === 'number' && current.options && (
                <p style={{ margin: 0 }}>Correct answer: <strong>{current.options[current.correctAnswer]}</strong></p>
              )}
              {(current.score ?? 0) < 1 && current.type === 'gap_fill' && Array.isArray(current.correctAnswer) && (
                <p style={{ margin: 0 }}>Answers: <strong>{(current.correctAnswer as unknown as string[][]).map((g) => g.join(' / ')).join(', ')}</strong></p>
              )}
              {current.modelAnswer && <p style={{ margin: 0 }}>Example: <em>{current.modelAnswer}</em></p>}
              {current.strengths && current.strengths.length > 0 && <p className="small" style={{ margin: 0 }}>Good: {current.strengths.join('; ')}</p>}
              {current.weaknesses && current.weaknesses.length > 0 && <p className="small" style={{ margin: 0 }}>Work on: {current.weaknesses.join('; ')}</p>}
              <div className="row">
                <button className="btn primary wide" onClick={() => setCurrentId(nextOpen?.id ?? null)}>{nextOpen || missing ? 'Next' : 'See my results'}</button>
                {neighbour(-1) && <button className="btn quiet" onClick={() => setCurrentId(neighbour(-1)!.id)}>Previous answer</button>}
                {neighbour(1) && <button className="btn quiet" onClick={() => setCurrentId(neighbour(1)!.id)}>Next answer</button>}
              </div>
            </>
          ) : (
            <>
              {current.type === 'gap_fill' ? (
                <p style={{ margin: 0, fontSize: '1.1rem', lineHeight: 2.2 }}>{current.prompt.split('_____').map((part, i, arr) => (
                  <span key={i}>{part}{i < arr.length - 1 && <input className="gap-input" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} aria-label={`Gap ${i + 1}`} value={Array.isArray(answer) ? answer[i] ?? '' : ''} onChange={(e) => setGap(i, e.target.value)} />}</span>
                ))}</p>
              ) : <h3 style={{ margin: 0 }}>{current.prompt}</h3>}
              {current.type === 'single_choice' && current.options && (
                <div className="choices" role="radiogroup">{current.options.map((o, i) => (
                  <label key={i} className="choice"><input type="radio" name={current.id} checked={answer === i} onChange={() => setAnswer(i)} />{o}</label>
                ))}</div>
              )}
              {current.type === 'short_answer' && (
                <label className="field">Your answer
                  <span className="hint">Write complete sentences.</span>
                  <textarea rows={4} value={typeof answer === 'string' ? answer : ''} onChange={(e) => setAnswer(e.target.value)} />
                </label>
              )}
              <ErrorNote msg={err} />
              {compare ? (
                <div className="notice info stack" role="status">
                  <p>{compare.message}</p>
                  {compare.modelAnswer && <p>Example: <em>{compare.modelAnswer}</em></p>}
                  {compare.explanation && <p className="small">{compare.explanation}</p>}
                  <div className="row">
                    <button className="btn" disabled={busy} onClick={() => void send(1)}>I got it</button>
                    <button className="btn" disabled={busy} onClick={() => void send(0.5)}>Nearly</button>
                    <button className="btn" disabled={busy} onClick={() => void send(0)}>Not yet</button>
                  </div>
                  <button className="btn quiet" disabled={busy || !ready} onClick={() => void send()}>{busy ? 'Checking…' : 'Try the AI again'}</button>
                </div>
              ) : <button className="btn primary wide" disabled={busy || !ready} onClick={() => void send()}>{busy ? 'Checking…' : 'Check answer'}</button>}
            </>
          )}
        </section>
      ) : missing ? (
        <div className="empty" role="status">
          <Treo mood={writing ? 'think' : 'oops'} />
          <p>{writing ? 'Well done, you’re fast! Your next exercises are almost ready.' : 'We couldn’t write the next exercises yet.'}</p>
          {!writing && <button className="btn primary" onClick={() => void more()}>Try again</button>}
        </div>
      ) : (
        <>
          <div className="theirs"><Treo mood="cheer" /><p>You finished all {data.total}!</p></div>
          {data.summary ? (
            <>
              <div className="grid-2" style={{ alignItems: 'start' }}>
                <section className="sheet stack">
                  <h2 style={{ margin: 0 }}>You do this well</h2>
                  {data.summary.strengths.length === 0 ? <p className="muted" style={{ margin: 0 }}>Keep going to see what you do well.</p> : <ul style={{ margin: 0, paddingLeft: 20 }}>{data.summary.strengths.map((x, i) => <li key={i}>{x}</li>)}</ul>}
                </section>
                <section className="sheet stack">
                  <h2 style={{ margin: 0 }}>Practise more</h2>
                  {data.summary.weaknesses.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nothing to fix. Great work!</p> : <ul style={{ margin: 0, paddingLeft: 20 }}>{data.summary.weaknesses.map((x, i) => <li key={i}>{x}</li>)}</ul>}
                </section>
              </div>
              <section className="sheet stack" style={{ marginTop: 16 }}>
                <h2 style={{ margin: 0 }}>Next steps</h2>
                <p style={{ margin: 0 }}>{data.summary.advice}</p>
                <div><AiPill origin={data.origin} /></div>
              </section>
            </>
          ) : <div className="empty"><p>All 100 exercises answered. Your results are almost ready.</p></div>}
          <div className="row" style={{ marginTop: 16 }}>
            <Link className="btn primary" to="/me/practice">Practise something new</Link>
            <Link className="btn" to="/me/practice?tab=record">All my results</Link>
          </div>
        </>
      )}
    </>
  );
}
