import { sql } from 'drizzle-orm';
import type { Ctx } from '../auth/context.js';
import type { Db } from '../db/client.js';

/**
 * Keeps people out of what is sent to an outside AI. Names, emails, links and phone numbers become
 * marks such as Person_1 before a text leaves, and turn back into the original in the answer.
 */
export interface Hider {
  hide(text: string): string;
  /** Puts the originals back in every text inside a value. */
  show<T>(value: T): T;
}

function marks(tag: string): { mark: (original: string) => string; show: Hider['show'] } {
  const seen = new Map<string, string>();
  const originals = new Map<string, string>();
  const re = new RegExp(`${tag}_\\d+`, 'g');
  const show = <T>(v: T): T => {
    if (typeof v === 'string') return v.replace(re, (m) => originals.get(m) ?? m) as T;
    if (Array.isArray(v)) return v.map(show) as T;
    if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, show(x)])) as T;
    return v;
  };
  return {
    show,
    mark(original) {
      let m = seen.get(original);
      if (!m) { m = `${tag}_${seen.size + 1}`; seen.set(original, m); originals.set(m, original); }
      return m;
    },
  };
}

const CONTACT = /(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)+|https?:\/\/[^\s"'<>\\)]+|(?<![\w.])\+\d(?:[\s().-]?\d){7,14}(?!\w)|(?<![\w.,-])(?:\d{9,15}|\d{2,5}(?:[ .-]\d{3,4}){2,3}|\d{5} \d{6})(?![\w-])/g;

export function hideContacts(): Hider {
  const c = marks('Contact');
  return { hide: (t) => t.replace(CONTACT, (x) => c.mark(x)), show: c.show };
}

// Names that are also everyday words: only hidden when written with a capital letter.
const ALSO_WORDS = new Set(['will', 'mark', 'may', 'grace', 'hope', 'joy', 'rose', 'bill', 'art', 'sol', 'luz', 'paz', 'mar', 'cruz', 'leon', 'flores', 'june', 'april', 'faith', 'dawn', 'drew', 'pat', 'sue', 'guy', 'rich', 'young', 'long', 'king', 'brown', 'white', 'green', 'black']);
const PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'van', 'von', 'da', 'dos', 'the', 'and', 'y']);
const bare = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function hideNames(names: string[]): Hider {
  const p = marks('Person');
  const known = new Set(names.flatMap((n) => bare(n).split(/[^\p{L}'-]+/u)).filter((w) => w.length > 1 && !PARTICLES.has(w)));
  const isName = (w: string) => { const b = bare(w); return known.has(b) && (!ALSO_WORDS.has(b) || w[0] !== w[0]!.toLowerCase()); };
  return {
    show: p.show,
    // Neighbouring names ("Lucía Pérez") share one mark. A possessive 's stays outside it.
    hide: (t) => t.normalize('NFC').replace(/\p{L}[\p{L}'’-]*/gu, (w) => {
      const own = /^(.*?)(['’]s)$/u.exec(w);
      const core = own ? own[1]! : w;
      return isName(core) ? `\u0001${core}\u0002${own?.[2] ?? ''}` : w;
    }).replace(/\u0002(\s+)\u0001/g, '$1').replace(/\u0001([^\u0002]+)\u0002/g, (_m, n: string) => p.mark(n)),
  };
}

/** Everyone this person can be writing about: their own groups, or the whole academy for an admin. */
export async function hiderFor(db: Db, c: Ctx): Promise<Hider> {
  const mine = c.role === 'admin' ? sql`` : c.role === 'teacher'
    ? sql`and (u.id = ${c.userId} or exists (select 1 from treoo.enrollment e join treoo.student_group g on g.id = e.group_id where e.academy_id = ${c.academyId} and e.student_id = u.id and g.teacher_id = ${c.userId}))`
    : sql`and (u.id = ${c.userId} or exists (select 1 from treoo.enrollment me join treoo.student_group g on g.id = me.group_id where me.academy_id = ${c.academyId} and me.student_id = ${c.userId}
        and (g.teacher_id = u.id or exists (select 1 from treoo.enrollment o where o.group_id = g.id and o.student_id = u.id))))`;
  const r = await db.execute<{ name: string }>(sql`
    select distinct u.display_name as name from treoo.app_user u
    join (select user_id, academy_id from treoo.membership union select user_id, academy_id from treoo.former_member) m on m.user_id = u.id
    where m.academy_id = ${c.academyId} ${mine}`);
  return hideNames(r.rows.map((x) => x.name));
}
