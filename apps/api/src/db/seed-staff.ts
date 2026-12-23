import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, eq } from 'drizzle-orm';
import { hashPassword } from '../auth/password.js';
import { loadEnv } from '../env.js';
import { addMonths, computePayroll } from '../lib/staff.js';
import { academyTimeZone, localToday } from '../lib/schedule.js';
import { createDb, type Db } from './client.js';
import * as s from './schema.js';
import { demoId, demoWorld, IDS as DEMO_IDS, keysOf, shiftDay, type World } from './seed.js';

/**
 * Fictitious history for the administration screens: more teachers, groups, students and three months of
 * classes. Adds to the demo academy without touching what `seed` created, and does nothing the second time.
 */
export const STAFF_IDS = { priya: demoId('21000000', 1), marcos: demoId('21000000', 2), chloe: demoId('21000000', 3) };

const TEACHER_ROWS = [
  { id: DEMO_IDS.ana, years: 9, level: 'C2', certs: ['CELTA', 'Delta Module 1'], hired: -900, unit: 'hour', cents: 2400, specialties: 'Grammar and exam classes', obs: [4, 5, 4, 4, 5] },
  { id: DEMO_IDS.alex, years: 4, level: 'Native', certs: ['CELTA'], hired: -500, unit: 'hour', cents: 2100, specialties: 'Conversation', obs: [3, 4, 5, 3, 4] },
  { id: STAFF_IDS.priya, name: 'Priya Shah', email: 'priya@northbridge.demo', years: 12, level: 'Native', certs: ['Delta', 'MA TESOL'], hired: -1400, unit: 'month', cents: 195000, specialties: 'Exam preparation', obs: [5, 5, 4, 5, 5] },
  { id: STAFF_IDS.marcos, name: 'Marcos Vidal', email: 'marcos@northbridge.demo', years: 2, level: 'C1', certs: ['TEFL 120 h'], hired: -150, unit: 'class', cents: 2200, specialties: 'Beginners', obs: [3, 3, 3, 2, 4] },
  { id: STAFF_IDS.chloe, name: 'Chloe Dunn', email: 'chloe@northbridge.demo', years: 6, level: 'Native', certs: ['CELTA', 'Business English Certificate'], hired: -80, unit: 'hour', cents: 2300, specialties: 'Business English', obs: null },
] as const;

