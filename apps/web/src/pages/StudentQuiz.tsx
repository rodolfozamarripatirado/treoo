import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../api';
import { Treo } from '../components/Treo';
import { ErrorNote, Loading } from '../components/ui';
import { usePoll } from '../components/usePoll';
import '../quiz.css';

interface Quiz {
  id: string; position: number; phase: 'question' | 'answer' | 'done'; total: number;
  question?: { prompt: string; options: string[] }; choice?: number | null;
  reveal?: { answer: number; explanation: string | null };
  result?: { answered: number; right: number };
}

/** Calls the student to the game from any page, as soon as the teacher starts it. */
export function QuizCall() {
  const playing = useLocation().pathname.startsWith('/me/quiz/');
  const { data } = usePoll(() => api<{ id: string | null }>('/portal/quiz'), playing ? null : 5000);
  if (playing || !data?.id) return null;
  return <div className="quiz-call" role="status"><Treo mood="hello" /><b>Class quiz!</b><Link to={`/me/quiz/${data.id}`}>Join</Link></div>;
}

/** The student's side of the review game. The teacher sets the pace and nobody else sees these answers. */
export function StudentQuiz() {
  const { id = '' } = useParams();
  const [over, setOver] = useState(false);
  const { data: q, error, put, reload } = usePoll(() => api<Quiz>(`/portal/quiz/${id}`), over ? null : 2000);
  const [sending, setSending] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const phase = q?.phase, at = q?.position;
  useEffect(() => setOver(phase === 'done'), [phase]);
  useEffect(() => { setErr(null); window.scrollTo(0, 0); }, [at, phase]);
  if (!q) return error ? <><ErrorNote msg={error} /><Link className="btn" to="/me">Go home</Link></> : <Loading />;

  if (q.result) {
    const { right, answered } = q.result;
    return (
      <div className="one ready">
        <Treo mood={answered ? 'cheer' : 'hello'} />
        <h1>{answered ? 'Good game!' : 'This quiz has finished'}</h1>
        {right > 0 && <p className="tally">You got <b>{right} of {answered}</b></p>}
        {answered > 0 && <p>Only you and your teacher can see this.</p>}
        <Link className="btn primary wide" to="/me">Finish</Link>
      </div>
    );
  }

  const { question, reveal, choice = null } = q;
  const mine = sending ?? choice;
  const send = async (n: number) => {
    setSending(n); setErr(null);
    try { await api(`/portal/quiz/${id}/answer`, { body: { position: q.position, choice: n } }); put({ ...q, choice: n }); }
    catch (e) { setErr((e as Error).message); void reload(); } finally { setSending(null); }
  };
  const right = reveal && choice === reveal.answer;
  return (
    <div className="one quiz">
      <div className="why"><span>Question {q.position + 1} of {q.total}</span><Treo mood={reveal ? (right ? 'cheer' : 'encourage') : mine === null ? 'rest' : 'listen'} /></div>
      <h1>{question!.prompt}</h1>
      <div className="choices">{question!.options.map((o, i) => (
        <button key={i} className={`choice quiz-choice ${reveal?.answer === i ? 'correct' : ''}`} aria-pressed={mine === i} disabled={!!reveal || sending !== null} onClick={() => void send(i)}>{o}</button>
      ))}</div>
      <ErrorNote msg={err ?? error} />
      {reveal
        ? <div className={`notice ${right ? 'good' : ''}`} role="status"><h3>{right ? 'You got it!' : choice === null ? 'Here’s the answer' : 'Now you know!'}</h3>{reveal.explanation && <p>{reveal.explanation}</p>}<p>Wait for the next one.</p></div>
        : <p className="quiz-hint" role="status">{choice === null ? 'Tap your answer.' : 'Got it! You can still change it.'}</p>}
    </div>
  );
}
