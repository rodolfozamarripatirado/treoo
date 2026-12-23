import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, fmtDate, type Exercise, type Group, type Person } from '../api';
import { DialogForm, count } from '../components/admin';
import { Dialog, ErrorNote, Loading, useToast } from '../components/ui';
import { useLoad, useSession } from '../session';
import { showGaps } from '../components/Exercises';

interface GroupDetailData extends Omit<Group, 'teacherName' | 'studentCount'> { students: { id: string; displayName: string; email: string }[]; canManage: boolean }
interface AssignmentRow { id: string; prompt: string; type: Exercise['type']; topic: string | null; dueOn: string | null; submitted: number; pendingReview: number; points: number }
interface Attempts { exercise: Exercise; attempts: { id: string; studentName: string; answer: unknown; autoScore: number | null; teacherScore: number | null; feedback: string | null; createdAt: string }[] }
interface GroupProgress { students: { id: string; displayName: string; present: number; late: number; absent: number; excused: number; avgScore: number | null }[]; topics: { topic: string; classes: number; answers: number; avgScore: number | null; pendingReview: number }[] }

interface GroupForm { name: string; level: string; schedule: string; teacherId: string }
/** The level has to match the curriculum, so the ones that exist are offered. */
function GroupFields({ form, set, teachers }: { form: GroupForm; set: (f: GroupForm) => void; teachers: Person[] }) {
  const units = useLoad(() => api<{ level: string }[]>('/curriculum'), []);
  const levels = [...new Set([...(units.data ?? []).map((u) => u.level), ...(form.level ? [form.level] : [])])];
  return (
    <div className="grid-2">
      <label className="field">Name<input value={form.name} onChange={(e) => set({ ...form, name: e.target.value })} placeholder="e.g. B2 Evening" /></label>
      <label className="field">Level{levels.length ? <select value={form.level} onChange={(e) => set({ ...form, level: e.target.value })}><option value="">Choose a level</option>{levels.map((l) => <option key={l}>{l}</option>)}</select> : <input value={form.level} onChange={(e) => set({ ...form, level: e.target.value })} placeholder="e.g. B2" />}</label>
      <label className="field">Schedule<input value={form.schedule} onChange={(e) => set({ ...form, schedule: e.target.value })} placeholder="e.g. Tue/Thu 18:00–20:00" /></label>
      <label className="field">Teacher<select value={form.teacherId} onChange={(e) => set({ ...form, teacherId: e.target.value })}><option value="">Not assigned</option>{teachers.filter((p) => p.role !== 'student').map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>)}</select></label>
    </div>
  );
}

export function Groups() {
  const nav = useNavigate();
  const { me } = useSession();
  const isAdmin = me?.active?.role === 'admin';
  const groups = useLoad(() => api<Group[]>('/groups'), []);
  const teachers = useLoad(() => (isAdmin ? api<Person[]>('/people') : Promise.resolve([])), [isAdmin]);
  const [form, setForm] = useState({ name: '', level: '', schedule: '', teacherId: '' });
  const [err, setErr] = useState<string | null>(null);
  const create = async () => {
    setErr(null);
    try { nav(`/groups/${(await api<{ id: string }>('/groups', { body: { ...form, teacherId: form.teacherId || null } })).id}`); }
    catch (e) { setErr((e as Error).message); }
  };
  const visible = (groups.data ?? []).filter((g) => isAdmin || g.teacherId === me?.user.id);
  return (
    <>
      <div className="page-head"><div><h1>Groups</h1><p className="muted">{isAdmin ? 'Open a group to change its teacher or its students.' : 'The groups you teach.'}</p></div></div>
      {isAdmin && (
        <details className="sheet" style={{ marginBottom: 20 }} open={groups.data?.length === 0}>
          <summary className="summary-head">New group</summary>
          <div className="stack">
            <ErrorNote msg={err} />
            <GroupFields form={form} set={setForm} teachers={teachers.data ?? []} />
            <button className="btn primary" style={{ justifySelf: 'start' }} disabled={!form.name.trim()} onClick={create}>Create group</button>
          </div>
        </details>
      )}
      {!groups.data ? <Loading /> : visible.length === 0 ? <div className="empty"><p>{isAdmin ? 'No groups yet. Create the first one above.' : 'You are not assigned to any group yet.'}</p></div> : (
        <ul className="list">
          {visible.map((g) => (
            <li key={g.id}><Link className="list-link" to={`/groups/${g.id}`}>
              <strong>{g.name}</strong><span className="pill">{g.level ?? 'No level'}</span>
              <span className="muted small">{[g.schedule, g.teacherName ?? 'No teacher'].filter(Boolean).join(', ')}</span>
              <span className="muted small">{count(g.studentCount, 'student')}</span>
            </Link></li>
          ))}
        </ul>
      )}
    </>
  );
}

