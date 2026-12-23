import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { Treo } from '../components/Treo';
import { AiPill, ErrorNote } from '../components/ui';
import { usePoll } from '../components/usePoll';
import '../quiz.css';

interface Asked { skill: string; prompt: string; correct: string; right: number; answered: number }
interface Quiz {
  id: string; position: number; phase: 'question' | 'answer' | 'done'; total: number; origin: string | null;
  answered?: number; here?: number; question?: { prompt: string; options: string[] };
  reveal?: { answer: number; explanation: string | null; counts: number[] };
  result?: { known: Asked[]; review: Asked[]; students: { id: string; name: string; answered: number; right: number }[] };
}
type Reply = { quiz: Quiz | null };

/** The teacher's side of the review game. It opens already started: one question at a time, then what to look at again. */
export function ClassQuiz() {
  const { id = '' } = useParams();
  const [over, setOver] = useState(false);
  const { data, error, put } = usePoll(() => api<Reply>(`/sessions/${id}/quiz`), over ? null : 2000);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const q = data?.quiz;
  const phase = q?.phase;
  useEffect(() => setOver(phase === 'done'), [phase]);

  const act = useCallback(async (path: string, body: object) => {
    setBusy(true); setErr(null);
    try { put(await api<Reply>(`/sessions/${id}/${path}`, { method: 'POST', body })); window.scrollTo(0, 0); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }, [id, put]);
  const start = useCallback(() => act('quiz', {}), [act]);
  // The tap that opened this page already asked for a game.
  const none = !!data && !data.quiz;
  useEffect(() => { if (none) void start(); }, [none, start]);

  const top = (action?: { label: string; onClick: () => void }) => <header><Link to={`/classes/${id}/teach`}>Back to class</Link>{action && <button disabled={busy} onClick={action.onClick}>{action.label}</button>}</header>;
  if (!q || (busy && phase === 'done')) {
    const failed = err ?? (data ? null : error);
    return (
      <main className="teach">{top()}
        <div className="quiz-wait" role="status"><Treo mood={failed ? 'oops' : 'think'} /><h1>{failed ? 'The quiz isn’t ready' : 'Getting 5 questions ready…'}</h1>{!failed && <p>Ask everyone to open Treoo on their phone.</p>}</div>
        <ErrorNote msg={failed} />
        {err && <footer><button className="btn primary wide" onClick={() => void start()}>Try again</button></footer>}
      </main>
    );
  }
  if (q.result) return <Result id={id} q={q} err={err} onAgain={() => void start()} />;

  const step = (stop = false) => act('quiz/next', { quizId: q.id, position: q.position, phase: q.phase, stop });
  const { question, reveal, answered = 0, here = 0 } = q;
  const last = q.position + 1 === q.total;
  return (
    <main className="teach">
      {top({ label: 'End quiz', onClick: () => void step(true) })}
      <p className="muted teach-kind">Question {q.position + 1} of {q.total} <AiPill origin={q.origin === 'mock' ? 'mock' : null} /></p>
      <h1>{question!.prompt}</h1>
      <ul className="quiz-options">{question!.options.map((o, i) => (
        <li key={i} className={reveal?.answer === i ? 'right' : ''}>
          {reveal && <i style={{ width: `${answered ? (reveal.counts[i]! / answered) * 100 : 0}%` }} />}
          <span>{o}{reveal?.answer === i && <span className="sr-only"> (right answer)</span>}</span>{reveal && <b>{reveal.counts[i]}<span className="sr-only"> answers</span></b>}
        </li>
      ))}</ul>
      {reveal?.explanation && <p className="teach-check">{reveal.explanation}</p>}
      <footer>
        <ErrorNote msg={err ?? error} />
        {!reveal && <p className="quiz-count" role="status"><b>{answered}</b> of {here} answered</p>}
        <button className="btn primary wide" disabled={busy} onClick={() => void step()}>{!reveal ? 'Show the answer' : last ? 'See how the class did' : 'Next question'}</button>
      </footer>
    </main>
  );
}

function Result({ id, q, err, onAgain }: { id: string; q: Quiz; err: string | null; onAgain: () => void }) {
  const { known, review, students } = q.result!;
  const played = students.length;
  return (
    <main className="teach">
      <header><Link to={`/classes/${id}/teach`}>Back to class</Link></header>
      <div className="quiz-head"><Treo mood={!played ? 'rest' : review.length > known.length ? 'encourage' : 'cheer'} />
        <h1>{!played ? 'Nobody answered this time' : !review.length ? 'Your class knows this!' : known.length ? 'Here’s what to look at again' : 'Worth another look together'}</h1></div>
      {review.length > 0 && <Part title="Look at again" kind="again" list={review} />}
      {known.length > 0 && <Part title="They know this" kind="known" list={known} />}
      {played > 0 && (
        <details className="quiz-each"><summary>Each student</summary>
          <p className="muted">Only you can see this.</p>
          <ul>{students.map((s) => <li key={s.id}><span>{s.name}</span><b>{s.right} of {s.answered} right</b></li>)}</ul>
        </details>
      )}
      <footer>
        <ErrorNote msg={err} />
        <Link className="btn primary wide" to={`/classes/${id}/teach`}>Back to class</Link>
        <button className="btn quiet wide" onClick={onAgain}>Play again with new questions</button>
      </footer>
    </main>
  );
}

const Part = ({ title, kind, list }: { title: string; kind: string; list: Asked[] }) => (
  <section className={`quiz-part ${kind}`}><h2>{title}</h2>
    <ul>{list.map((x, i) => <li key={i}><b>{x.skill}</b><span>{x.prompt}</span><span>Answer: <strong>{x.correct}</strong></span><em>{x.right} of {x.answered} got it</em></li>)}</ul>
  </section>
);
