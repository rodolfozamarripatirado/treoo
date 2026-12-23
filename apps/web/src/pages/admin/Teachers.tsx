import { Link } from 'react-router-dom';
import { api } from '../../api';
import { Face, STATUS, hours, levelOf, points, type TeacherStats } from '../../components/admin';
import { ErrorNote, Loading } from '../../components/ui';
import { useLoad } from '../../session';

export function Teachers() {
  const { data, error } = useLoad(() => api<TeacherStats[]>('/staff/teachers'), []);
  return (
    <div className="adm">
      <div className="adm-head"><h1>Teachers</h1><Link className="btn primary" to="/hiring">Hire a teacher</Link></div>
      <ErrorNote msg={error} />
      {!data ? !error && <Loading /> : data.length === 0 ? <div className="empty"><p>No teachers yet.</p><Link className="btn primary" to="/hiring">Add a candidate</Link></div> : (
        <div className="cards">{data.map((t) => (
          <Link key={t.id} className="tcard" to={`/teachers/${t.id}`}>
            <span className="tcard-top"><Face id={t.id} name={t.displayName} big /><span><b>{t.displayName}</b><span className="muted">{levelOf(t.observation)}{t.status !== 'active' && `, ${STATUS[t.status]!.toLowerCase()}`}</span></span></span>
            <span className="trio">
              <span><b>{t.groups}</b>{t.groups === 1 ? 'group' : 'groups'}</span>
              <span><b>{t.students}</b>{t.students === 1 ? 'student' : 'students'}</span>
              <span><b>{hours(t.minutes)}</b>this month</span>
              <span><b>{points(t.growth)}</b>points of progress</span>
            </span>
          </Link>
        ))}</div>
      )}
    </div>
  );
}