// days: 1 = Monday. gain: typical change between assessments, in points of 20.
const GROUP_ROWS = [
  { name: 'A2 Foundations — Evening', level: 'A2', teacher: DEMO_IDS.ana, days: [2, 4], from: '17:00', to: '18:30', size: 6, gain: 3, rating: 4.6 },
  { name: 'C1 Advanced — Evening', level: 'C1', teacher: DEMO_IDS.alex, days: [1, 3], from: '18:00', to: '19:30', size: 4, gain: 1, rating: 4.4 },
  { name: 'B1 General — Afternoon', level: 'B1', teacher: STAFF_IDS.priya, days: [1, 3, 5], from: '14:00', to: '15:30', size: 7, gain: 3, rating: 4.8 },
  { name: 'B2 Exam prep — Afternoon', level: 'B2', teacher: STAFF_IDS.priya, days: [2, 4], from: '14:00', to: '16:00', size: 5, gain: 4, rating: 4.7 },
  { name: 'A1 Starters — Morning', level: 'A1', teacher: STAFF_IDS.marcos, days: [1, 2, 3, 4], from: '10:00', to: '11:00', size: 6, gain: 2, rating: 3.6 },
  { name: 'B1+ Business — Evening', level: 'B1+', teacher: STAFF_IDS.chloe, days: [2, 4], from: '19:00', to: '20:30', size: 2, gain: 2, rating: 5 },
] as const;
const STUDENTS = ['Amir Haddad', 'Bianca Rossi', 'Carlos Peña', 'Dana Petrova', 'Emeka Obi', 'Farah Aziz', 'Goran Ilić', 'Hana Sato', 'Iris Moreau', 'João Lima', 'Kasia Nowak', 'Leo Fischer', 'Maya Cohen', 'Nils Berg', 'Olga Ivanova', 'Paulo Reis', 'Qin Zhao', 'Rosa Jiménez', 'Sven Dahl', 'Tariq Khan', 'Uma Patel', 'Viktor Horvat', 'Wendy Lau', 'Ximena Soto', 'Yusuf Demir', 'Zoe Laurent', 'Adel Mansour', 'Beatriz Gil', 'Chen Wei', 'Diego Ramos'];
const UNITS: Record<string, [string, [string, string, string][]][]> = {
  A1: [['Unit 1 — Me and my world', [['Verb to be', 'Say who you are and where you are from', 'grammar'], ['Family and possessions', 'Describe your family', 'speaking'], ['Numbers and times', 'Tell the time and give a phone number', 'listening']]], ['Unit 2 — Every day', [['Present simple', 'Talk about your routine', 'grammar'], ['There is, there are', 'Describe a room or a street', 'speaking'], ['A short message', 'Write a message to a friend', 'writing']]]],
  A2: [['Unit 1 — Yesterday', [['Past simple', 'Talk about last weekend', 'grammar'], ['A good trip', 'Tell a short travel story', 'speaking'], ['Reading a review', 'Find the main points of a review', 'reading']]], ['Unit 2 — Plans', [['Going to', 'Talk about your plans', 'grammar'], ['At the shop', 'Ask for things and prices', 'speaking'], ['Comparatives', 'Compare two places', 'grammar']]]],
  B1: [['Unit 1 — Stories', [['Past continuous', 'Set the scene of a story', 'grammar'], ['Telling a story', 'Tell a story in order', 'speaking'], ['A news report', 'Understand a short news report', 'listening']]], ['Unit 2 — Opinions', [['Agreeing and disagreeing', 'Give and support an opinion', 'speaking'], ['First conditional', 'Talk about results', 'grammar'], ['An opinion paragraph', 'Write a clear paragraph', 'writing']]]],
  B2: [['Unit 1 — Exam skills', [['Essay structure', 'Plan and write an essay', 'writing'], ['Listening for detail', 'Catch detail in a talk', 'listening'], ['Reading for gist', 'Match headings to paragraphs', 'reading']]], ['Unit 2 — Accuracy', [['Passive voice', 'Describe a process', 'grammar'], ['Speculating', 'Talk about two photos', 'speaking'], ['Linking ideas', 'Join ideas in a text', 'writing']]]],
  C1: [['Unit 1 — Nuance', [['Hedging', 'Soften a claim', 'speaking'], ['Inversion', 'Add emphasis', 'grammar'], ['Tone and register', 'Adapt a text to its reader', 'writing']]], ['Unit 2 — Debate', [['Building an argument', 'Defend a position', 'speaking'], ['Academic listening', 'Take notes from a lecture', 'listening'], ['Idiomatic language', 'Use common idioms well', 'speaking']]]],
};
const COMMENTS = ['We speak a lot in class.', 'The explanations are easy to follow.', 'I would like more listening.', 'Sometimes the class goes a bit fast.', 'My mistakes are corrected in a kind way.', 'More homework, please.', 'The activities are fun.'];

