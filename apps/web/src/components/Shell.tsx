import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigationType } from 'react-router-dom';
import { QuizCall } from '../pages/StudentQuiz';
import { useMobile, useSession } from '../session';
import { Dialog, Logo } from './ui';
import { TrialBox } from './TrialBox';

const NAV = {
  teacher: [['/today', 'Today'], ['/prepare', 'Prepare'], ['/library', 'My sheets'], ['/report', 'School report'], ['/classes', 'Classes'], ['/groups', 'Groups'], ['/calendar', 'Calendar'], ['/curriculum', 'Curriculum'], ['/progress', 'Progress'], ['/feedback', 'My feedback']],
  admin: [['/admin', 'Home'], ['/teachers', 'Teachers'], ['/attendance', 'Attendance'], ['/payroll', 'Payroll'], ['/hiring', 'Hiring'],
    ['', 'School'], ['/groups', 'Groups'], ['/curriculum', 'Curriculum'], ['/classes', 'Classes'], ['/calendar', 'Calendar'], ['/progress', 'Results'], ['/prepare', 'Lessons'], ['/people', 'People'], ['/academy', 'Settings']],
  student: [['/me', 'Home'], ['/me/practice', 'Practise'], ['/me/tasks', 'Tasks'], ['/me/classes', 'Classes'], ['/me/progress', 'Progress'], ['/me/vocab', 'Vocabulary'], ['/me/calendar', 'Calendar']],
} as const;

/** On a phone the teacher works from the start page, so there is no bar; everything else is in the menu. */
const PHONE_NAV: Record<keyof typeof NAV, readonly (readonly [string, string])[]> = {
  teacher: [],
  admin: NAV.admin.slice(0, 4),
  // The student's home already shows the four parts of the app, so there is no second menu below.
  student: [],
};
const MENU: Record<keyof typeof NAV, readonly (readonly [string, string])[]> = {
  teacher: [['/library', 'My sheets'], ['/report', 'School report'], ['/classes', 'Classes'], ['/prepare', 'Lessons'], ['/groups', 'Groups'], ['/calendar', 'Calendar'], ['/curriculum', 'Curriculum'], ['/progress', 'Progress'], ['/feedback', 'My feedback']],
  admin: NAV.admin.slice(4).filter(([to]) => to),
  student: NAV.student,
};

function AcademySwitch({ className }: { className?: string }) {
  const { me, switchAcademy } = useSession();
  if (!me || me.memberships.length < 2) return <span className={`${className ?? ''} academy-name small`}>{me?.memberships[0]?.academyName}</span>;
  return (
    <select className={className} aria-label="Academy" value={me.active?.academyId ?? ''} onChange={async (e) => { await switchAcademy(e.target.value); window.location.assign('/'); }}>
      {me.memberships.map((m) => <option key={m.academyId} value={m.academyId}>{m.academyName} — {m.role}</option>)}
    </select>
  );
}

export function Shell() {
  const { me, logout } = useSession();
  const role = me?.active?.role ?? 'student';
  const { pathname } = useLocation();
  const home = { teacher: '/today', student: '/me', admin: null }[role];
  const navType = useNavigationType();
  const mobile = useMobile();
  const [menu, setMenu] = useState(false);
  const signOut = async () => { await logout(); window.location.assign('/login'); };
  useEffect(() => setMenu(false), [pathname]);
  // A newly opened page starts at the top; Back and saves (replace) keep the scroll position.
  useEffect(() => { if (navType === 'PUSH') window.scrollTo(0, 0); }, [pathname, navType]);
  return (
    <div className={`shell shell-${role}`}>
      <header className="topbar-mobile">{home && pathname !== home ? <Link className="home-link" to={home}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>Home</Link> : <span className="row"><Logo size={24} /><strong>Treoo</strong></span>}<button className="menu-btn" onClick={() => setMenu(true)}>Menu</button></header>
      <Dialog open={menu} onClose={() => setMenu(false)} label="Menu">
        <div className="menu">
          <div className="row" style={{ justifyContent: 'space-between' }}><strong>{me?.user.displayName}</strong><button className="btn quiet" onClick={() => setMenu(false)}>Close</button></div>
          <AcademySwitch />
          <TrialBox role={role} />
          {MENU[role].length > 0 && <nav aria-label="More pages">{MENU[role].map(([to, label]) => <NavLink key={to} to={to} onClick={() => setMenu(false)}>{label}</NavLink>)}</nav>}
          <Link className="btn quiet" to="/documents" onClick={() => setMenu(false)}>Privacy and documents</Link>
          {me?.user.canChangePassword && <Link className="btn quiet" to="/password" onClick={() => setMenu(false)}>Change password</Link>}
          <button className="btn" onClick={signOut}>Sign out</button>
        </div>
      </Dialog>
      <nav className="rail" aria-label="Main">
        <a className="brand" href="/"><Logo />Treoo</a>
        <AcademySwitch className="academy-switch" />
        <div className="nav">
          {(mobile ? PHONE_NAV : NAV)[role].map(([to, label]) => to ? <NavLink key={to} to={to} end={to === '/me'}>{label}</NavLink> : <span key={label} className="nav-head">{label}</span>)}
        </div>
        <div className="rail-foot">
          {!mobile && <TrialBox role={role} folded />}
          <div>{me?.user.displayName}</div>
          <Link to="/documents">Privacy and documents</Link>
          {me?.user.canChangePassword && <Link to="/password">Change password</Link>}
          <button onClick={signOut}>Sign out</button>
        </div>
      </nav>
      <main className="page" id="main"><Outlet /></main>
      {role === 'student' && <QuizCall />}
    </div>
  );
}
