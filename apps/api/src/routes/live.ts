import { and, asc, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ctx } from '../auth/context.js';
import { appUser, attendance, classLive, classSession, enrollment, studentGroup, type BoardItem } from '../db/schema.js';
import { getManagedGroup } from '../lib/access.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { parse, uuidParam } from '../lib/validate.js';

type Live = typeof classLive.$inferSelect;
const MAX_ITEMS = 800;
/** Every phone in the class downloads the board, so it stays small. */
const MAX_BOARD_CHARS = 600_000;
const MAX_TIMER_MS = 3 * 3600_000;
/** A finished countdown stays on the phones this long. */
const TIME_UP_MS = 60_000;
/** Tools left on in a class nobody closed stop showing after this. */
const LIVE_HOURS = 3;

const unit = z.number().int().min(0).max(1000);
const colour = z.number().int().min(0).max(2);
const item = z.union([
  z.strictObject({ id: z.string().uuid(), c: colour, p: z.array(unit).min(2).max(4000).refine((p) => p.length % 2 === 0) }),
  z.strictObject({ id: z.string().uuid(), c: colour, t: z.string().trim().min(1).max(120), y: unit }),
]);

/** Phones have different clocks, so they get the time left and never the time it ends. */
const timerView = (l: Live | undefined, now = Date.now()) => {
  if (l?.timerLeftMs != null) return { leftMs: l.timerLeftMs, running: false };
  const left = l?.timerEndsAt ? l.timerEndsAt.getTime() - now : null;
  return left === null || left < -TIME_UP_MS ? null : { leftMs: Math.max(0, left), running: true };
};
const versionQuery = z.object({ v: z.coerce.number().int().optional() });
/** `items` is left out when the phone already has this version. */
const boardView = (l: Live | undefined, v?: number) => ({ v: l?.boardVersion ?? 0, ...(l && v === l.boardVersion ? {} : { items: l?.board ?? [] }) });

const shuffle = <T>(list: T[]) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
};
/** Nobody works alone: whoever is left over joins another pair or group. */
export const makeTeams = (ids: string[], size: number) => {
  const n = Math.max(1, Math.floor(ids.length / size));
  const teams: string[][] = Array.from({ length: n }, () => []);
  shuffle(ids).forEach((id, i) => teams[i % n]!.push(id));
  return teams;
};

