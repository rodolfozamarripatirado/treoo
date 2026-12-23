import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, fmtDate } from '../api';
import { AiPill, ErrorNote, Loading } from '../components/ui';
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
interface SessionDetail extends SessionRow { items: ItemView[] }
interface RankRowData { skill: string; attempts: number; accuracyPct: number }
interface Profile {
  totals: { sessions: number; completed: number; answered: number; accuracyPct: number | null };
  ranking: RankRowData[]; strengths: RankRowData[]; weaknesses: RankRowData[];
  latestSummary: { topic: string; completedAt: string | null; origin: string; summary: Summary | null } | null;
  sessions: SessionRow[];
}

const STAGES = [
  { key: 'b1_choice', label: 'B1 · Multiple choice' },
  { key: 'b1_gaps', label: 'B1 · Fill the gaps' },
  { key: 'b2_gaps', label: 'B2 · Fill the gaps' },
  { key: 'c1_short', label: 'C1 · Build sentences' },
  { key: 'c2_short', label: 'C2 · Full sentences' },
] as const;
const STAGE_LABEL: Record<string, string> = Object.fromEntries(STAGES.map((s) => [s.key, s.label]));

export function Practice() {
  const { id } = useParams();
  return id ? <PracticeSession key={id} id={id} /> : <PracticeHome />;
}

function PracticeHome() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<'new' | 'record'>(params.get('tab') === 'record' ? 'record' : 'new');
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sessions = useLoad(() => api<SessionRow[]>('/portal/practice'), []);
  const start = async () => {
    setBusy(true); setErr(null);
    try {
      const s = await api<SessionRow>('/portal/practice', { body: { topic } });
      navigate(`/me/practice/${s.id}`);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <>
      <div className="page-head"><div><h1>Practice with AI</h1><p className="muted">Say what you want to practise. The AI writes a 100-exercise set that grows from B1 to C2 and keeps your record of strengths and weaknesses.</p></div></div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'new'} onClick={() => setTab('new')}>New practice</button>
        <button role="tab" aria-selected={tab === 'record'} onClick={() => setTab('record')}>My record</button>
      </div>
      {tab === 'record' ? <PracticeRecord /> : (
        <>
          <section className="sheet stack">
            <label className="field">What do you want to practise?
              <span className="hint">Write it in your own words. Example: “I want to practise the second conditional for job interviews.”</span>
              <textarea rows={3} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. I want to practise conditionals and travel vocabulary" maxLength={600} />
            </label>
            <ErrorNote msg={err} />
            <div className="row">
              <button className="btn primary" disabled={busy || topic.trim().length < 3} onClick={() => void start()}>{busy ? 'Creating your 100 exercises…' : 'Create 100 exercises'}</button>
              {busy && <span className="muted small">The AI writes five stages of 20. This can take a moment.</span>}
            </div>
          </section>
          <section className="sheet stack" style={{ marginTop: 16 }}>
            <h2 style={{ margin: 0 }}>How the 100 exercises work</h2>
            <ol className="stops" style={{ margin: 0 }}>
              <li><strong>B1 · Multiple choice</strong> — choose the correct option.</li>
              <li><strong>B1 · Fill the gaps</strong> — complete the missing words.</li>
              <li><strong>B2 · Fill the gaps</strong> — harder sentences at B2.</li>
              <li><strong>C1 · Build sentences</strong> — write complete sentences with a target structure.</li>
              <li><strong>C2 · Full sentences</strong> — create your own complete sentences.</li>
            </ol>
            <p className="muted small" style={{ margin: 0 }}>Closed answers are graded automatically. Written answers are evaluated by the AI. Results are grouped by skill to rank your strengths and weaknesses.</p>
          </section>
          <h2 style={{ marginTop: 24 }}>Continue practising</h2>
          {!sessions.data ? <Loading /> : sessions.data.length === 0 ? <p className="muted">No practice sets yet.</p> : (
            <div className="stack">{sessions.data.map((s) => (
              <Link key={s.id} className="list-link" to={`/me/practice/${s.id}`}>
                <strong>{s.topic}</strong>
                <span className={`pill ${s.status === 'completed' ? 'ready' : 'draft'}`}>{s.status === 'completed' ? 'Completed' : 'In progress'}</span>
                <span className="muted small">{s.answered} of {s.total} answered, {fmtDate(s.createdAt)}</span>
              </Link>
            ))}</div>
          )}
        </>
      )}
    </>
  );
}