export function GroupDetail() {
  const { id } = useParams();
  const { me } = useSession();
  const isAdmin = me?.active?.role === 'admin';
  const { toast, node } = useToast();
  const g = useLoad(() => api<GroupDetailData>(`/groups/${id}`), [id]);
  const students = useLoad(() => (isAdmin ? api<Person[]>('/people?role=student') : Promise.resolve([])), [isAdmin]);
  const canManage = g.data?.canManage;
  const assigns = useLoad(() => (canManage ? api<AssignmentRow[]>(`/assignments?groupId=${id}`) : Promise.resolve([])), [id, canManage]);
  const progress = useLoad(() => (canManage ? api<GroupProgress>(`/progress/group?groupId=${id}`) : Promise.resolve(null)), [id, canManage]);
  const coverage = useLoad(() => (canManage ? api<{ level: string | null; plan: { version: number } | null; taught: number; total: number; units: { id: string; title: string; topics: { id: string; title: string; objective: string | null; taught: { lastTaught: string; classes: number } | null }[] }[] }>(`/curriculum/coverage?groupId=${id}`) : Promise.resolve(null)), [id, canManage]);
  const sites = useLoad(() => (isAdmin ? api<{ id: string; name: string }[]>('/academy/sites') : Promise.resolve([])), [isAdmin]);
  const plans = useLoad(() => (isAdmin ? api<{ id: string; level: string; version: number }[]>('/curriculum/plans') : Promise.resolve([])), [isAdmin]);
  const teachers = useLoad(() => (isAdmin ? api<Person[]>('/people') : Promise.resolve([])), [isAdmin]);
  const [edit, setEdit] = useState<GroupForm | null>(null);
  const [add, setAdd] = useState('');
  const [sp] = useSearchParams();
  const [open, setOpen] = useState<string | null>(sp.get('open'));
  const [err, setErr] = useState<string | null>(null);

  if (g.error) return <ErrorNote msg={g.error} />;
  if (!g.data) return <Loading />;
  const enrolled = new Set(g.data.students.map((s) => s.id));
  const act = async (fn: () => Promise<unknown>, done: string) => { setErr(null); try { await fn(); toast(done); g.reload(); progress.reload(); } catch (e) { setErr((e as Error).message); } };

  return (
    <>
      <Link className="back" to="/groups">Back to groups</Link>
      <div className="page-head"><div><h1>{g.data.name}</h1><p className="muted">{[g.data.level, g.data.schedule, isAdmin && (teachers.data?.find((t) => t.id === g.data!.teacherId)?.displayName ?? 'No teacher yet')].filter(Boolean).join(', ')}</p></div>
        {isAdmin && <div className="row" style={{ alignItems: 'end' }}>
        <button className="btn primary" onClick={() => setEdit({ name: g.data!.name, level: g.data!.level ?? '', schedule: g.data!.schedule ?? '', teacherId: g.data!.teacherId ?? '' })}>Change teacher or details</button>
        {(plans.data ?? []).length > 0 && <label className="field" style={{ width: 220 }}>Curriculum version<select value={(g.data as { planId?: string | null }).planId ?? ''} onChange={(e) => act(async () => { await api(`/academy/groups/${id}/plan`, { method: 'PUT', body: { planId: e.target.value || null } }); coverage.reload(); }, 'Curriculum version updated')}><option value="">Always the latest</option>{plans.data!.filter((p) => !g.data!.level || p.level === g.data!.level).map((p) => <option key={p.id} value={p.id}>{p.level}, version {p.version}</option>)}</select></label>}
        {(sites.data ?? []).length > 0 && <label className="field" style={{ width: 220 }}>Place<select value={(g.data as { siteId?: string | null }).siteId ?? ''} onChange={(e) => act(() => api(`/academy/groups/${id}/site`, { method: 'PUT', body: { siteId: e.target.value || null } }), 'Place updated')}><option value="">No place</option>{sites.data!.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
        </div>}
      </div>
      <ErrorNote msg={err} />
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <section className="sheet stack">
          <h2 style={{ margin: 0 }}>Students</h2>
          {g.data.students.length === 0 && <p className="muted">{g.data.canManage ? 'No students enrolled yet.' : 'Only the teacher of this group sees its students.'}</p>}
          {g.data.students.map((s) => (
            <div key={s.id} className="row" style={{ justifyContent: 'space-between' }}>
              <span><Link to={`/students/${s.id}`}>{s.displayName}</Link>{isAdmin && <span className="muted small"> {s.email}</span>}</span>
              {isAdmin && <button className="btn quiet" onClick={() => act(() => api(`/groups/${id}/students/${s.id}`, { method: 'DELETE' }), 'Student removed')}>Remove</button>}
            </div>
          ))}
          {isAdmin && (
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <select aria-label="Student to enrol" value={add} onChange={(e) => setAdd(e.target.value)}><option value="">Choose a student</option>{(students.data ?? []).filter((s) => !enrolled.has(s.id)).map((s) => <option key={s.id} value={s.id}>{s.displayName}</option>)}</select>
              <button className="btn" disabled={!add} onClick={() => act(async () => { await api(`/groups/${id}/students`, { body: { studentId: add } }); setAdd(''); }, 'Student enrolled')}>Enrol</button>
            </div>
          )}
        </section>

        {progress.data && (
          <section className="sheet stack">
            <h2 style={{ margin: 0 }}>Progress by topic</h2>
            {progress.data.topics.length === 0 ? <p className="muted">No tasks assigned yet.</p> : (
              <div className="table-wrap"><table className="data"><thead><tr><th>Topic</th><th>Classes</th><th>Average</th><th>To mark</th></tr></thead><tbody>
                {progress.data.topics.map((t) => <tr key={t.topic}><td>{t.topic}</td><td>{t.classes}</td><td>{t.avgScore == null ? '—' : `${t.avgScore}%`}</td><td>{t.pendingReview}</td></tr>)}
              </tbody></table></div>
            )}
            <p className="muted small">Averages use each student’s latest answer. They show evidence collected in Treoo, not official grades.</p>
          </section>
        )}
      </div>

      {coverage.data && coverage.data.total > 0 && (
        <section className="sheet stack" style={{ marginTop: 20 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Course topics{isAdmin && `, ${coverage.data.level}${coverage.data.plan ? `, version ${coverage.data.plan.version}` : ''}`}</h2><span className="pill ready">{coverage.data.taught} of {coverage.data.total} topics taught</span></div>
          <div className="meter"><span style={{ width: `${(100 * coverage.data.taught) / coverage.data.total}%` }} /></div>
          {coverage.data.units.map((u) => (
            <div key={u.id}><h3 style={{ margin: '10px 0 4px' }}>{u.title}</h3>
              {u.topics.map((t) => <div key={t.id} className={`coverage-topic ${t.taught ? 'done' : ''}`}><span><strong>{t.title}</strong>{t.objective && <span className="muted small"> {t.objective}</span>}</span><span className="muted small">{t.taught ? `last taught ${fmtDate(t.taught.lastTaught)}` : 'not yet'}</span></div>)}
            </div>
          ))}
          <p className="muted small" style={{ margin: 0 }}>A topic counts as taught once you close a class that used it.</p>
        </section>
      )}

      {progress.data && progress.data.students.length > 0 && (
        <section style={{ marginTop: 20 }}>
          <h2>Attendance and results</h2>
          <div className="table-wrap"><table className="data table-stack"><thead><tr><th>Student</th><th>Present</th><th>Late</th><th>Absent</th><th>Excused</th><th>Average</th></tr></thead><tbody>
            {progress.data.students.map((s) => <tr key={s.id}><td><Link to={`/students/${s.id}`}>{s.displayName}</Link></td><td data-label="Present">{s.present}</td><td data-label="Late">{s.late}</td><td data-label="Absent">{s.absent}</td><td data-label="Excused">{s.excused}</td><td data-label="Average">{s.avgScore == null ? '—' : `${s.avgScore}%`}</td></tr>)}
          </tbody></table></div>
        </section>
      )}

      {canManage && (
        <section style={{ marginTop: 20 }}>
          <h2>Tasks and answers</h2>
          {(assigns.data ?? []).length === 0 ? <p className="muted">Assign exercises from a class to collect answers here.</p> : (
            <ul className="list">
              {assigns.data!.map((a) => (
                <li key={a.id} style={{ padding: '12px 18px' }}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <div><strong>{showGaps(a.prompt)}</strong><div className="muted small">{[a.topic, a.dueOn ? `due ${fmtDate(a.dueOn)}` : null, `${a.submitted} answered`].filter(Boolean).join(', ')}</div></div>
                    <span className="row">{a.pendingReview > 0 && <span className="pill draft">{a.pendingReview} to mark</span>}<button className="btn quiet" aria-expanded={open === a.id} onClick={() => setOpen(open === a.id ? null : a.id)}>{open === a.id ? 'Hide answers' : 'See answers'}</button></span>
                  </div>
                  {open === a.id && <AttemptReview assignmentId={a.id} onChange={() => { assigns.reload(); progress.reload(); }} />}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <Dialog open={!!edit} onClose={() => setEdit(null)} label="Change group">{edit && (
        <DialogForm title={`Change ${g.data.name}`} action="Save group" onClose={() => setEdit(null)} disabled={!edit.name.trim()}
          onSubmit={async () => { await api(`/groups/${id}`, { method: 'PUT', body: { ...edit, teacherId: edit.teacherId || null } }); setEdit(null); g.reload(); coverage.reload(); toast('Group saved'); }}>
          <GroupFields form={edit} set={setEdit} teachers={teachers.data ?? []} />
          {edit.teacherId !== (g.data.teacherId ?? '') && edit.teacherId && <p className="muted">Classes from today that are not taught yet also move to the new teacher. Past classes and their pay stay as they are.</p>}
        </DialogForm>
      )}</Dialog>
      {node}
    </>
  );
}

function AttemptReview({ assignmentId, onChange }: { assignmentId: string; onChange: () => void }) {
  const d = useLoad(() => api<Attempts>(`/assignments/${assignmentId}/attempts`), [assignmentId]);
  const [edit, setEdit] = useState<Record<string, { score: string; feedback: string }>>({});
  const [err, setErr] = useState<string | null>(null);
  if (!d.data) return <Loading />;
  const ex = d.data.exercise;
  const show = (a: unknown) => ex.type === 'single_choice' ? ex.options?.[a as number] ?? String(a) : ex.type === 'true_false' ? (a ? 'True' : 'False') : String(a);
  if (d.data.attempts.length === 0) return <p className="muted" style={{ marginTop: 10 }}>No answers yet.</p>;
  return (
    <div className="stack" style={{ marginTop: 12 }}>
      <ErrorNote msg={err} />
      {d.data.attempts.map((t) => {
        const e = edit[t.id] ?? { score: t.teacherScore?.toString() ?? t.autoScore?.toString() ?? '', feedback: t.feedback ?? '' };
        return (
          <div key={t.id} className="sheet stack" style={{ padding: 14 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}><strong>{t.studentName}</strong><span className="muted small">{fmtDate(t.createdAt, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{t.autoScore != null ? `, auto-marked ${t.autoScore}/${ex.points}` : ''}</span></div>
            <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{show(t.answer)}</p>
            <div className="row" style={{ alignItems: 'end' }}>
              <label className="field" style={{ width: 120 }}>Score / {ex.points}<input inputMode="decimal" value={e.score} onChange={(x) => setEdit({ ...edit, [t.id]: { ...e, score: x.target.value } })} /></label>
              <label className="field" style={{ flex: 1, minWidth: 200 }}>Feedback<input value={e.feedback} onChange={(x) => setEdit({ ...edit, [t.id]: { ...e, feedback: x.target.value } })} /></label>
              <button className="btn" onClick={async () => {
                setErr(null);
                try { await api(`/attempts/${t.id}/review`, { method: 'PUT', body: { teacherScore: e.score.trim() === '' ? null : Number(e.score.replace(',', '.')), feedback: e.feedback } }); d.reload(); onChange(); }
                catch (x) { setErr((x as Error).message); }
              }}>Save mark</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
