import { localToday } from './schedule.js';

/** Students can check in from this many minutes before the class starts until it ends. */
export const OPENS_BEFORE_MIN = 15;
/** Arriving later than this suggests "late". The teacher decides. */
export const LATE_AFTER_MIN = 10;
/** Above this error margin a phone's position says too little to decide anything. */
const MAX_ACCURACY_M = 200;

export interface Position { latitude: number; longitude: number; accuracyM: number }
export interface Place { latitude: number; longitude: number; radiusM: number }

export function distanceM(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.latitude - a.latitude) / 2) ** 2
    + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** GPS drifts indoors, so a position is "away" only when even its error margin cannot reach the school. */
export function locate(p: Position, place: Place): 'at_school' | 'away' | 'unsure' {
  const d = distanceM(p, place);
  if (p.accuracyM <= MAX_ACCURACY_M && d <= place.radiusM) return 'at_school';
  return d - p.accuracyM > place.radiusM ? 'away' : 'unsure';
}

const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const localMinutes = (timeZone: string, now: Date) =>
  mins(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now));

export type Moment = 'later' | 'open' | 'over';

/** Where a class stands for a student right now, in the academy's time zone. A class without times is open all day. */
export function classMoment(s: { scheduledOn: string; startTime: string | null; endTime: string | null }, timeZone: string, now = new Date()): Moment {
  const today = localToday(timeZone, now);
  if (s.scheduledOn !== today) return s.scheduledOn > today ? 'later' : 'over';
  if (!s.startTime || !s.endTime) return 'open';
  const at = localMinutes(timeZone, now);
  return at < mins(s.startTime) - OPENS_BEFORE_MIN ? 'later' : at < mins(s.endTime) ? 'open' : 'over';
}

export const suggestedStatus = (s: { startTime: string | null }, timeZone: string, now = new Date()): 'present' | 'late' =>
  s.startTime && localMinutes(timeZone, now) > mins(s.startTime) + LATE_AFTER_MIN ? 'late' : 'present';