function PracticeRecord() {
  const { data, error } = useLoad(() => api<Profile>('/portal/practice/profile'), []);
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  return (
    <div className="stack">
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <section className="sheet stack">
          <h2 style={{ margin: 0 }}>My practice</h2>
          <p style={{ fontFamily: 'var(--display)', fontSize: '2rem', margin: 0 }}>{data.totals.answered} exercises</p>
          <p className="muted" style={{ margin: 0 }}>{data.totals.sessions} {data.totals.sessions === 1 ? 'set' : 'sets'} started, {data.totals.completed} completed{data.totals.accuracyPct == null ? '' : `, ${data.totals.accuracyPct}% accuracy`}</p>
        </section>
        <section className="sheet stack">
          <h2 style={{ margin: 0 }}>AI recap</h2>
          {data.latestSummary?.summary ? (
            <>
              <div className="muted small">From “{data.latestSummary.topic}”{data.latestSummary.completedAt ? `, ${fmtDate(data.latestSummary.completedAt)}` : ''}</div>
              {data.latestSummary.summary.strengths.length > 0 && <div><strong>Strengths</strong><ul style={{ margin: '4px 0 0', paddingLeft: 20 }}>{data.latestSummary.summary.strengths.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
              {data.latestSummary.summary.weaknesses.length > 0 && <div><strong>Weaknesses</strong><ul style={{ margin: '4px 0 0', paddingLeft: 20 }}>{data.latestSummary.summary.weaknesses.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
              {data.latestSummary.summary.advice && <p style={{ margin: 0 }}>{data.latestSummary.summary.advice}</p>}
            </>
          ) : <p className="muted" style={{ margin: 0 }}>Finish a 100-exercise set to get an AI recap.</p>}
        </section>
      </div>
      <section className="sheet stack">
        <h2 style={{ margin: 0 }}>Strengths</h2>
        {data.strengths.length === 0 ? <p className="muted" style={{ margin: 0 }}>Answer exercises to build your ranking.</p> : data.strengths.map((r) => <RankBar key={r.skill} r={r} />)}
      </section>
      <section className="sheet stack">
        <h2 style={{ margin: 0 }}>Weaknesses to work on</h2>
        {data.weaknesses.length === 0 ? <p className="muted" style={{ margin: 0 }}>No weak skills yet.</p> : data.weaknesses.map((r) => <RankBar key={r.skill} r={r} />)}
      </section>
      {data.ranking.length > 0 && (
        <section className="sheet stack">
          <h2 style={{ margin: 0 }}>Full skill ranking</h2>
          <ol style={{ margin: 0, paddingLeft: 20 }}>{data.ranking.map((r) => <li key={r.skill}>{r.skill}: {r.accuracyPct}% over {r.attempts} exercises</li>)}</ol>
        </section>
      )}
    </div>
  );
}

function RankBar({ r }: { r: RankRowData }) {
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}><strong>{r.skill}</strong><span className="muted small">{r.attempts} exercises, {r.accuracyPct}%</span></div>
      <div className="meter"><span style={{ width: `${r.accuracyPct}%` }} /></div>
    </div>
  );
}

function PracticeSession({ id }: { id: string }) {
  const { data, error, reload } = useLoad(() => api<SessionDetail>(`/portal/practice/${id}`), [id]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [answer, setAnswer] = useState<number | string | string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setAnswer(null); setErr(null); }, [currentId]);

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
  const send = async () => {
    if (!current) return;
    setBusy(true); setErr(null);
    try {
      setCurrentId(current.id);
      await api(`/portal/practice/${id}/items/${current.id}/answer`, { body: { answer } });
      reload();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const displayAnswer = (i: ItemView) => i.type === 'single_choice' ? i.options?.[i.answer as number]
    : i.type === 'gap_fill' ? (i.answer as string[]).join(', ')
    : String(i.answer ?? '');
  const ready = answer !== null && answer !== '' && (!Array.isArray(answer) || answer.every((x) => x.trim() !== ''));

  return (
    <>
      <Link className="back" to="/me/practice">Back to practice</Link>
      <div className="page-head">
        <div><h1>{data.topic}</h1><p className="muted">100 exercises from B1 to C2 · {data.answered} answered</p></div>
        <AiPill origin={data.origin} />
      </div>
      <div className="meter" style={{ marginBottom: 16 }}><span style={{ width: `${(data.answered / data.total) * 100}%` }} /></div>
      <div className="tabs" role="tablist" aria-label="Stages" style={{ flexWrap: 'wrap' }}>
        {STAGES.map((s) => (
          <button key={s.key} role="tab" aria-selected={current?.stage === s.key} onClick={() => jumpToStage(s.key)}>
            {s.label} {answeredInStage(s.key)}/20
          </button>
        ))}
      </div>

      {current ? (
        <section className="sheet stack">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="muted small">Exercise {current.position + 1} of {data.total} · {STAGE_LABEL[current.stage] ?? current.stage}</div>
            <span className="pill">{current.cefr}</span>
          </div>
          <div className="muted small">Focus skill: {current.skill}</div>

          {current.answered ? (
            <>
              {current.type === 'gap_fill' ? (
                <div className="stack" style={{ gap: 6 }}>
                  <h3 style={{ margin: 0 }}>{current.prompt}</h3>
                  <p className="muted small" style={{ margin: 0 }}>Your answers: <strong>{(Array.isArray(current.answer) ? current.answer : []).join(', ') || '—'}</strong></p>
                </div>
              ) : <h3 style={{ margin: 0 }}>{current.prompt}</h3>}
              <div className={`notice ${(current.score ?? 0) >= 1 ? 'info' : 'warn'}`}>
                <p>Score: <strong>{Math.round((current.score ?? 0) * 100)}%</strong>. {current.feedback}</p>
              </div>
              {current.type !== 'gap_fill' && current.answer !== undefined && <p style={{ margin: 0 }}>Your answer: <strong>{displayAnswer(current)}</strong></p>}
              {current.type === 'single_choice' && typeof current.correctAnswer === 'number' && current.options && (
                <p style={{ margin: 0 }}>Correct answer: <strong>{current.options[current.correctAnswer]}</strong></p>
              )}
              {current.type === 'gap_fill' && Array.isArray(current.correctAnswer) && (
                <p style={{ margin: 0 }}>Answers: <strong>{(current.correctAnswer as unknown as string[][]).map((g) => g.join(' / ')).join(', ')}</strong></p>
              )}
              {current.modelAnswer && <p style={{ margin: 0 }}>Model answer: <em>{current.modelAnswer}</em></p>}
              {current.explanation && <p className="muted small" style={{ margin: 0 }}>{current.explanation}</p>}
              {current.strengths && current.strengths.length > 0 && <p className="small" style={{ margin: 0 }}>Good: {current.strengths.join('; ')}</p>}
              {current.weaknesses && current.weaknesses.length > 0 && <p className="small" style={{ margin: 0 }}>Work on: {current.weaknesses.join('; ')}</p>}
              <div className="row">
                <button className="btn primary" onClick={() => setCurrentId(nextOpen?.id ?? null)}>{nextOpen ? 'Next exercise' : 'See my recap'}</button>
                {neighbour(-1) && <button className="btn quiet" onClick={() => setCurrentId(neighbour(-1)!.id)}>Previous answer</button>}
                {neighbour(1) && <button className="btn quiet" onClick={() => setCurrentId(neighbour(1)!.id)}>Next answer</button>}
              </div>
            </>
          ) : (
            <>
              {current.type === 'gap_fill' ? (
                <p style={{ margin: 0, fontSize: '1.1rem', lineHeight: 2.2 }}>{current.prompt.split('_____').map((part, i, arr) => (
                  <span key={i}>{part}{i < arr.length - 1 && <input className="gap-input" aria-label={`Gap ${i + 1}`} value={Array.isArray(answer) ? answer[i] ?? '' : ''} onChange={(e) => setGap(i, e.target.value)} />}</span>
                ))}</p>
              ) : <h3 style={{ margin: 0 }}>{current.prompt}</h3>}
              {current.type === 'single_choice' && current.options && (
                <div className="choices" role="radiogroup">{current.options.map((o, i) => (
                  <label key={i} className="choice"><input type="radio" name={current.id} checked={answer === i} onChange={() => setAnswer(i)} />{o}</label>
                ))}</div>
              )}
              {current.type === 'short_answer' && (
                <label className="field">Your answer
                  <span className="hint">Write complete sentences. The AI checks grammar, range and task completion.</span>
                  <textarea rows={4} value={typeof answer === 'string' ? answer : ''} onChange={(e) => setAnswer(e.target.value)} />
                </label>
              )}
              <ErrorNote msg={err} />
              <button className="btn primary" style={{ justifySelf: 'start' }} disabled={busy || !ready} onClick={() => void send()}>{busy ? 'Checking…' : 'Check answer'}</button>
            </>
          )}
        </section>
      ) : (
        <>
          {data.summary ? (
            <>
              <div className="grid-2" style={{ alignItems: 'start' }}>
                <section className="sheet stack">
                  <h2 style={{ margin: 0 }}>Strengths</h2>
                  {data.summary.strengths.length === 0 ? <p className="muted" style={{ margin: 0 }}>Keep going to see your strengths.</p> : <ul style={{ margin: 0, paddingLeft: 20 }}>{data.summary.strengths.map((x, i) => <li key={i}>{x}</li>)}</ul>}
                </section>
                <section className="sheet stack">
                  <h2 style={{ margin: 0 }}>Weaknesses</h2>
                  {data.summary.weaknesses.length === 0 ? <p className="muted" style={{ margin: 0 }}>No clear weak areas yet.</p> : <ul style={{ margin: 0, paddingLeft: 20 }}>{data.summary.weaknesses.map((x, i) => <li key={i}>{x}</li>)}</ul>}
                </section>
              </div>
              <section className="sheet stack" style={{ marginTop: 16 }}>
                <h2 style={{ margin: 0 }}>Next steps</h2>
                <p style={{ margin: 0 }}>{data.summary.advice}</p>
                <div><AiPill origin={data.origin} /></div>
              </section>
            </>
          ) : <div className="empty"><p>All 100 exercises answered. Your recap is being prepared.</p></div>}
          <div className="row" style={{ marginTop: 16 }}>
            <Link className="btn primary" to="/me/practice">Start a new set</Link>
            <Link className="btn" to="/me/practice?tab=record">See my full record</Link>
          </div>
        </>
      )}
    </>
  );
}
