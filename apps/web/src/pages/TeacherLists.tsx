import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtDate, type Group } from '../api';
import { ErrorNote, Loading } from '../components/ui';
import { useLoad } from '../session';
import type { Dash } from './Today';

/** Everything waiting for the teacher after class: answers to mark and classes to share. */
export function MarkList() {
  const { data, error } = useLoad(() => api<Dash>('/dashboard'), []);
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  return (
    <div className="phone">
      <h1>Mark</h1>
      <p className="muted">Multiple choice and gap tasks mark themselves. Written answers wait here for you.</p>
      {data.toMark.length === 0 ? <div className="empty"><p>No answers waiting.</p></div> : (
        <ul className="list">{data.toMark.map((m) => (
          <li key={m.assignmentId}><Link className="list-link" to={`/groups/${m.groupId}?open=${m.assignmentId}`}>
            <strong>{m.prompt}</strong><span className="pill draft">{m.pending} to mark</span><span className="muted small">{m.groupName}</span>
          </Link></li>
        ))}</ul>
      )}
      {data.toPublish.length > 0 && (
        <section>
          <h2>Taught but not published</h2>
          <p className="muted small">Students only see a class after you publish it.</p>
          <ul className="list">{data.toPublish.map((s) => (
            <li key={s.id}><Link className="list-link" to={`/classes/${s.id}`}><strong>{fmtDate(s.scheduledOn)}</strong><span /><span className="muted small">{[s.groupName, s.topic].filter(Boolean).join(', ')}</span></Link></li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}

interface StudentRow { id: string; displayName: string; present: number; late: number; absent: number; excused: number; avgScore: number | null }

/** One group at a time, with the students who may need attention first. */
export function StudentList() {
  const groups = useLoad(() => api<Group[]>('/groups'), []);
  const dash = useLoad(() => api<Dash>('/dashboard'), []);
  const [picked, setPicked] = useState('');
  const groupId = picked || groups.data?.[0]?.id || '';
  const list = useLoad(() => (groupId ? api<{ students: StudentRow[] }>(`/progress/group?groupId=${groupId}`) : Promise.resolve({ students: [] })), [groupId]);
  const reasons = new Map((dash.data?.attention ?? []).map((a) => [a.id, a.reasons]));
  const rows = [...(list.data?.students ?? [])].sort((a, b) => Number(reasons.has(b.id)) - Number(reasons.has(a.id)));
  const err = groups.error ?? list.error;
  return (
    <div className="phone">
      <h1>Students</h1>
      <p className="muted">Open a student to see their attendance, tasks and progress.</p>
      <ErrorNote msg={err} />
      {(groups.data?.length ?? 0) > 1 && <label className="field">Group<select value={groupId} onChange={(e) => setPicked(e.target.value)}>{groups.data!.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
      {!err && (!groups.data || !list.data) ? <Loading /> : rows.length === 0 ? !err && <div className="empty"><p>{groups.data?.length ? 'No students in this group yet.' : 'You have no groups yet. Your academy administrator can assign you one.'}</p></div> : (
        <ul className="list">{rows.map((s) => {
          const came = s.present + s.late, all = came + s.absent;
          return (
            <li key={s.id}><Link className="list-link" to={`/students/${s.id}`}>
              <strong>{s.displayName}</strong>{reasons.has(s.id) ? <span className="pill late">Look closer</span> : <span />}
              <span className="muted small">{reasons.get(s.id)?.join('; ') ?? [all ? `Came to ${came} of ${all} classes` : 'No attendance yet', s.avgScore == null ? 'no marked tasks' : `tasks ${s.avgScore}%`].join(', ')}</span>
            </Link></li>
          );
        })}</ul>
      )}
      <p className="muted small">Based on what is recorded in Treoo. A prompt to check in, not a judgement.</p>
    </div>
  );
}
