import { randomBytes, randomInt } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { localToday } from '../lib/schedule.js';
import type { Db } from './client.js';
import * as s from './schema.js';
import { demoWorld, IDS, keysOf, seed, shiftDay, type World } from './seed.js';
import { seedStaff } from './seed-staff.js';

/**
 * A private copy of the demo school for one person trying Treoo: made-up people, some history, and a class
 * about to start in their own time zone. The copy is recognised by the address of its people, "ana@<code>.try".
 */
export const TRIAL_ROLES = { teacher: 'ana', student: 'sam', admin: 'olivia' } as const;
export type TrialRole = keyof typeof TRIAL_ROLES;
/** Seats for real students who join a teacher's copy. Sam stays with the person who opened it. */
export const TRIAL_GUESTS = ['lucia', 'mei', 'tomas'] as const;
export const trialEmail = (who: string, code: string) => `${who}@${code}.try`;
/** Code of the copy and who the person is in it, or null for any other account. */
export function readTrial(email: string | undefined) {
  const m = /^([a-z.]+)@([a-z0-9]{12})\.try$/.exec(email ?? '');
  return m ? { who: m[1]!, code: m[2]! } : null;
}

const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const pad = (n: number) => String(n).padStart(2, '0');
const hm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
/** A one-hour class that starts in ten to fifteen minutes. Late at night it stays inside the day. */
export function classAround(timezone: string, now = new Date()): { from: string; to: string } {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now).split(':').map(Number) as [number, number];
  const start = Math.min(Math.ceil((h * 60 + m + 10) / 5) * 5, 22 * 60 + 55);
  return { from: hm(start), to: hm(start + 60) };
}

