import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtDate } from '../api';
import { useLoad } from '../session';
import { Treo } from './Treo';

export interface Rhythm { streak: number; week: { date: string; done: boolean }[]; weekDays: number; weekGoal: number }
interface Achievement { id: 'first' | 'row' | 'week' | 'fixed' | 'goal' | 'goals'; title: string; have: number; need: number; earnedOn: string | null }
interface Mine { today: string; rhythm: Rhythm; achievements: Achievement[] }

/** Only good news: a streak that ended is not mentioned, and the week always starts again. */
const weekText = (r: Rhythm) => r.weekDays >= r.weekGoal ? 'Weekly goal reached!' : r.weekDays ? `${r.weekDays} of ${r.weekGoal} days this week` : `Goal: ${r.weekGoal} days this week`;

/** One quiet line under the main button of the start page. */
export function WeekLine({ r }: { r: Rhythm }) {
  return (
    <Link className="week-line" to="/me/progress">
      <span className="week-steps" aria-hidden="true">{Array.from({ length: r.weekGoal }, (_, i) => <i key={i} className={i < r.weekDays ? 'on' : ''} />)}</span>
      <span>{weekText(r)}{r.streak > 1 ? ` ${r.weekDays >= r.weekGoal ? '' : '· '}${r.streak} in a row` : ''}</span>
    </Link>
  );
}

const ICON: Record<Achievement['id'], ReactNode> = {
  first: <path d="M16 5l3.4 7 7.6 1-5.6 5.3 1.4 7.7L16 22.3 9.2 26l1.4-7.7L5 13l7.6-1z" />,
  row: <path d="M4 26h8v-7h8v-7h8V5" />,
  week: <><rect x="5" y="7" width="22" height="20" rx="4" /><path d="M11 4v6M21 4v6M11 18l4 4 7-7" /></>,
  fixed: <path d="M5 17l7 7L27 8" />,
  goal: <path d="M8 28V5h16l-5 6 5 6H8" />,
  goals: <path d="M3 27l9-14 5 7 4-5 8 12zM12 13V4h8l-3 3 3 3h-8" />,
};
const Badge = ({ id }: { id: Achievement['id'] }) => <svg viewBox="0 0 32 32" aria-hidden="true">{ICON[id]}</svg>;

/** After the daily practice: what was achieved today, if anything. It never holds up the result. */
export function NewAchievement() {
  const { data } = useLoad(() => api<Mine>('/portal/achievements'), []);
  const won = data?.achievements.filter((a) => a.earnedOn === data.today) ?? [];
  if (!won.length) return null;
  return (
    <section className="won" role="status">
      {won.length === 1 && <Badge id={won[0]!.id} />}
      <span>{won.length === 1 ? 'New achievement' : `${won.length} new achievements`}<b>{won.map((a) => a.title).join(', ')}</b></span>
    </section>
  );
}

const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export function MyAchievements() {
  const { data } = useLoad(() => api<Mine>('/portal/achievements'), []);
  if (!data) return null;
  const { rhythm: r, achievements, today } = data;
  const recent = new Date(`${today}T12:00:00Z`); recent.setUTCDate(recent.getUTCDate() - 7);
  const since = recent.toISOString().slice(0, 10);
  const isNew = (a: Achievement) => !!a.earnedOn && a.earnedOn > since;
  return (
    <section className="habit">
      <div className="habit-head">
        <div><h2>{weekText(r)}</h2>{r.streak > 1 && <p>{r.streak} days in a row</p>}</div>
        <Treo mood={achievements.some(isNew) || r.weekDays >= r.weekGoal ? 'cheer' : 'rest'} />
      </div>
      <ol className="week-days">{r.week.map((d, i) => (
        <li key={d.date} className={`${d.done ? 'on' : ''} ${d.date === today ? 'now' : ''}`}><span aria-hidden="true">{DAYS[i]}</span><span className="sr-only">{fmtDate(d.date, { weekday: 'long' })}{d.done ? ', practised' : ''}</span></li>
      ))}</ol>
      <h3>Achievements</h3>
      <ul className="badges">{achievements.map((a) => (
        <li key={a.id} className={a.earnedOn ? 'on' : ''}>
          <Badge id={a.id} /><b>{a.title}</b>
          <span>{a.earnedOn ? (isNew(a) ? 'New!' : fmtDate(a.earnedOn)) : a.need > 1 ? `${a.have} of ${a.need}` : 'Not yet'}</span>
        </li>
      ))}</ul>
    </section>
  );
}
