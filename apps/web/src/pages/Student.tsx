import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, fmtDate, today, type Exercise } from '../api';
import { MyAchievements } from '../components/Motivation';
import { ErrorNote, Loading, StatusPill } from '../components/ui';
import { useLoad } from '../session';
import { Treo } from '../components/Treo';
import { ClassWorksheets, GoalsAndAssessments, Library, ReviewMistakes } from './StudentV3';

interface DiaryRow { id: string; scheduledOn: string; topic: string; groupName: string; lessonTitle: string | null; objective: string | null; level: string | null; sharedNotes: string | null; hasBoard: boolean; myAttendance: string | null }
interface Task {
  id: string; dueOn: string | null; groupName: string; sessionDate: string | null; sessionId: string | null; attemptsLeft: number;
  exercise: Pick<Exercise, 'type' | 'prompt' | 'options' | 'points' | 'topic'> & { correctAnswer?: Exercise['correctAnswer']; gaps?: number };
  attempts: { id: string; answer: unknown; autoScore: number | null; teacherScore: number | null; feedback: string | null; createdAt: string }[];
}

/** My Classes: the same published classes, found by day or by topic. */
export function MyClasses() {
  const { data, error } = useLoad(() => api<DiaryRow[]>('/portal/diary'), []);
  const [view, setView] = useState<'date' | 'topic' | 'library'>('date');
  const groups = useMemo(() => {
    const m = new Map<string, DiaryRow[]>();
    for (const r of data ?? []) {
      const k = view === 'date' ? r.scheduledOn.slice(0, 7) : r.topic;
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    const entries = [...m.entries()];
    return view === 'topic' ? entries.sort(([a], [b]) => a.localeCompare(b)) : entries;
  }, [data, view]);

  return (
    <>
      <h1>Classes</h1>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={view === 'date'} onClick={() => setView('date')}>By date</button>
        <button role="tab" aria-selected={view === 'topic'} onClick={() => setView('topic')}>By topic</button>
        <button role="tab" aria-selected={view === 'library'} onClick={() => setView('library')}>Worksheets</button>
      </div>
      <ErrorNote msg={error} />
      {view === 'library' ? <Library /> : !data ? <Loading /> : data.length === 0 ? <div className="empty"><p>No classes here yet. After a class, your teacher shares it here.</p></div> : groups.map(([k, rows]) => (
        <section key={k}>
          <h2 className="day-head">{view === 'date' ? fmtDate(`${k}-15`, { month: 'long', year: 'numeric' }) : k}</h2>
          <ul className="list">
            {rows.map((r) => (
              <li key={r.id}><Link className="list-link" to={`/me/classes/${r.id}`}>
                <strong>{view === 'date' ? `${fmtDate(r.scheduledOn)}, ${r.topic}` : `${r.lessonTitle ?? r.topic}`}</strong>
                {r.myAttendance ? <StatusPill status={r.myAttendance} /> : <span />}
                <span className="muted small">{view === 'date' ? (r.lessonTitle ?? r.groupName) : `${fmtDate(r.scheduledOn)}, ${r.groupName}`}</span>
              </Link></li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

export function MyClass() {
  const { id } = useParams();
  const { data, error } = useLoad(() => api<DiaryRow & { activities: { title: string | null; kind: string | null; instructions: string | null; durationMinutes: number | null }[]; assignments: { id: string; prompt: string; dueOn: string | null }[]; vocab: { id: string; term: string; meaning: string | null; example: string | null }[] }>(`/portal/sessions/${id}`), [id]);
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  return (
    <>
      <Link className="back" to="/me/classes">All classes</Link>
      <div className="page-head"><div><h1>{data.lessonTitle ?? data.topic}</h1><p className="muted">{fmtDate(data.scheduledOn, { weekday: 'long', day: 'numeric', month: 'long' })}, {data.groupName}</p></div>{data.myAttendance && <StatusPill status={data.myAttendance} />}</div>
      {data.objective && <p><strong>Goal:</strong> {data.objective}</p>}
      {data.sharedNotes && <section className="sheet" style={{ marginBottom: 16 }}><h2>Notes from your teacher</h2><p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{data.sharedNotes}</p></section>}
      {data.activities.length > 0 && (
        <section className="stack" style={{ marginBottom: 16 }}>
          <h2 style={{ margin: 0 }}>What we did</h2>
          {/* Instructions are written for the teacher, so students see only the name of each activity. */}
          <ol className="did">{data.activities.map((a, i) => <li key={i}>{a.title ?? 'Activity'}</li>)}</ol>
        </section>
      )}
      <ClassWorksheets sessionId={data.id} />
      {data.vocab.length > 0 && <section className="sheet stack" style={{ marginBottom: 16 }}><h2 style={{ margin: 0 }}>Key vocabulary</h2><div className="word-list">{data.vocab.map((w) => <div key={w.id}><strong>{w.term}</strong><div className="small">{w.meaning}</div>{w.example && <div className="muted small"><em>{w.example}</em></div>}</div>)}</div><Link className="btn" style={{ justifySelf: 'start' }} to="/me/vocab">Practise these words</Link></section>}
      {data.hasBoard && <section className="sheet" style={{ marginBottom: 16 }}><h2>Board</h2><img src={`/api/sessions/${data.id}/board`} alt="Board from class" style={{ maxWidth: '100%', borderRadius: 8 }} /></section>}
      {data.assignments.length > 0 && <section className="sheet"><h2>{data.assignments.length} {data.assignments.length === 1 ? 'task' : 'tasks'} from this class</h2>{data.assignments[0]?.dueOn && <p>Due {fmtDate(data.assignments[0].dueOn)}</p>}<Link className="btn primary wide" to="/me/tasks">Go to my tasks</Link></section>}
    </>
  );
}

/** Tasks, one at a time: answer, see the result, go to the next one. */
export function MyTasks() {
  const { data, error, reload } = useLoad(() => api<Task[]>('/portal/assignments'), []);
  const [tab, setTab] = useState<'tasks' | 'done' | 'review'>('tasks');
  // The task on screen stays after answering, so the student reads the result before moving on.
  const [openId, setOpenId] = useState<string | null>(null);
  const pending = (data ?? []).filter((t) => t.attempts.length === 0);
  const done = (data ?? []).filter((t) => t.attempts.length > 0);
  const current = (data ?? []).find((t) => t.id === openId) ?? pending[0];
  const at = current ? pending.findIndex((t) => t.id === current.id) : -1;
  const next = current && (pending[at + 1] ?? pending.find((t) => t.id !== current.id));
  return (
    <>
      <h1>Tasks</h1>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'tasks'} onClick={() => setTab('tasks')}>To do</button>
        <button role="tab" aria-selected={tab === 'done'} onClick={() => { setTab('done'); setOpenId(null); }}>Answered</button>
        <button role="tab" aria-selected={tab === 'review'} onClick={() => { setTab('review'); setOpenId(null); }}>Mistakes</button>
      </div>
      <ErrorNote msg={error} />
      {tab === 'review' ? <ReviewMistakes /> : !data ? <Loading /> : tab === 'done' ? (
        done.length === 0 ? <div className="empty"><p>Your answers and your teacher’s comments will show here.</p></div> : <div className="stack">{done.map((t) => <TaskCard key={t.id} t={t} onDone={reload} />)}</div>
      ) : !current ? (
        <div className="empty"><p>All done. You have no tasks left.</p><Link className="btn primary" to="/me/practice">Practise something</Link></div>
      ) : (
        <div className="stack">
          {pending.length > 0 && <p className="muted" style={{ margin: 0 }}>{pending.length} {pending.length === 1 ? 'task' : 'tasks'} to do</p>}
          <TaskCard key={current.id} t={current} onDone={() => { setOpenId(current.id); reload(); }} />
          {next ? <button className={`btn ${current.attempts.length ? 'primary' : 'quiet'} wide`} onClick={() => setOpenId(next.id)}>{current.attempts.length ? 'Next task' : 'Skip for now'}</button>
            : current.attempts.length > 0 && <Link className="btn primary wide" to="/me">Finish</Link>}
        </div>
      )}
    </>
  );
}

function TaskCard({ t, onDone }: { t: Task; onDone: () => void }) {
  const [answer, setAnswer] = useState<number | boolean | string | string[] | null>(t.exercise.type === 'gap_fill' ? Array(t.exercise.gaps ?? 0).fill('') : null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ex = t.exercise;
  const latest = t.attempts[0];
  const score = latest ? latest.teacherScore ?? latest.autoScore : null;
  // A fully right answer needs no second attempt.
  const canAnswer = t.attemptsLeft > 0 && !(score != null && score >= ex.points);
  // After an answer the student reads the result first; a new answer is one tap away.
  const [again, setAgain] = useState(false);
  const answering = canAnswer && (!latest || again);
  const send = async () => {
    setBusy(true); setErr(null);
    try { await api(`/portal/assignments/${t.id}/attempts`, { body: { answer } }); setAnswer(t.exercise.type === 'gap_fill' ? Array(t.exercise.gaps ?? 0).fill('') : null); setAgain(false); onDone(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const show = (a: unknown) => ex.type === 'single_choice' ? ex.options?.[a as number] : ex.type === 'true_false' ? (a ? 'True' : 'False') : ex.type === 'gap_fill' ? (a as string[]).join(', ') : String(a);
  const right = ex.type === 'gap_fill' ? (Array.isArray(ex.correctAnswer) ? (ex.correctAnswer as unknown as string[][]).map((g) => g.join(' or ')).join(', ') : null) : ex.correctAnswer == null ? null : show(ex.correctAnswer);
  return (
    <article className="sheet stack">
      <div className="muted small">{[ex.topic, t.groupName, t.dueOn ? `${t.dueOn < today() ? 'was due' : 'due'} ${fmtDate(t.dueOn)}` : null].filter(Boolean).join(', ')}</div>
      {ex.type === 'gap_fill' && answering ? (
        <p style={{ margin: 0, fontSize: '1.1rem', lineHeight: 2.2 }}>{ex.prompt.split('_____').map((part, i, arr) => (
          <span key={i}>{part}{i < arr.length - 1 && <input className="gap-input" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} aria-label={`Gap ${i + 1}`} value={Array.isArray(answer) ? answer[i] ?? '' : ''} onChange={(e) => { const a = Array.isArray(answer) ? [...answer] : Array(t.exercise.gaps ?? 0).fill(''); a[i] = e.target.value; setAnswer(a); }} />}</span>
        ))}</p>
      ) : <h3 style={{ margin: 0 }}>{ex.prompt}</h3>}
      {latest && (
        <div className={`notice ${score == null || score >= ex.points ? 'good' : 'warn'}`} role="status">
          <h3>{score == null ? 'Sent to your teacher' : score >= ex.points ? 'Correct!' : score > 0 ? `Almost there: ${score} out of ${ex.points}` : 'Not quite'}</h3>
          <p>Your answer: <strong>{show(latest.answer)}</strong></p>
          {right != null && score != null && score < ex.points && <p>Correct answer: <strong>{right}</strong></p>}
          {score == null && <p>Your teacher will read it and answer you here.</p>}
          {latest.feedback && <p style={{ marginTop: 6 }}>Your teacher says: {latest.feedback}</p>}
        </div>
      )}
      {canAnswer && !answering && <button className="btn wide" onClick={() => setAgain(true)}>{score == null ? 'Change my answer' : 'Try again'}</button>}
      {answering && (
        <>
          {ex.type === 'single_choice' && <div className="choices" role="radiogroup">{ex.options?.map((o, i) => (
            <label key={i} className="choice"><input type="radio" name={t.id} checked={answer === i} onChange={() => setAnswer(i)} />{o}</label>
          ))}</div>}
          {ex.type === 'true_false' && <div className="choices" role="radiogroup">{[true, false].map((v) => (
            <label key={String(v)} className="choice"><input type="radio" name={t.id} checked={answer === v} onChange={() => setAnswer(v)} />{v ? 'True' : 'False'}</label>
          ))}</div>}
          {ex.type === 'short_answer' && <label className="field"><span className="sr-only">Your answer</span><textarea rows={3} value={typeof answer === 'string' ? answer : ''} onChange={(e) => setAnswer(e.target.value)} /></label>}
          <ErrorNote msg={err} />
          <div className="row"><button className="btn primary" disabled={busy || answer === null || answer === '' || (Array.isArray(answer) && answer.some((x) => !x.trim()))} onClick={send}>{busy ? 'Sending…' : 'Send answer'}</button><span className="muted small">{t.attemptsLeft} {t.attemptsLeft === 1 ? 'try' : 'tries'} left</span></div>
        </>
      )}
    </article>
  );
}

interface CoursePath { groupId: string; groupName: string; level: string | null; topics: { id: string; title: string; objective: string | null; unit: string; seen: boolean }[] }
type GoalState = 'reached' | 'practising' | 'not_started';
interface CourseGoals {
  groupId: string; groupName: string; level: string | null; total: number; reached: number; practising: number; notStarted: number;
  goals: { id: string; title: string; objective: string | null; state: GoalState; reachedOn: string | null; evidence: string | null }[];
}
interface Step { id: string; title: string; text: string | null; note?: string | null; state: GoalState }

/** The course as a staircase: one step per goal or topic, filled from the bottom as they are done. */
function Climb({ heading, group, list, steps }: { heading: string; group: string; list: string; steps: Step[] }) {
  const n = steps.length;
  const done = steps.filter((s) => s.state === 'reached').length;
  const w = 320 / n; const rise = Math.min(16, 104 / n);
  const top = (i: number) => 168 - 22 - i * rise;
  const at = Math.max(0, done - 1);
  return (
    <section className="climb">
      <h2>{heading}</h2>
      <p>{group}</p>
      <svg viewBox="0 0 320 168" role="img" aria-label={heading}>
        {steps.map((s, i) => <rect key={s.id} className={i < done ? 'on' : ''} x={i * w + 1} y={top(i)} width={w - 2} height={168 - top(i) + 8} rx={Math.min(6, w / 4)} />)}
        <Treo mood={done === n ? 'cheer' : 'rest'} x={Math.min(320 - 40, Math.max(0, at * w + w / 2 - 19))} y={top(at) - 40} width="38" height="41" />
      </svg>
      <details><summary>{list}</summary>
        <ul>{steps.map((s) => <li key={s.id} className={s.state}><strong>{s.title}{s.state !== 'not_started' && <span className="sr-only">{s.state === 'reached' ? ' (done)' : ' (practising)'}</span>}</strong>{s.text && <span>{s.text}</span>}{s.note && <span className="note">{s.note}</span>}</li>)}</ul>
      </details>
    </section>
  );
}

const goalNote = (g: CourseGoals['goals'][number]) => g.state === 'reached'
  ? [g.reachedOn && `Reached ${fmtDate(g.reachedOn)}`, g.evidence].filter(Boolean).join('. ')
  : g.state === 'practising' ? g.evidence ?? 'You’re practising this' : null;

/** Goals the teacher has confirmed, or the topics seen in class when the course has no goals yet. */
function CourseClimb({ path, course }: { path?: CoursePath; course?: CourseGoals }) {
  if (course && course.total > 0) {
    return <Climb heading={`${course.reached} of ${course.total} goals reached`} group={course.groupName} list="See the goals"
      steps={course.goals.map((g) => ({ id: g.id, title: g.title, text: g.objective, note: goalNote(g), state: g.state }))} />;
  }
  if (!path?.topics.length) return null;
  return <Climb heading={`${path.topics.filter((t) => t.seen).length} of ${path.topics.length} topics seen in class`} group={path.groupName} list="See the topics"
    steps={path.topics.map((t) => ({ id: t.id, title: t.title, text: t.objective, state: t.seen ? 'reached' : 'not_started' }))} />;
}

export function MyProgress() {
  const { data, error } = useLoad(() => api<{ attendance: Record<string, number>; topics: { topic: string; tasks: number; pct: number | null }[] }>('/portal/progress'), []);
  const path = useLoad(() => api<CoursePath[]>('/portal/path'), []);
  const outcomes = useLoad(() => api<{ courses: CourseGoals[] }>('/portal/outcomes'), []);
  const failed = error ?? path.error ?? outcomes.error;
  if (failed) return <ErrorNote msg={failed} />;
  if (!data || !path.data || !outcomes.data) return <Loading />;
  const courses = outcomes.data.courses;
  const groupIds = [...new Set([...path.data.map((p) => p.groupId), ...courses.map((c) => c.groupId)])];
  const attended = (data.attendance.present ?? 0) + (data.attendance.late ?? 0);
  const counted = attended + (data.attendance.absent ?? 0);
  return (
    <>
      <h1>Progress</h1>
      {groupIds.map((id) => <CourseClimb key={id} path={path.data?.find((p) => p.groupId === id)} course={courses.find((c) => c.groupId === id)} />)}
      <MyAchievements />
      <section className="fact"><b>{counted ? `${attended} of ${counted}` : 'No classes yet'}</b><span>{counted ? 'classes attended' : 'Your attendance will show here.'}{data.attendance.late ? `, ${data.attendance.late} late` : ''}</span></section>
      <h2>Your results by topic</h2>
      {data.topics.length === 0 ? <div className="empty"><p>Answer a task to see your first result.</p><Link className="btn primary" to="/me/tasks">Go to tasks</Link></div> : (
        <ul className="list">{data.topics.map((t) => (
          <li key={t.topic} className="result">
            <strong>{t.topic}</strong><span className="muted">{t.pct == null ? 'Waiting for your teacher' : `${t.pct}%`}</span>
            {t.pct != null && <div className="meter"><span style={{ width: `${t.pct}%` }} /></div>}
            {t.pct != null && t.pct < 80 && <Link to={`/me/practice?topic=${encodeURIComponent(t.topic)}`}>Practise this</Link>}
          </li>
        ))}</ul>
      )}
      <GoalsAndAssessments />
    </>
  );
}