export async function createTrial(db: Db, o: { role: TrialRole; name: string | null; timezone: string }): Promise<{ code: string; academyId: string; userId: string }> {
  const code = Array.from({ length: 12 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
  const hex = randomBytes(5).toString('hex');
  const today = localToday(o.timezone);
  const w: World = {
    ...demoWorld(), today, timezone: o.timezone, academyName: 'Maple English School', password: null, secondAcademy: false, holidays: false,
    key: (x) => x.replace('-0000-4000-8000-', `-${hex.slice(0, 4)}-4${hex.slice(4, 7)}-8${hex.slice(7)}-`),
    email: (x) => trialEmail(x.split('@')[0]!, code),
  };
  const me = keysOf(w, IDS);
  const userId = me[({ teacher: 'ana', student: 'sam', admin: 'admin' } as const)[o.role]];
  // All or nothing: a copy that could not be finished leaves no trace.
  await db.transaction(async (tx) => {
    const d = tx as unknown as Db;
    await seed(d, w);
    await seedStaff(d, w);
    await addToday(d, w, me);
    if (o.name) await d.update(s.appUser).set({ displayName: o.name }).where(eq(s.appUser.id, userId));
  });
  return { code, academyId: me.academyA, userId };
}

/** What the shared demo lacks: a class now, classes to prepare, and work going both ways between teacher and students. */
async function addToday(db: Db, w: World, me: { [K in keyof typeof IDS]: string }) {
  const academyId = me.academyA;
  const { from, to } = classAround(w.timezone!);
  const day = (n: number) => shiftDay(w.today, n);
  const time = { startTime: from, endTime: to };
  await db.update(s.studentGroup).set({ name: 'B1+ Grammar', schedule: `Mon–Fri ${from}–${to}` }).where(eq(s.studentGroup.id, me.groupB1));
  await db.update(s.classSession).set(time).where(eq(s.classSession.groupId, me.groupB1));
  // One class at a time is enough to look around as a student.
  await db.delete(s.enrollment).where(and(eq(s.enrollment.groupId, me.groupB2), eq(s.enrollment.studentId, me.sam)));

  const topics = await db.select({ id: s.curriculumTopic.id, title: s.curriculumTopic.title, objective: s.curriculumTopic.objective }).from(s.curriculumTopic).where(eq(s.curriculumTopic.academyId, academyId));
  const topic = topics.find((t) => t.title === 'Past simple vs present perfect')!;
  const [lesson] = await db.insert(s.lesson).values({
    academyId, ownerId: me.ana, title: topic.title, topic: topic.title, level: 'B1+', status: 'ready', curriculumTopicId: topic.id, objective: topic.objective,
    teacherGuide: { overview: '', preparation: [], boardPlan: '', keyQuestions: [], anticipatedDifficulties: [], homework: '', goalCheck: 'Each student says one sentence with a finished time and one without, both correct.' },
  }).returning();
  await db.insert(s.activity).values(([
    ['Start', 'Three things I have done', 'Each student writes three things they have done in their life. One is a lie. Partners ask questions to find it.', 10],
    ['Learn', 'When did it happen?', 'Write on the board: "I have been to Rome" and "I went to Rome in 2019". Ask which one says when.', 10],
    ['Practise', 'Right or wrong?', 'Read eight sentences aloud. Pairs stand up if the tense is right and correct it if it is wrong.', 15],
    ['Use it', 'Have you ever? When?', 'Students walk around and ask "Have you ever…?". If the answer is yes, they ask two questions about when it happened.', 20],
    ['Check', 'One of each', 'Before leaving, each student says one sentence with a finished time and one without.', 5],
  ] as const).map(([kind, title, instructions, durationMinutes], position) => ({ academyId, lessonId: lesson!.id, position, kind, title, instructions, durationMinutes })));
  await db.update(s.classSession).set({ lessonId: lesson!.id, topic: topic.title }).where(eq(s.classSession.id, me.todaySession));
  await db.update(s.classSession).set({ privateNotes: 'Tomás finds irregular participles hard.\nNext time: finish the interviews in pairs.' }).where(eq(s.classSession.id, me.pastSession));
  // Goals the teacher already confirmed, and a worksheet the class can open.
  const past = topics.find((t) => t.title === 'Present Perfect')!;
  const story = topics.find((t) => t.title === 'Telling an anecdote')!;
  const [storyLesson] = await db.insert(s.lesson).values({ academyId, ownerId: me.ana, title: story.title, topic: story.title, level: 'B1+', status: 'ready', curriculumTopicId: story.id, objective: story.objective }).returning();
  const [storyClass] = await db.insert(s.classSession).values({ academyId, groupId: me.groupB1, lessonId: storyLesson!.id, teacherId: me.ana, scheduledOn: day(-9), ...time, topic: story.title, status: 'delivered', deliveredAt: new Date(Date.parse(day(-9)) + 72_000_000) }).returning();
  await db.insert(s.attendance).values([me.sam, me.lucia, me.tomas, me.mei].map((studentId) => ({ academyId, sessionId: storyClass!.id, studentId, status: 'present' as const })));
  const goal = (studentId: string, topicId: string, sessionId: string, state: 'reached' | 'practising', ago: number) =>
    ({ academyId, studentId, topicId, groupId: me.groupB1, sessionId, state, evidence: 'Your teacher saw you do this in class.', recordedBy: me.ana, recordedAt: new Date(Date.now() - ago * 86_400_000) });
  await db.insert(s.studentOutcome).values([
    goal(me.sam, story.id, storyClass!.id, 'practising', 9), goal(me.lucia, story.id, storyClass!.id, 'reached', 9), goal(me.tomas, story.id, storyClass!.id, 'reached', 9), goal(me.mei, story.id, storyClass!.id, 'reached', 9),
    goal(me.sam, past.id, me.pastSession, 'reached', 3), goal(me.lucia, past.id, me.pastSession, 'reached', 3), goal(me.tomas, past.id, me.pastSession, 'practising', 3),
  ]);
  await db.insert(s.materialGroup).values({ academyId, materialId: me.material, groupId: me.groupB1, usedOn: day(-3), shared: true });
  // Two weeks of classes without a plan, so there is something to prepare whenever they come back.
  await db.insert(s.classSession).values([1, 2, 5, 7, 8, 9, 12, 14].map((n) => ({ academyId, groupId: me.groupB1, teacherId: me.ana, scheduledOn: day(n), ...time })));
  await db.insert(s.attendanceCheckIn).values([me.lucia, me.tomas].map((studentId) => ({ academyId, sessionId: me.todaySession, studentId, result: 'at_school' as const, suggested: 'present' as const })));

  const [open] = await db.select({ id: s.assignment.id }).from(s.assignment).innerJoin(s.exercise, eq(s.exercise.id, s.assignment.exerciseId))
    .where(and(eq(s.assignment.academyId, academyId), eq(s.exercise.type, 'short_answer')));
  const [older] = await db.insert(s.exercise).values({ academyId, ownerId: me.ana, topic: 'Past simple', type: 'short_answer', prompt: 'What did you do last weekend? Write two sentences.', points: 2 }).returning();
  const [olderTask] = await db.insert(s.assignment).values({ academyId, groupId: me.groupB1, exerciseId: older!.id, sessionId: null, dueOn: day(-3) }).returning();
  await db.insert(s.attempt).values([
    { academyId, assignmentId: open!.id, studentId: me.lucia, answer: 'I have never been in Japan, but I would like to go. I have never tried surfing because I am afraid of the sea.', autoScore: null },
    { academyId, assignmentId: open!.id, studentId: me.mei, answer: 'I never have drive a car. I have never ate snails', autoScore: null },
    { academyId, assignmentId: olderTask!.id, studentId: me.sam, answer: 'I went to the beach with my cousins. We eated fish and I sleeped in the sun.', autoScore: null, teacherScore: 1.5, feedback: 'Lovely weekend! Check two irregular verbs: eat, ate and sleep, slept.', reviewedAt: new Date() },
  ]);
}