/** Teacher: the board, the timer and pairs. */
export const liveRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.svc;

  const managed = async (req: FastifyRequest) => {
    const c = ctx(req, 'teacher', 'admin');
    const { id } = parse(uuidParam, req.params);
    const [s] = await db.select().from(classSession).where(and(eq(classSession.id, id), eq(classSession.academyId, c.academyId)));
    if (!s) throw notFound('Class');
    await getManagedGroup(db, c, s.groupId);
    return { c, id, s };
  };
  const open = async (req: FastifyRequest) => {
    const m = await managed(req);
    if (m.s.status !== 'planned') throw conflict(m.s.status === 'cancelled' ? 'This class is cancelled.' : 'This class is finished, so its tools are closed.');
    return m;
  };
  const change = async (id: string, academyId: string, set: Partial<Live>) => {
    const values = { ...set, updatedAt: new Date() };
    const [l] = await db.insert(classLive).values({ sessionId: id, academyId, ...values }).onConflictDoUpdate({ target: classLive.sessionId, set: values }).returning();
    return l!;
  };
  /** Who takes part: students marked present or late, or the whole group before attendance is taken. */
  const inClass = async (id: string, groupId: string, academyId: string) => {
    const all = await db.select({ id: appUser.id, name: appUser.displayName, status: attendance.status }).from(enrollment)
      .innerJoin(appUser, eq(appUser.id, enrollment.studentId))
      .leftJoin(attendance, and(eq(attendance.sessionId, id), eq(attendance.studentId, enrollment.studentId)))
      .where(and(eq(enrollment.groupId, groupId), eq(enrollment.academyId, academyId))).orderBy(asc(appUser.displayName));
    return { all, here: all.some((x) => x.status) ? all.filter((x) => x.status === 'present' || x.status === 'late') : all };
  };
  const view = async (id: string, s: { groupId: string; academyId: string; status: string }, l: Live | undefined, v?: number) => {
    const { all } = await inClass(id, s.groupId, s.academyId);
    const name = new Map(all.map((x) => [x.id, x.name]));
    return {
      open: s.status === 'planned', board: boardView(l, v), timer: timerView(l),
      teams: l?.teams?.map((t) => t.flatMap((x) => name.get(x) ?? [])).filter((t) => t.length) ?? null,
    };
  };

  app.get('/:id', async (req) => {
    const { id, s } = await managed(req);
    const { v } = parse(versionQuery, req.query);
    const [l] = await db.select().from(classLive).where(eq(classLive.sessionId, id));
    return view(id, s, l, v);
  });

  /** Adds and removes drawings one by one, so a phone and a computer can use the same board. Repeating a request changes nothing. */
  app.post('/:id/board', async (req) => {
    const { c, id } = await open(req);
    const b = parse(z.object({ v: z.number().int(), add: z.array(item).max(MAX_ITEMS).default([]), remove: z.array(z.string().uuid()).max(MAX_ITEMS).default([]) }), req.body);
    return db.transaction(async (tx) => {
      await tx.insert(classLive).values({ sessionId: id, academyId: c.academyId }).onConflictDoNothing();
      const [l] = await tx.select().from(classLive).where(eq(classLive.sessionId, id)).for('update');
      const gone = new Set(b.remove), kept = l!.board.filter((x) => !gone.has(x.id)), have = new Set(kept.map((x) => x.id));
      const board = [...kept, ...(b.add as BoardItem[]).filter((x) => !have.has(x.id))];
      if (b.add.length && (board.length > MAX_ITEMS || JSON.stringify(board).length > MAX_BOARD_CHARS)) throw badRequest('The board is full. Clear it to keep writing.');
      const [u] = await tx.update(classLive).set({ board, boardVersion: l!.boardVersion + 1, updatedAt: new Date() }).where(eq(classLive.sessionId, id)).returning();
      return boardView(u, b.v + 1);
    });
  });

  app.put('/:id/timer', async (req) => {
    const { c, id, s } = await open(req);
    const b = parse(z.discriminatedUnion('do', [
      z.object({ do: z.literal('start'), seconds: z.number().int().min(5).max(MAX_TIMER_MS / 1000) }),
      z.object({ do: z.enum(['pause', 'resume', 'add', 'stop']) }),
    ]), req.body);
    const [now] = await db.select().from(classLive).where(eq(classLive.sessionId, id));
    const t = timerView(now);
    const run = (ms: number) => ({ timerEndsAt: new Date(Date.now() + ms), timerLeftMs: null });
    const hold = (ms: number) => ({ timerEndsAt: null, timerLeftMs: Math.round(ms) });
    const more = Math.min(MAX_TIMER_MS, (t?.leftMs ?? 0) + 60_000);
    const set = b.do === 'start' ? run(b.seconds * 1000)
      : b.do === 'stop' || !t ? { timerEndsAt: null, timerLeftMs: null }
      : b.do === 'pause' ? hold(t.leftMs) : b.do === 'resume' ? run(t.leftMs) : t.running ? run(more) : hold(more);
    return view(id, s, await change(id, c.academyId, set), now?.boardVersion);
  });

  app.put('/:id/teams', async (req) => {
    const { c, id, s } = await open(req);
    const { size } = parse(z.object({ size: z.number().int().min(2).max(4).nullable() }), req.body);
    const { here } = await inClass(id, s.groupId, c.academyId);
    if (size && here.length < 2) throw badRequest('You need at least two students in class to make pairs.');
    const l = await change(id, c.academyId, { teams: size ? makeTeams(here.map((x) => x.id), size) : null });
    return view(id, s, l, l.boardVersion);
  });
};

/** Student: what my teacher is showing right now. */
export const livePortalRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.svc;

  app.get('/', async (req) => {
    const c = ctx(req, 'student');
    const seen = parse(versionQuery.extend({ sessionId: z.string().uuid().optional() }), req.query);
    const rows = await db.select({ live: classLive, group: studentGroup.name }).from(classLive)
      .innerJoin(classSession, and(eq(classSession.id, classLive.sessionId), eq(classSession.status, 'planned')))
      .innerJoin(studentGroup, eq(studentGroup.id, classSession.groupId))
      .innerJoin(enrollment, and(eq(enrollment.groupId, classSession.groupId), eq(enrollment.studentId, c.userId), eq(enrollment.academyId, c.academyId)))
      .where(and(eq(classLive.academyId, c.academyId), gt(classLive.updatedAt, sql`now() - ${LIVE_HOURS} * interval '1 hour'`)))
      .orderBy(desc(classLive.updatedAt));
    const on = rows.find(({ live: l }) => l.board.length || timerView(l) || l.teams);
    if (!on) return { live: null };
    const l = on.live;
    const mine = l.teams?.find((t) => t.includes(c.userId))?.filter((x) => x !== c.userId) ?? [];
    const team = mine.length ? (await db.select({ name: appUser.displayName }).from(appUser).where(inArray(appUser.id, mine)).orderBy(asc(appUser.displayName))).map((x) => x.name) : null;
    return { live: {
      sessionId: l.sessionId, group: on.group, board: boardView(l, seen.sessionId === l.sessionId ? seen.v : undefined), timer: timerView(l), team,
    } };
  });
};
