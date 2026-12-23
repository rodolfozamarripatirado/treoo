import { Link } from 'react-router-dom';
import { api } from '../../api';
import { Treo } from '../../components/Treo';
import { Bar, ChangeList, Columns, Face, Stat, Stepper, count, hours, levelOf, money, monthName, points, shiftMonth, useMonth, type TeacherStats } from '../../components/admin';
import { ErrorNote, Loading } from '../../components/ui';
import { useLoad, useSession } from '../../session';
import { greet } from '../Today';

interface Overview {
  today: string; month: string; currency: string;
  totals: { students: number; teachers: number; groups: number; classesTaught: number; classesPlanned: number; minutes: number; attendanceRate: number | null; growth: number | null; growthStudents: number; payrollCents: number };
  todo: { toConfirm: number; candidates: number; payroll: { month: string; step: 'approve' | 'pay' } | null; toObserve: { id: string; displayName: string }[] };
  activeByMonth: { month: string; students: number }[];
  skills: { skill: string; first: number; last: number; students: number }[];
  groups: { id: string; name: string; teacherName: string | null; students: number; attendanceRate: number | null; topicsTaught: number; topicsTotal: number }[];
  teachers: TeacherStats[];
}

/** The administrator's start page: what is waiting for them, then the state of the school. */
export function AdminHome() {
  const { me } = useSession();
  const [month, setMonth] = useMonth('');
  const { data, error } = useLoad(() => api<Overview>(`/staff/overview${month ? `?month=${month}` : ''}`), [month]);
  if (error) return <ErrorNote msg={error} />;
  if (!data) return <Loading />;
  const { totals: t, todo } = data;
  const thisMonth = data.today.slice(0, 7);
  const inMonth = data.month === thisMonth ? 'this month' : `in ${monthName(data.month, false)}`;
  const first = me?.user.displayName.split(' ')[0];
  const tasks = [
    todo.toConfirm > 0 && { to: '/attendance', title: `Confirm ${count(todo.toConfirm, 'class', 'classes')}`, why: 'Nobody marked them as taught', go: 'Confirm' },
    todo.payroll && { to: `/payroll?month=${todo.payroll.month}`, title: `${todo.payroll.step === 'pay' ? 'Pay' : 'Approve'} ${monthName(todo.payroll.month, false)} payroll`, why: todo.payroll.step === 'pay' ? 'Approved, not paid yet' : 'Hours are ready to check', go: 'Review' },
    todo.candidates > 0 && { to: '/hiring', title: count(todo.candidates, 'candidate'), why: 'Waiting for a next step', go: 'See' },
    todo.toObserve.length > 0 && { to: todo.toObserve.length === 1 ? `/teachers/${todo.toObserve[0]!.id}` : '/teachers', title: todo.toObserve.length === 1 ? `Evaluate ${todo.toObserve[0]!.displayName.split(' ')[0]}` : `Evaluate ${todo.toObserve.length} teachers`, why: 'No class evaluated in 6 months', go: 'Open' },
  ].filter((x) => !!x);

  return (
    <div className="adm">
      <section className="adm-hello">
        <div className="adm-hello-top"><Treo mood="hello" /><div><h1>{greet()}, {first}</h1><p>{tasks.length ? `${count(tasks.length, 'thing needs', 'things need')} you.` : 'Nothing is waiting for you.'}</p></div></div>
        {tasks.length > 0 && <div className="tasks">{tasks.map((x) => <Link key={x.to} to={x.to}><span><b>{x.title}</b><span>{x.why}</span></span><i>{x.go}</i></Link>)}</div>}
      </section>

      <div className="adm-head"><h2>Your school</h2><Stepper unit="month" label={monthName(data.month)} onPrev={() => setMonth(shiftMonth(data.month, -1))} onNext={() => setMonth(shiftMonth(data.month, 1))} nextDisabled={data.month >= thisMonth} /></div>
      <div className="stats">
        <Stat label="Students" value={t.students} note={`Enrolled today, in ${count(t.groups, 'group')}`} to="/groups" />
        <Stat label="Classes taught" value={t.classesTaught} note={`Of ${t.classesPlanned} planned ${inMonth}`} to="/attendance" />
        <Stat label="Hours worked" value={hours(t.minutes)} note={`In class, by ${count(data.teachers.filter((x) => x.minutes).length, 'teacher')}`} to={`/payroll?month=${data.month}`} />
        <Stat label="Student attendance" value={t.attendanceRate === null ? '—' : `${t.attendanceRate}%`} note={`Present or late, ${inMonth}`} to="/progress" />
        <Stat label={data.month === thisMonth ? 'Pay so far' : 'Pay'} value={money(t.payrollCents, data.currency)} note={`${inMonth[0]!.toUpperCase()}${inMonth.slice(1)}, before tax`} to={`/payroll?month=${data.month}`} />
      </div>

      <div className="two-up">
        <section className="card">
          <h2>Are students improving?</h2>
          {data.skills.length === 0 ? <p className="muted">This appears when students have two tests to compare.</p> : <>
            <p className="big-line"><strong>{points(t.growth)}</strong> points on average, {count(t.growthStudents, 'student')} with two tests or more</p>
            <ChangeList rows={data.skills.map((s) => ({ key: s.skill, text: s.skill, name: s.skill[0]!.toUpperCase() + s.skill.slice(1), first: s.first, last: s.last }))} />
          </>}
        </section>
        <section className="card">
          <h2>Students in class</h2>
          <p className="muted">Students who came at least once each month</p>
          <Columns what="Students in class each month" data={data.activeByMonth.map((m) => ({ month: m.month, value: m.students, label: String(m.students) }))} />
        </section>
      </div>

      <section className="card">
        <div className="card-head"><h2>Teachers</h2><Link className="btn" to="/teachers">See all cards</Link></div>
        <TeacherTable teachers={data.teachers} />
        <p className="muted small foot">Hours are for {monthName(data.month)}. Progress compares each student’s first and latest test; it also depends on the student and the group.</p>
      </section>

      <section className="card">
        <div className="card-head"><h2>Curriculum by group</h2><Link className="btn" to="/curriculum">Open curriculum</Link></div>
        <div className="table-wrap"><table className="data soft"><thead><tr><th>Group</th><th>Teacher</th><th className="num">Students</th><th>Topics taught</th><th className="num">Attendance</th></tr></thead><tbody>
          {data.groups.map((g) => (
            <tr key={g.id}><td><Link to={`/groups/${g.id}`}>{g.name}</Link></td><td>{g.teacherName ?? 'No teacher'}</td><td className="num">{g.students}</td>
              <td>{g.topicsTotal ? <span className="bar-row"><Bar value={g.topicsTaught} max={g.topicsTotal} label={`${g.topicsTaught} of ${g.topicsTotal} topics taught`} />{g.topicsTaught} of {g.topicsTotal}</span> : <span className="muted">No curriculum for this level</span>}</td>
              <td className="num">{g.attendanceRate === null ? '—' : `${g.attendanceRate}%`}</td></tr>
          ))}
        </tbody></table></div>
      </section>
    </div>
  );
}

function TeacherTable({ teachers }: { teachers: TeacherStats[] }) {
  if (!teachers.length) return <p className="muted">No teachers yet. <Link to="/hiring">Add the first one</Link></p>;
  return (
    <div className="table-wrap"><table className="data soft">
      <thead><tr><th>Teacher</th><th className="num">Groups</th><th className="num">Students</th><th className="num">Hours</th><th className="num">Student progress</th><th>Class evaluations</th><th className="num">Student opinion</th></tr></thead>
      <tbody>{teachers.map((x) => (
        <tr key={x.id}>
          <td><Link className="who" to={`/teachers/${x.id}`}><Face id={x.id} name={x.displayName} />{x.displayName}</Link></td>
          <td className="num">{x.groups}</td><td className="num">{x.students}</td><td className="num">{hours(x.minutes)}</td>
          <td className="num">{x.growth === null ? '—' : `${points(x.growth)} points`}</td>
          <td>{levelOf(x.observation)}{x.observation !== null && <span className="muted"> {x.observation} of 5</span>}</td>
          <td className="num">{x.feedback === null ? <span className="muted" title="Shown from 3 students, to protect who answered">Needs 3 answers</span> : `${x.feedback} of 5`}</td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}
