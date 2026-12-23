import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, fmtDate, type Group } from '../api';
import { ErrorNote, Loading } from '../components/ui';
import { lastGroup, useLoad, useSession } from '../session';

interface Report {
  school: string; teacher: string | null; group: { id: string; name: string; level: string | null }; from: string; to: string;
  classes: { id: string; date: string; topic: string | null; goal: string | null; came: number; taken: number; homework: number }[];
  notClosed: { count: number; firstId: string | null };
  course: { taught: number; total: number };
  students: { id: string; name: string; came: number; taken: number; tasksDone: number; tasks: number; score: number | null; goalsReached: number; newGoals: string[] }[];
}
const day = (d: string) => fmtDate(d, { day: 'numeric', month: 'short' });
const PERIODS = [[7, '7 days'], [14, '14 days'], [30, '30 days']] as const;

const studentLine = (r: Report, s: Report['students'][number]) => [
  s.taken ? `Came to ${s.came} of ${s.taken} classes` : 'No attendance recorded',
  // Zeros for everybody only mean that the teacher does not record goals.
  r.course.total && r.students.some((x) => x.goalsReached) ? `${s.goalsReached} of ${r.course.total} goals reached` : '',
  s.tasks ? `${s.tasksDone} of ${s.tasks} tasks done${s.score == null ? '' : `, average ${s.score}%`}` : '',
].filter(Boolean).join('. ');

const asText = (r: Report, comment: string) => [
  `${r.group.name}: ${day(r.from)} to ${day(r.to)}`, [r.teacher, r.school].filter(Boolean).join(', '),
  r.course.total ? `Course: ${r.course.taught} of ${r.course.total} topics taught` : '',
  `\nClasses\n${r.classes.map((c) => `- ${day(c.date)}: ${c.topic ?? 'No topic'}${c.taken ? `, ${c.came} of ${c.taken} came` : ''}${c.homework ? ', homework sent' : ''}`).join('\n')}`,
  `\nStudents\n${r.students.map((s) => `- ${s.name}: ${studentLine(r, s)}${s.newGoals.length ? `. New goals: ${s.newGoals.join(', ')}` : ''}`).join('\n')}`,
  comment.trim() && `\nComments\n${comment.trim()}`,
].filter(Boolean).join('\n');

/** The report for the school writes itself from the classes already closed; the teacher reads it, adds a comment and sends it. */
export function SchoolReport() {
  const { me } = useSession();
  const [params, setParams] = useSearchParams();
  const groups = useLoad(async () => (await api<Group[]>('/groups')).filter((g) => me?.active?.role === 'admin' || g.teacherId === me?.user.id), []);
  const asked = params.get('group') ?? lastGroup.get();
  const groupId = groups.data?.find((g) => g.id === asked)?.id ?? groups.data?.[0]?.id ?? '';
  const days = PERIODS.find(([n]) => String(n) === params.get('days'))?.[0] ?? 14;
  const set = (k: string, v: string) => setParams((p) => { const q = new URLSearchParams(p); q.set(k, v); return q; }, { replace: true });
  const report = useLoad(() => (groupId ? api<Report>(`/reports/group/${groupId}?days=${days}`) : Promise.resolve(null)), [groupId, days]);
  const [comment, setComment] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => { setComment(''); setSaid(null); }, [groupId]);
  const r = report.data;
  const err = groups.error ?? report.error;
  const ready = !!r && r.group.id === groupId && r.classes.length > 0;
  const share = async () => {
    const text = asText(r!, comment);
    setSaid(null);
    try {
      if (navigator.share) await navigator.share({ title: `Report: ${r!.group.name}`, text });
      else { await navigator.clipboard.writeText(text); setSaid('Copied. Paste it in an email or a message.'); }
    } catch (e) { if ((e as Error).name !== 'AbortError') setSaid('Your phone did not let Treoo share it. Use “Print or save as PDF”.'); }
  };
  return (
    <div className="phone">
      <h1 className="no-print">School report</h1>
      <div className="stack no-print">
        {(groups.data?.length ?? 0) > 1 && <label className="field">Group<select value={groupId} onChange={(e) => set('group', e.target.value)}>{groups.data!.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
        <div className="chips" role="group" aria-label="Period">{PERIODS.map(([n, label]) => <button key={n} className="btn got" aria-pressed={n === days} onClick={() => set('days', String(n))}>{label}</button>)}</div>
        <ErrorNote msg={err} />
        {!!r?.notClosed.count && <div className="notice mark"><p>{r.notClosed.count === 1 ? 'One class is' : `${r.notClosed.count} classes are`} not closed yet, so {r.notClosed.count === 1 ? 'it is' : 'they are'} missing here. <Link to={`/classes/${r.notClosed.firstId}/close`}>Close {r.notClosed.count === 1 ? 'it' : 'the first one'}</Link></p></div>}
      </div>
      {!err && (!groups.data || (groupId && !r)) && <Loading />}
      {groups.data?.length === 0 && <div className="empty"><p>You have no groups yet.</p></div>}
      {r && !r.classes.length && <p className="muted">No closed classes in this period. The report writes itself as you close each class.</p>}
      {ready && (
        <>
          <article className="report">
            <header><h2>{r.group.name}</h2><p>{day(r.from)} to {day(r.to)}. {[r.teacher, r.school].filter(Boolean).join(', ')}</p>{r.course.total > 0 && <p><strong>{r.course.taught} of {r.course.total}</strong> course topics taught</p>}</header>
            <h3>Classes</h3>
            <ul>{r.classes.map((c) => <li key={c.id}><strong>{day(c.date)}. {c.topic ?? 'No topic'}</strong><span>{[c.taken ? `${c.came} of ${c.taken} came` : 'no attendance', c.homework ? 'homework sent' : ''].filter(Boolean).join(', ')}</span></li>)}</ul>
            <h3>Students</h3>
            <ul>{r.students.map((s) => <li key={s.id}><strong>{s.name}</strong><span>{studentLine(r, s)}</span>{s.newGoals.length > 0 && <span>New goals: {s.newGoals.join(', ')}</span>}</li>)}</ul>
            {comment.trim() && <div className="print-only"><h3>Comments</h3><p>{comment}</p></div>}
          </article>
          <div className="stack no-print">
            <label className="field">Add a comment (optional)<textarea rows={2} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} /></label>
            <p className="muted small" style={{ margin: 0 }}>It has your students’ names. Send it only to your school. Your private notes are not included.</p>
            {said && <p role="status" style={{ margin: 0 }}>{said}</p>}
            <button className="btn primary wide" onClick={share}>Share with my school</button>
            <button className="btn quiet wide" onClick={() => window.print()}>Print or save as PDF</button>
          </div>
        </>
      )}
    </div>
  );
}