export async function seedStaff(db: Db, w: World = demoWorld()): Promise<boolean> {
  const IDS = keysOf(w, DEMO_IDS);
  const staff = keysOf(w, STAFF_IDS);
  const id = (prefix: string, n: number) => w.key(demoId(prefix, n));
  const TEACHERS = TEACHER_ROWS.map((t) => ({ ...t, id: w.key(t.id) }));
  const GROUPS = GROUP_ROWS.map((g) => ({ ...g, teacher: w.key(g.teacher) }));
  const [base] = await db.select().from(s.academy).where(eq(s.academy.id, IDS.academyA));
  if (!base) throw new Error('Run the demo seed first.');
  const [done] = await db.select().from(s.studentGroup).where(eq(s.studentGroup.id, id('41000000', 1)));
  if (done) return false;
  const pw = w.password ? await hashPassword(w.password) : '!';
  const academyId = IDS.academyA;
  const today = localToday(await academyTimeZone(db, academyId));
  const day = (n: number) => shiftDay(today, n);
  let x = 7; // Fixed sequence, so every demo has the same people and figures.
  const said = new Map<string, number>(); // Each teacher gets every comment once, then none.
  const nextComment = (teacher: string) => { const n = said.get(teacher) ?? 0; said.set(teacher, n + 1); return COMMENTS[n] ?? null; };
  const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
  const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, Math.round(n)));

  await db.transaction(async (tx) => {
    const newTeachers = TEACHERS.flatMap((t) => ('name' in t ? [{ id: t.id, email: w.email(t.email), displayName: t.name, passwordHash: pw }] : []));
    const students = STUDENTS.map((displayName, i) => ({ id: id('31000000', i + 1), displayName, passwordHash: pw, email: w.email(`${displayName.normalize('NFD').replace(/[^A-Za-z ]/g, '').toLowerCase().replace(' ', '.')}@northbridge.demo`) }));
    await tx.insert(s.appUser).values([...newTeachers, ...students]);
    await tx.insert(s.membership).values([...newTeachers.map((t) => ({ academyId, userId: t.id, role: 'teacher' as const })), ...students.map((u) => ({ academyId, userId: u.id, role: 'student' as const }))]);
    await tx.insert(s.teacherProfile).values(TEACHERS.map((t) => ({ academyId, userId: t.id, hiredOn: day(t.hired), englishLevel: t.level, certifications: [...t.certs], experienceYears: t.years, specialties: t.specialties }))).onConflictDoNothing();
    await tx.insert(s.teacherPayRate).values(TEACHERS.map((t) => ({ academyId, teacherId: t.id, unit: t.unit, amountCents: t.cents, effectiveFrom: day(t.hired) }))).onConflictDoNothing();

    const topics: Record<string, { id: string; title: string }[]> = {};
    for (const [level, units] of Object.entries(UNITS)) for (const [position, [title, ts]] of units.entries()) {
      const [u] = await tx.insert(s.curriculumUnit).values({ academyId, level, position, title }).returning();
      const rows = await tx.insert(s.curriculumTopic).values(ts.map(([t, objective, skill], i) => ({ academyId, unitId: u!.id, position: i, title: t, objective, skill }))).returning();
      topics[level] = [...(topics[level] ?? []), ...rows];
    }
    topics['B1+'] = (await tx.select({ t: s.curriculumTopic }).from(s.curriculumTopic).innerJoin(s.curriculumUnit, eq(s.curriculumUnit.id, s.curriculumTopic.unitId)).where(and(eq(s.curriculumUnit.level, 'B1+'), eq(s.curriculumUnit.academyId, academyId)))
      .orderBy(s.curriculumUnit.position, s.curriculumTopic.position)).map((r) => r.t);

    let next = 0;
    for (const [gi, g] of GROUPS.entries()) {
      const groupId = id('41000000', gi + 1);
      const names = g.days.map((d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join('/');
      await tx.insert(s.studentGroup).values({ id: groupId, academyId, name: g.name, level: g.level, schedule: `${names} ${g.from}–${g.to}`, teacherId: g.teacher, siteId: id('80000000', gi % 2 ? 2 : 1) });
      const mine = students.slice(next, (next += g.size));
      await tx.insert(s.enrollment).values(mine.map((u) => ({ academyId, groupId, studentId: u.id })));
      const lessons = await tx.insert(s.lesson).values(topics[g.level]!.map((t) => ({ academyId, ownerId: g.teacher, title: t.title, topic: t.title, level: g.level, status: 'ready' as const, curriculumTopicId: t.id }))).returning();
      // Every lesson can be opened and taught, not only listed.
      await tx.insert(s.activity).values(lessons.flatMap((l) => ([
        ['Start', 'What do you remember?', 'In pairs, students tell each other two things from the last class.', 10],
        ['Learn', `Meet the topic: ${l.title}`, 'Show two short examples on the board. Students say what they notice before you explain.', 20],
        ['Practise', 'Right or wrong?', 'Read six sentences aloud. Pairs decide if each one is right and correct the wrong ones.', 20],
        ['Use it', 'Interview a partner', 'Students write three questions, ask two classmates and note the answers.', 30],
        ['Check', 'Two sentences before you go', 'Each student says two sentences with the language of today.', 10],
      ] as const).map(([kind, title, instructions, durationMinutes], position) => ({ academyId, lessonId: l.id, position, kind, title, instructions, durationMinutes }))));

      const hired = TEACHERS.find((t) => t.id === g.teacher)!.hired;
      const dates = Array.from({ length: 98 }, (_, i) => day(i - 91)).filter((d) => (g.days as readonly number[]).includes(new Date(d).getUTCDay()) && !(w.holidays && ['12-25', '01-01'].includes(d.slice(5))) && d >= day(hired));
      const past = dates.filter((d) => d < today);
      const rows = dates.map((d) => {
        const i = past.indexOf(d);
        const planned = i < 0 || (gi >= 4 && i === past.length - 1); // Two past classes left for the admin to confirm.
        const cancelled = !planned && i % 17 === 9;
        const l = lessons[Math.min(lessons.length - 1, Math.floor(((i < 0 ? past.length : i) / Math.max(past.length, 1)) * (lessons.length - (gi % 3))))]!;
        return { academyId, groupId, teacherId: g.teacher, lessonId: l.id, topic: l.topic, scheduledOn: d, startTime: g.from, endTime: g.to,
          status: planned ? ('planned' as const) : cancelled ? ('cancelled' as const) : ('delivered' as const), cancelledReason: cancelled ? 'Teacher training day' : null,
          deliveredAt: planned || cancelled ? null : new Date(`${d}T20:00:00Z`), publishedAt: planned || cancelled ? null : new Date(`${d}T20:00:00Z`) };
      });
      const sessions = await tx.insert(s.classSession).values(rows).returning({ id: s.classSession.id, status: s.classSession.status, on: s.classSession.scheduledOn });
      const taught = sessions.filter((c) => c.status === 'delivered');
      const marks = taught.flatMap((c) => mine.map((u, i) => {
        const r = rnd() + (i === mine.length - 1 ? -0.12 : 0);
        return { academyId, sessionId: c.id, studentId: u.id, status: r < 0.08 ? ('absent' as const) : r < 0.14 ? ('late' as const) : r < 0.17 ? ('excused' as const) : ('present' as const) };
      }));
      await tx.insert(s.attendance).values(marks);

      // A few corrections by the administration: a late start, an absence and a substitute.
      const fix = (c: { id: string } | undefined, v: { teacherId: string; status: 'present' | 'late' | 'absent'; minutes?: number; note: string }) => c && tx.insert(s.teacherAttendance).values({ academyId, sessionId: c.id, recordedBy: IDS.admin, ...v });
      if (gi === 4) { await fix(taught.at(-3), { teacherId: g.teacher, status: 'late', minutes: 45, note: 'Arrived 15 minutes late' }); await fix(taught.at(-9), { teacherId: g.teacher, status: 'absent', note: 'Did not come, the class was lost' }); }
      if (gi === 1) await fix(taught.at(-2), { teacherId: staff.chloe, status: 'present', note: 'Covered while Alex was ill' });

      const skills = ['reading', 'listening', 'speaking', 'writing', 'grammar'] as const;
      for (const u of mine) {
        const start = skills.map(() => clamp(9 + rnd() * 5, 5, 20));
        const score = (add: number) => Object.fromEntries(skills.map((k, i) => [k, { score: clamp(start[i]! + (add ? add + rnd() * 3 - 1.5 : 0), 0, 20), max: 20 }]));
        await tx.insert(s.assessment).values([
          { academyId, studentId: u.id, groupId, assessorId: g.teacher, kind: 'baseline', takenOn: day(Math.max(-88, hired + 1)), instrument: 'Placement test (demo)', scores: score(0) },
          { academyId, studentId: u.id, groupId, assessorId: g.teacher, kind: 'checkpoint', takenOn: day(-9), instrument: 'Checkpoint (demo)', scores: score(g.gain) },
        ]);
      }
      const rated = taught.slice(-4).flatMap((c) => mine.filter(() => rnd() > 0.35).map((u) => {
        const rating = clamp(g.rating + rnd() * 1.6 - 0.8, 1, 5);
        return { academyId, sessionId: c.id, teacherId: g.teacher, studentId: u.id, rating, comment: rnd() > 0.75 ? nextComment(g.teacher) : null };
      })).filter((f) => !(gi === 1 && f.sessionId === taught.at(-2)?.id));
      if (rated.length) await tx.insert(s.teacherFeedback).values(rated);
    }

    await tx.insert(s.teacherObservation).values(TEACHERS.flatMap((t, i) => {
      if (!t.obs) return [];
      const [planning, clarity, participation, correction, classroom] = t.obs;
      const groupId = id('41000000', GROUPS.findIndex((g) => g.teacher === t.id) + 1);
      return [{ academyId, teacherId: t.id, observerId: IDS.admin, groupId, observedOn: day(-14 - i * 6), scores: { planning, clarity, participation, correction, classroom },
        strengths: ['Clear goal from the first minute.', 'Everyone spoke in the first ten minutes.', 'Excellent pace and very good questions.', 'Warm and patient with beginners.'][i]!,
        nextSteps: ['Leave five minutes to check the goal.', 'Plan how to correct mistakes during conversation.', 'Share the exam material with the team.', 'Write the goal on the board and correct with examples.'][i]!, sharedWithTeacher: i !== 3 }];
    }));
    await tx.insert(s.teacherWorkEntry).values([
      { academyId, teacherId: IDS.ana, workedOn: day(-12), minutes: 120, description: 'Placement tests' },
      { academyId, teacherId: staff.chloe, workedOn: day(-16), minutes: 60, description: 'Staff meeting' },
    ]);
    await tx.insert(s.candidate).values([
      { academyId, name: 'Elena Marsh', email: 'elena.marsh@example.com', stage: 'applied', englishLevel: 'Native', certifications: ['CELTA'], experienceYears: 3, notes: 'Available in the mornings.' },
      { academyId, name: 'Tom Okafor', email: 'tom.okafor@example.com', stage: 'interview', englishLevel: 'C2', certifications: ['TEFL 120 h'], experienceYears: 1, notes: 'Interview went well. Good with teenagers.' },
      { academyId, name: 'Sofia Lindgren', email: 'sofia.lindgren@example.com', stage: 'demo_class', englishLevel: 'C2', certifications: ['CELTA', 'MA Linguistics'], experienceYears: 7, notes: 'Demo class with the B2 group.' },
    ]);
    const month = today.slice(0, 7);
    await tx.insert(s.payrollAdjustment).values({ academyId, teacherId: staff.priya, month: addMonths(month, -1), label: 'Exam results bonus', amountCents: 10000 });
  });
  // Two months ago is already paid; last month is waiting for approval.
  const paid = addMonths(today.slice(0, 7), -2);
  await db.insert(s.payrollRun).values({ academyId, month: paid, ...(await computePayroll(db, academyId, paid, today)), approvedBy: IDS.admin, paidAt: new Date(`${addMonths(paid, 1)}-02T10:00:00Z`) }).onConflictDoNothing();
  return true;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const { db, pool } = createDb(loadEnv().DATABASE_URL);
  seedStaff(db)
    .then((created) => console.log(created ? 'Staff demo data created.' : 'Staff demo data already present — nothing to do.'))
    .catch((err) => { console.error(err); process.exitCode = 1; })
    .finally(() => pool.end());
}
