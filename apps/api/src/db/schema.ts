import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  time,
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Treoo data model (MVP). Every domain table carries academy_id; the API derives
 * it from the authenticated session and never from request bodies (TD-02).
 */
export const treoo = pgSchema('treoo');

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

export const roleEnum = treoo.enum('role', ['admin', 'teacher', 'student']);
export const lessonStatusEnum = treoo.enum('lesson_status', ['draft', 'ready']);
export const extractionStatusEnum = treoo.enum('extraction_status', ['none', 'manual', 'ai', 'mock', 'file', 'failed']);
export const sessionStatusEnum = treoo.enum('class_session_status', ['planned', 'delivered', 'cancelled']);
export const attendanceStatusEnum = treoo.enum('attendance_status', ['present', 'absent', 'late', 'excused']);
export const exerciseTypeEnum = treoo.enum('exercise_type', ['single_choice', 'true_false', 'short_answer', 'gap_fill']);

// ---------- Organisation & access ----------

export const academy = treoo.table('academy', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  /** IANA time zone. Class dates and times are local wall-clock times in this zone. */
  timezone: text('timezone').notNull().default('Europe/Dublin'),
  /** ISO 4217 code used to show teacher pay. */
  currency: text('currency').notNull().default('EUR'),
  createdAt: createdAt(),
}, (t) => [check('academy_name_not_blank', sql`length(btrim(${t.name})) > 0`)]);

export const appUser = treoo.table('app_user', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull(),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name').notNull(),
  /** False while the password is the first one, which an administrator wrote and still knows. */
  passwordOwn: boolean('password_own').notNull().default(false),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('app_user_email_uq').on(sql`lower(${t.email})`)]);

export const membership = treoo.table('membership', {
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  userId: uuid('user_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  role: roleEnum('role').notNull(),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.academyId, t.userId] }), index('membership_user_idx').on(t.userId)]);

/**
 * People an administrator removed from the school. Their membership is gone, so they cannot get in, but their
 * history stays and they can be brought back with the role and the groups they had.
 */
export const formerMember = treoo.table('former_member', {
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  userId: uuid('user_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  role: roleEnum('role').notNull(),
  /** Groups the student was in. */
  groupIds: jsonb('group_ids').$type<string[]>().notNull().default([]),
  removedBy: uuid('removed_by').references(() => appUser.id, { onDelete: 'set null' }),
  removedAt: timestamp('removed_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.academyId, t.userId] }), index('former_member_user_idx').on(t.userId)]);

export const authSession = treoo.table('auth_session', {
  tokenHash: text('token_hash').primaryKey(),
  userId: uuid('user_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  academyId: uuid('academy_id').references(() => academy.id, { onDelete: 'set null' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [index('auth_session_user_idx').on(t.userId)]);

// ---------- School operation ----------

export const studentGroup = treoo.table('student_group', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  name: text('name').notNull(),
  level: text('level'),
  schedule: text('schedule'),
  teacherId: uuid('teacher_id').references(() => appUser.id, { onDelete: 'set null' }),
  siteId: uuid('site_id').references((): AnyPgColumn => site.id, { onDelete: 'set null' }),
  planId: uuid('plan_id').references((): AnyPgColumn => curriculumPlan.id, { onDelete: 'restrict' }),
  createdAt: createdAt(),
}, (t) => [index('student_group_academy_idx').on(t.academyId)]);

export const enrollment = treoo.table('enrollment', {
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  groupId: uuid('group_id').notNull().references(() => studentGroup.id, { onDelete: 'cascade' }),
  studentId: uuid('student_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.groupId, t.studentId] }), index('enrollment_student_idx').on(t.academyId, t.studentId)]);

// ---------- Teacher preparation (cut A) ----------

export const material = treoo.table('material', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  ownerId: uuid('owner_id').notNull().references(() => appUser.id, { onDelete: 'restrict' }),
  title: text('title').notNull(),
  source: text('source'),
  originalFilename: text('original_filename'),
  mimeType: text('mime_type'),
  storageKey: text('storage_key'),
  sizeBytes: integer('size_bytes'),
  sourceText: text('source_text'),
  extractedText: text('extracted_text'),
  extractionStatus: extractionStatusEnum('extraction_status').notNull().default('none'),
  /** Removed from the teacher's library. Classes already published keep what they showed. */
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index('material_academy_idx').on(t.academyId, t.createdAt)]);

export const lesson = treoo.table('lesson', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  ownerId: uuid('owner_id').notNull().references(() => appUser.id, { onDelete: 'restrict' }),
  materialId: uuid('material_id').references(() => material.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  topic: text('topic'),
  level: text('level'),
  objective: text('objective'),
  methodology: text('methodology'),
  notes: text('notes'),
  /** Teacher guide proposed by the AI (or written by the teacher): how to run the class. Never shown to students. */
  teacherGuide: jsonb('teacher_guide').$type<TeacherGuide | null>(),
  curriculumTopicId: uuid('curriculum_topic_id').references((): AnyPgColumn => curriculumTopic.id, { onDelete: 'set null' }),
  status: lessonStatusEnum('status').notNull().default('draft'),
  aiOrigin: text('ai_origin'),
  revision: integer('revision').notNull().default(1),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check('lesson_title_not_blank', sql`length(btrim(${t.title})) > 0`),
  check('lesson_revision_positive', sql`${t.revision} > 0`),
  index('lesson_owner_recent_idx').on(t.academyId, t.ownerId, t.updatedAt),
]);

export const activity = treoo.table('activity', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  lessonId: uuid('lesson_id').notNull().references(() => lesson.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  kind: text('kind'),
  title: text('title'),
  instructions: text('instructions'),
  durationMinutes: doublePrecision('duration_minutes'),
}, (t) => [
  uniqueIndex('activity_lesson_position_uq').on(t.lessonId, t.position),
  check('activity_duration_positive', sql`${t.durationMinutes} IS NULL OR (${t.durationMinutes} > 0 AND ${t.durationMinutes} < 'Infinity'::float8)`),
]);

/** Idempotency ledger: replays the stored response for a repeated key + identical request. */
export const mutationDedup = treoo.table('mutation_dedup', {
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  userId: uuid('user_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  operationKey: text('operation_key').notNull(),
  operationKind: text('operation_kind').notNull(),
  requestHash: text('request_hash').notNull(),
  statusCode: integer('status_code').notNull(),
  response: jsonb('response').notNull(),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.academyId, t.userId, t.operationKey] })]);

/** Questions sent to a real AI each day, by scope: "all", "person:…", "school:…" or "connection:…". */
export const aiUsage = treoo.table('ai_usage', {
  day: date('day').notNull(),
  scope: text('scope').notNull(),
  calls: integer('calls').notNull().default(0),
}, (t) => [primaryKey({ columns: [t.day, t.scope] })]);

// ---------- Classroom, diary & practice ----------

export const classSession = treoo.table('class_session', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  groupId: uuid('group_id').notNull().references(() => studentGroup.id, { onDelete: 'cascade' }),
  lessonId: uuid('lesson_id').references(() => lesson.id, { onDelete: 'set null' }),
  teacherId: uuid('teacher_id').notNull().references(() => appUser.id, { onDelete: 'restrict' }),
  scheduledOn: date('scheduled_on').notNull(),
  startTime: time('start_time'),
  endTime: time('end_time'),
  roomId: uuid('room_id').references((): AnyPgColumn => room.id, { onDelete: 'set null' }),
  topic: text('topic'),
  status: sessionStatusEnum('status').notNull().default('planned'),
  cancelledReason: text('cancelled_reason'),
  /** Lesson content frozen at publication, so later edits never change what students already saw. */
  publishedSnapshot: jsonb('published_snapshot').$type<PublishedSnapshot>(),
  sharedNotes: text('shared_notes'),
  privateNotes: text('private_notes'),
  boardKey: text('board_key'),
  shareBoard: integer('share_board').notNull().default(0),
  shareMaterial: integer('share_material').notNull().default(0),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  index('class_session_group_date_idx').on(t.academyId, t.groupId, t.scheduledOn),
  check('class_session_time_order', sql`${t.startTime} IS NULL OR ${t.endTime} IS NULL OR ${t.endTime} > ${t.startTime}`),
]);

/** Guidelines for the teacher that come with a lesson proposal. Private: never projected or shown to students. */
export interface TeacherGuide {
  overview: string;
  preparation: string[];
  boardPlan: string;
  keyQuestions: string[];
  anticipatedDifficulties: string[];
  homework: string;
  /** What each student does that shows the goal was reached. Missing in guides saved before this field existed. */
  goalCheck?: string;
}

export interface PublishedSnapshot {
  lessonRevision: number;
  title: string; topic: string | null; level: string | null; objective: string | null;
  activities: { kind: string | null; title: string | null; instructions: string | null; durationMinutes: number | null }[];
  vocab: { id: string; term: string; partOfSpeech: string | null; meaning: string | null; example: string | null }[];
  /** Optional only for legacy snapshots; missing material must never fall back to the live lesson. */
  material?: { id: string; title: string | null; source: string | null; text: string | null; storageKey: string | null; mimeType: string | null } | null;
  frozenAt: string;
}

export const attendance = treoo.table('attendance', {
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  sessionId: uuid('session_id').notNull().references(() => classSession.id, { onDelete: 'cascade' }),
  studentId: uuid('student_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  status: attendanceStatusEnum('status').notNull(),
}, (t) => [primaryKey({ columns: [t.sessionId, t.studentId] })]);

/**
 * What the student's phone reported on arrival. It is a suggestion: only the teacher writes `attendance`.
 * The student's coordinates are compared with the site and then discarded; they are never stored.
 */
export const attendanceCheckIn = treoo.table('attendance_checkin', {
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  sessionId: uuid('session_id').notNull().references(() => classSession.id, { onDelete: 'cascade' }),
  studentId: uuid('student_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  /** at_school = the phone was at the site; unverified = the student said so without a usable location. */
  result: text('result').$type<'at_school' | 'unverified'>().notNull(),
  suggested: attendanceStatusEnum('suggested').$type<'present' | 'late'>().notNull(),
  checkedInAt: timestamp('checked_in_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.sessionId, t.studentId] }),
  check('attendance_checkin_result', sql`${t.result} in ('at_school', 'unverified')`),
]);

export const exercise = treoo.table('exercise', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  ownerId: uuid('owner_id').notNull().references(() => appUser.id, { onDelete: 'restrict' }),
  lessonId: uuid('lesson_id').references(() => lesson.id, { onDelete: 'set null' }),
  topic: text('topic'),
  type: exerciseTypeEnum('type').notNull(),
  prompt: text('prompt').notNull(),
  options: jsonb('options').$type<string[]>(),
  correctAnswer: jsonb('correct_answer').$type<number | boolean | string | string[][] | null>(),
  points: integer('points').notNull().default(1),
  createdAt: createdAt(),
}, (t) => [index('exercise_academy_idx').on(t.academyId)]);

export const assignment = treoo.table('assignment', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  groupId: uuid('group_id').notNull().references(() => studentGroup.id, { onDelete: 'cascade' }),
  exerciseId: uuid('exercise_id').notNull().references(() => exercise.id, { onDelete: 'cascade' }),
  sessionId: uuid('session_id').references(() => classSession.id, { onDelete: 'set null' }),
  dueOn: date('due_on'),
  /** Optional local time on dueOn (academy time zone); end of day when empty. */
  dueTime: time('due_time'),
  createdAt: createdAt(),
}, (t) => [index('assignment_group_idx').on(t.academyId, t.groupId)]);

export const attempt = treoo.table('attempt', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  assignmentId: uuid('assignment_id').notNull().references(() => assignment.id, { onDelete: 'cascade' }),
  studentId: uuid('student_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  answer: jsonb('answer').$type<number | boolean | string | string[]>().notNull(),
  autoScore: doublePrecision('auto_score'),
  teacherScore: doublePrecision('teacher_score'),
  feedback: text('feedback'),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index('attempt_student_idx').on(t.academyId, t.studentId, t.assignmentId)]);

// ---------- v2: vocabulary, spaced review and teacher observations ----------

export const vocabItem = treoo.table('vocab_item', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  lessonId: uuid('lesson_id').notNull().references(() => lesson.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  term: text('term').notNull(),
  partOfSpeech: text('part_of_speech'),
  meaning: text('meaning'),
  example: text('example'),
  createdAt: createdAt(),
}, (t) => [
  index('vocab_item_lesson_idx').on(t.academyId, t.lessonId, t.position),
  check('vocab_term_not_blank', sql`length(btrim(${t.term})) > 0`),
]);

/** Leitner box per student and word: box 1 = review today, box 5 = well known. */
export const vocabReview = treoo.table('vocab_review', {
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  studentId: uuid('student_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  vocabItemId: uuid('vocab_item_id').notNull().references(() => vocabItem.id, { onDelete: 'cascade' }),
  box: integer('box').notNull().default(1),
  nextDue: date('next_due').notNull(),
  reviews: integer('reviews').notNull().default(0),
  lapses: integer('lapses').notNull().default(0),
  updatedAt: updatedAt(),
}, (t) => [
  primaryKey({ columns: [t.studentId, t.vocabItemId] }),
  check('vocab_review_box_range', sql`${t.box} between 1 and 5`),
]);

/** Private teacher observations about a student. Never visible to students. */
export const studentNote = treoo.table('student_note', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  studentId: uuid('student_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  authorId: uuid('author_id').notNull().references(() => appUser.id, { onDelete: 'restrict' }),
  body: text('body').notNull(),
  createdAt: createdAt(),
}, (t) => [index('student_note_student_idx').on(t.academyId, t.studentId, t.createdAt)]);

// ---------- v3: sites, curriculum, assessments, calendar, goals ----------

export const site = treoo.table('site', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  name: text('name').notNull(),
  address: text('address'),
  /** Where the school is, set by an admin on site. Without it, check-ins cannot be verified by location. */
  latitude: doublePrecision('latitude'),
  longitude: doublePrecision('longitude'),
  checkInRadiusM: integer('check_in_radius_m').notNull().default(150),
  createdAt: createdAt(),
}, (t) => [index('site_academy_idx').on(t.academyId)]);

/** Academy-owned curriculum: level → units → topics with objectives (DEC-01). */
export const curriculumUnit = treoo.table('curriculum_unit', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  level: text('level').notNull(),
  position: integer('position').notNull(),
  title: text('title').notNull(),
  description: text('description'),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index('curriculum_unit_level_idx').on(t.academyId, t.level, t.position)]);

export const curriculumTopic = treoo.table('curriculum_topic', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  unitId: uuid('unit_id').notNull().references(() => curriculumUnit.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  title: text('title').notNull(),
  objective: text('objective'),
  skill: text('skill'),
  required: boolean('required').notNull().default(true),
  /** Topics are archived, never deleted, so lessons, coverage and published plans keep their history. */
  archivedAt: timestamp('archived_at', { withTimezone: true }),
}, (t) => [index('curriculum_topic_unit_idx').on(t.unitId, t.position)]);

/** A published, immutable version of a level's curriculum: the set of required topics at that moment. */
export const curriculumPlan = treoo.table('curriculum_plan', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  level: text('level').notNull(),
  version: integer('version').notNull(),
  notes: text('notes'),
  publishedBy: uuid('published_by').notNull().references(() => appUser.id, { onDelete: 'restrict' }),
  publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('curriculum_plan_version_uq').on(t.academyId, t.level, t.version)]);

export const curriculumPlanTopic = treoo.table('curriculum_plan_topic', {
  planId: uuid('plan_id').notNull().references(() => curriculumPlan.id, { onDelete: 'cascade' }),
  topicId: uuid('topic_id').notNull().references(() => curriculumTopic.id, { onDelete: 'restrict' }),
  unitTitle: text('unit_title').notNull(),
  topicTitle: text('topic_title').notNull(),
  objective: text('objective'),
  position: integer('position').notNull(),
}, (t) => [primaryKey({ columns: [t.planId, t.topicId] })]);

export const assessmentKindEnum = treoo.enum('assessment_kind', ['baseline', 'checkpoint', 'final', 'quiz']);
export type SkillScores = Partial<Record<'reading' | 'listening' | 'speaking' | 'writing' | 'grammar', { score: number; max: number }>>;

/** Multi-skill assessment evidence. A CEFR estimate is optional and never an official certificate. */
export const assessment = treoo.table('assessment', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  studentId: uuid('student_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  groupId: uuid('group_id').references(() => studentGroup.id, { onDelete: 'set null' }),
  assessorId: uuid('assessor_id').notNull().references(() => appUser.id, { onDelete: 'restrict' }),
  kind: assessmentKindEnum('kind').notNull(),
  takenOn: date('taken_on').notNull(),
  instrument: text('instrument'),
  scores: jsonb('scores').$type<SkillScores>().notNull(),
  cefr: text('cefr'),
  strengths: text('strengths'),
  nextSteps: text('next_steps'),
  sharedWithStudent: boolean('shared_with_student').notNull().default(true),
  createdAt: createdAt(),
}, (t) => [index('assessment_student_idx').on(t.academyId, t.studentId, t.takenOn)]);

export const eventKindEnum = treoo.enum('calendar_event_kind', ['holiday', 'event', 'exam']);

export const calendarEvent = treoo.table('calendar_event', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  siteId: uuid('site_id').references(() => site.id, { onDelete: 'set null' }),
  kind: eventKindEnum('kind').notNull(),
  title: text('title').notNull(),
  description: text('description'),
  startsOn: date('starts_on').notNull(),
  endsOn: date('ends_on').notNull(),
  capacity: integer('capacity'),
  signupOpen: boolean('signup_open').notNull().default(false),
  createdAt: createdAt(),
}, (t) => [index('calendar_event_dates_idx').on(t.academyId, t.startsOn), check('calendar_event_range', sql`${t.endsOn} >= ${t.startsOn}`)]);

export const eventSignup = treoo.table('event_signup', {
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  eventId: uuid('event_id').notNull().references(() => calendarEvent.id, { onDelete: 'cascade' }),
  studentId: uuid('student_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.eventId, t.studentId] })]);

export const studentGoal = treoo.table('student_goal', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  studentId: uuid('student_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  targetDate: date('target_date'),
  doneAt: timestamp('done_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index('student_goal_student_idx').on(t.academyId, t.studentId)]);

export const room = treoo.table('room', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  siteId: uuid('site_id').notNull().references(() => site.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  capacity: integer('capacity'),
}, (t) => [index('room_site_idx').on(t.academyId, t.siteId)]);

// ---------- Student AI practice: 100 graded exercises per request ----------

/** AI-written recap of a finished practice set. */
export interface PracticeSummary {
  strengths: string[];
  weaknesses: string[];
  advice: string;
}

/** One request from a student, in their own words (e.g. "I want to practise conditionals"). */
export const practiceSession = treoo.table('practice_session', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  studentId: uuid('student_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  topic: text('topic').notNull(),
  /** Set on the short daily practice: the academy's date it belongs to. Null for the sets a student asks for. */
  dailyOn: date('daily_on'),
  /** Exercises in the whole set. */
  total: integer('total').notNull().default(100),
  /** active = exercises left; completed = all of them answered. */
  status: text('status').notNull().default('active'),
  origin: text('origin').notNull().default('mock'),
  summary: jsonb('summary').$type<PracticeSummary | null>(),
  createdAt: createdAt(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
}, (t) => [
  check('practice_topic_not_blank', sql`length(btrim(${t.topic})) > 0`),
  index('practice_session_student_idx').on(t.academyId, t.studentId, t.createdAt),
  uniqueIndex('practice_session_daily_uq').on(t.studentId, t.dailyOn),
]);

/** A generated exercise. Stages go from B1 multiple choice up to C2 full sentences. */
export const practiceItem = treoo.table('practice_item', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  sessionId: uuid('session_id').notNull().references(() => practiceSession.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  stage: text('stage').notNull(),
  cefr: text('cefr').notNull(),
  type: exerciseTypeEnum('type').notNull(),
  /** Short focus label; results are grouped by skill to rank strengths and weaknesses. */
  skill: text('skill').notNull(),
  prompt: text('prompt').notNull(),
  options: jsonb('options').$type<string[]>(),
  correctAnswer: jsonb('correct_answer').$type<number | string[][] | null>(),
  modelAnswer: text('model_answer'),
  explanation: text('explanation'),
  /** A question the student got wrong before, brought back: 'item:<id>' or 'exercise:<id>' of the original. */
  sourceKey: text('source_key'),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('practice_item_session_position_uq').on(t.sessionId, t.position),
  index('practice_item_session_idx').on(t.academyId, t.sessionId),
]);

export const practiceAnswer = treoo.table('practice_answer', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  sessionId: uuid('session_id').notNull().references(() => practiceSession.id, { onDelete: 'cascade' }),
  itemId: uuid('item_id').notNull().references(() => practiceItem.id, { onDelete: 'cascade' }),
  studentId: uuid('student_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  answer: jsonb('answer').$type<number | boolean | string | string[]>().notNull(),
  /** Fraction of the exercise earned: 1 = fully correct, 0 = wrong/blank. */
  score: doublePrecision('score').notNull(),
  feedback: text('feedback'),
  strengths: jsonb('strengths').$type<string[]>(),
  weaknesses: jsonb('weaknesses').$type<string[]>(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('practice_answer_item_student_uq').on(t.itemId, t.studentId),
  index('practice_answer_student_idx').on(t.academyId, t.studentId, t.createdAt),
]);

// ---------- Staff: profiles, hours, pay, hiring and evaluation ----------

export const staffStatusEnum = treoo.enum('staff_status', ['active', 'on_leave', 'ended']);
export const payUnitEnum = treoo.enum('pay_unit', ['hour', 'class', 'month']);
export const teacherAttendanceEnum = treoo.enum('teacher_attendance_status', ['present', 'late', 'absent']);
export const candidateStageEnum = treoo.enum('candidate_stage', ['applied', 'interview', 'demo_class', 'offer', 'hired', 'rejected']);

/** What an academy knows about one of its teachers. The same person has a separate profile in each academy. */
export const teacherProfile = treoo.table('teacher_profile', {
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  userId: uuid('user_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  status: staffStatusEnum('status').notNull().default('active'),
  hiredOn: date('hired_on'),
  endedOn: date('ended_on'),
  phone: text('phone'),
  englishLevel: text('english_level'),
  certifications: jsonb('certifications').$type<string[]>().notNull().default([]),
  experienceYears: integer('experience_years'),
  specialties: text('specialties'),
  updatedAt: updatedAt(),
}, (t) => [
  primaryKey({ columns: [t.academyId, t.userId] }),
  check('teacher_profile_experience_range', sql`${t.experienceYears} IS NULL OR ${t.experienceYears} between 0 and 70`),
  check('teacher_profile_dates', sql`${t.endedOn} IS NULL OR ${t.hiredOn} IS NULL OR ${t.endedOn} >= ${t.hiredOn}`),
]);

/** Agreed pay from a date onwards. A new agreement is a new row, so past months keep their rate. */
export const teacherPayRate = treoo.table('teacher_pay_rate', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  teacherId: uuid('teacher_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  unit: payUnitEnum('unit').notNull(),
  amountCents: integer('amount_cents').notNull(),
  effectiveFrom: date('effective_from').notNull(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('teacher_pay_rate_from_uq').on(t.academyId, t.teacherId, t.effectiveFrom),
  check('teacher_pay_rate_positive', sql`${t.amountCents} > 0`),
]);

/**
 * Correction or confirmation of who taught a class and for how long. Without a row, a class marked
 * as taught counts as taught by its teacher for its scheduled time.
 */
export const teacherAttendance = treoo.table('teacher_attendance', {
  sessionId: uuid('session_id').primaryKey().references(() => classSession.id, { onDelete: 'cascade' }),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  /** Who was there: the class teacher, or the substitute. */
  teacherId: uuid('teacher_id').notNull().references(() => appUser.id, { onDelete: 'restrict' }),
  status: teacherAttendanceEnum('status').notNull(),
  /** Minutes worked, when different from the scheduled time. */
  minutes: integer('minutes'),
  note: text('note'),
  recordedBy: uuid('recorded_by').notNull().references(() => appUser.id, { onDelete: 'restrict' }),
  updatedAt: updatedAt(),
}, (t) => [
  index('teacher_attendance_teacher_idx').on(t.academyId, t.teacherId),
  check('teacher_attendance_minutes_range', sql`${t.minutes} IS NULL OR ${t.minutes} between 0 and 1440`),
]);

/** Hours worked outside a class: meetings, training, exams. */
export const teacherWorkEntry = treoo.table('teacher_work_entry', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  teacherId: uuid('teacher_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  workedOn: date('worked_on').notNull(),
  minutes: integer('minutes').notNull(),
  description: text('description').notNull(),
  createdAt: createdAt(),
}, (t) => [
  index('teacher_work_entry_idx').on(t.academyId, t.workedOn),
  check('teacher_work_entry_minutes_range', sql`${t.minutes} between 1 and 1440`),
]);

/** Bonus (positive) or deduction (negative) for one month. */
export const payrollAdjustment = treoo.table('payroll_adjustment', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  teacherId: uuid('teacher_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  month: text('month').notNull(),
  label: text('label').notNull(),
  amountCents: integer('amount_cents').notNull(),
  createdAt: createdAt(),
}, (t) => [
  index('payroll_adjustment_month_idx').on(t.academyId, t.month),
  check('payroll_adjustment_not_zero', sql`${t.amountCents} <> 0`),
]);

export interface PayrollLine {
  teacherId: string; teacherName: string;
  classes: number; classMinutes: number; extraMinutes: number;
  items: { label: string; amountCents: number }[];
  totalCents: number;
  warnings: string[];
}

/** An approved month. Lines are frozen, so later corrections never change what was approved or paid. */
export const payrollRun = treoo.table('payroll_run', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  month: text('month').notNull(),
  currency: text('currency').notNull(),
  lines: jsonb('lines').$type<PayrollLine[]>().notNull(),
  totalCents: integer('total_cents').notNull(),
  approvedBy: uuid('approved_by').notNull().references(() => appUser.id, { onDelete: 'restrict' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }).notNull().defaultNow(),
  paidAt: timestamp('paid_at', { withTimezone: true }),
}, (t) => [uniqueIndex('payroll_run_month_uq').on(t.academyId, t.month)]);

export const candidate = treoo.table('candidate', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  name: text('name').notNull(),
  email: text('email').notNull(),
  phone: text('phone'),
  stage: candidateStageEnum('stage').notNull().default('applied'),
  englishLevel: text('english_level'),
  certifications: jsonb('certifications').$type<string[]>().notNull().default([]),
  experienceYears: integer('experience_years'),
  notes: text('notes'),
  /** Set when the candidate becomes a teacher of the academy. */
  hiredUserId: uuid('hired_user_id').references(() => appUser.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index('candidate_stage_idx').on(t.academyId, t.stage)]);

export const OBSERVATION_CRITERIA = ['planning', 'clarity', 'participation', 'correction', 'classroom'] as const;
export type ObservationScores = Record<(typeof OBSERVATION_CRITERIA)[number], number>;

/** Academic evaluation: someone from the academy observes a class and scores each criterion 1–5. */
export const teacherObservation = treoo.table('teacher_observation', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  teacherId: uuid('teacher_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  observerId: uuid('observer_id').notNull().references(() => appUser.id, { onDelete: 'restrict' }),
  groupId: uuid('group_id').references(() => studentGroup.id, { onDelete: 'set null' }),
  observedOn: date('observed_on').notNull(),
  scores: jsonb('scores').$type<ObservationScores>().notNull(),
  strengths: text('strengths'),
  nextSteps: text('next_steps'),
  sharedWithTeacher: boolean('shared_with_teacher').notNull().default(false),
  createdAt: createdAt(),
}, (t) => [index('teacher_observation_teacher_idx').on(t.academyId, t.teacherId, t.observedOn)]);

/**
 * A student's opinion of one class they attended: 1–5 and an optional comment, editable the same day.
 * The student id only prevents duplicates; the API never tells staff who wrote an opinion.
 */
export const teacherFeedback = treoo.table('teacher_feedback', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  sessionId: uuid('session_id').notNull().references(() => classSession.id, { onDelete: 'cascade' }),
  /** Who taught that class, including a substitute. */
  teacherId: uuid('teacher_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  studentId: uuid('student_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  rating: integer('rating').notNull(),
  comment: text('comment'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('teacher_feedback_once_uq').on(t.sessionId, t.studentId),
  index('teacher_feedback_teacher_idx').on(t.academyId, t.teacherId),
  check('teacher_feedback_rating_range', sql`${t.rating} between 1 and 5`),
]);

// Knowledge Base content lives in schema `kb` (see kb-schema.ts).
export * from './kb-schema.js';

// ---------- Teacher library and goals with evidence ----------

/** A sheet the teacher used with a group outside a planned lesson, and whether its students can open it. */
export const materialGroup = treoo.table('material_group', {
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  materialId: uuid('material_id').notNull().references(() => material.id, { onDelete: 'cascade' }),
  groupId: uuid('group_id').notNull().references(() => studentGroup.id, { onDelete: 'cascade' }),
  usedOn: date('used_on').notNull(),
  shared: boolean('shared').notNull().default(true),
  updatedAt: updatedAt(),
}, (t) => [primaryKey({ columns: [t.materialId, t.groupId] }), index('material_group_group_idx').on(t.academyId, t.groupId)]);

/**
 * What a teacher confirmed about a student and a goal of the course. Rows are only added, never changed:
 * the latest one counts and the earlier ones stay as history.
 */
export const studentOutcome = treoo.table('student_outcome', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  studentId: uuid('student_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  topicId: uuid('topic_id').notNull().references(() => curriculumTopic.id, { onDelete: 'restrict' }),
  groupId: uuid('group_id').references(() => studentGroup.id, { onDelete: 'set null' }),
  sessionId: uuid('session_id').references(() => classSession.id, { onDelete: 'set null' }),
  state: text('state').$type<'reached' | 'practising' | 'not_started'>().notNull(),
  /** How the teacher knows. The student can read it. */
  evidence: text('evidence').notNull(),
  recordedBy: uuid('recorded_by').notNull().references(() => appUser.id, { onDelete: 'restrict' }),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
}, (t) => [
  check('student_outcome_state', sql`${t.state} in ('reached', 'practising', 'not_started')`),
  check('student_outcome_evidence_not_blank', sql`length(btrim(${t.evidence})) > 0`),
  index('student_outcome_latest_idx').on(t.academyId, t.studentId, t.topicId, t.recordedAt),
]);

export interface CatchUpItem { topicId: string; title: string; objective: string | null; dueOn: string; doneOn: string | null }

/** Topics a student missed, approved by the teacher and spread over the coming weeks. One plan per student and group. */
export const catchUpPlan = treoo.table('catch_up_plan', {
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  studentId: uuid('student_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  groupId: uuid('group_id').notNull().references(() => studentGroup.id, { onDelete: 'cascade' }),
  items: jsonb('items').$type<CatchUpItem[]>().notNull(),
  /** A message from the teacher. The student reads it. */
  note: text('note'),
  createdBy: uuid('created_by').notNull().references(() => appUser.id, { onDelete: 'restrict' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [primaryKey({ columns: [t.studentId, t.groupId] }), index('catch_up_plan_academy_idx').on(t.academyId, t.studentId)]);

// ---------- Class tools: what the teacher shows on the students' phones during a class ----------

/** Board coordinates go from 0 to 1000 on both sides, so a phone and a projector draw the same thing. */
export type BoardItem = { id: string; c: number } & ({ p: number[] } | { t: string; y: number });

/** One row per class, created the first time the teacher uses a tool. Students of the group see it while the class is on. */
export const classLive = treoo.table('class_live', {
  sessionId: uuid('session_id').primaryKey().references(() => classSession.id, { onDelete: 'cascade' }),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  board: jsonb('board').$type<BoardItem[]>().notNull().default([]),
  /** Grows with every change of the board, so phones only download it when it is new. */
  boardVersion: integer('board_version').notNull().default(0),
  /** Running: `timerEndsAt`. Paused: `timerLeftMs`. Off: neither. */
  timerEndsAt: timestamp('timer_ends_at', { withTimezone: true }),
  timerLeftMs: integer('timer_left_ms'),
  /** Student ids, by pair or group. */
  teams: jsonb('teams').$type<string[][] | null>(),
  updatedAt: updatedAt(),
}, (t) => [index('class_live_academy_idx').on(t.academyId, t.updatedAt)]);

export interface QuizQuestion { skill: string; prompt: string; options: string[]; answer: number; explanation: string | null }

/**
 * A short review game the class plays together. The teacher moves it on; the questions are frozen when it starts,
 * so later edits of the lesson never change it.
 */
export const classQuiz = treoo.table('class_quiz', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  sessionId: uuid('session_id').notNull().references(() => classSession.id, { onDelete: 'cascade' }),
  questions: jsonb('questions').$type<QuizQuestion[]>().notNull(),
  position: integer('position').notNull().default(0),
  phase: text('phase').$type<'question' | 'answer' | 'done'>().notNull().default('question'),
  origin: text('origin'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check('class_quiz_phase', sql`${t.phase} in ('question', 'answer', 'done')`),
  index('class_quiz_session_idx').on(t.academyId, t.sessionId, t.createdAt),
  uniqueIndex('class_quiz_running_uq').on(t.sessionId).where(sql`${t.phase} <> 'done'`),
]);

/** One student's answer. Only that student and the teacher can see it. */
export const classQuizAnswer = treoo.table('class_quiz_answer', {
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  quizId: uuid('quiz_id').notNull().references(() => classQuiz.id, { onDelete: 'cascade' }),
  studentId: uuid('student_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  choice: integer('choice').notNull(),
}, (t) => [primaryKey({ columns: [t.quizId, t.studentId, t.position] })]);

/** An existing account joins another school only when its owner accepts, with the link the administrator hands over. */
export const invitation = treoo.table('invitation', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  role: roleEnum('role').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  invitedBy: uuid('invited_by').references(() => appUser.id, { onDelete: 'set null' }),
  /** Set when it comes from Hiring: accepting also finishes the hire. */
  candidateId: uuid('candidate_id').references(() => candidate.id, { onDelete: 'cascade' }),
  hiredOn: date('hired_on'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('invitation_person_uq').on(t.academyId, t.userId), index('invitation_user_idx').on(t.userId)]);

// ---------- Legal documents and signatures ----------

/** Exact text of every document somebody signed, by its SHA-256. Never changed, so a copy is always what they saw. */
export const legalText = treoo.table('legal_text', {
  hash: text('hash').primaryKey(),
  document: text('document').notNull(),
  version: text('version').notNull(),
  lang: text('lang').$type<'en' | 'es'>().notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  createdAt: createdAt(),
});

/** Rows are only added, never changed: the latest one about a person and a document counts and the others stay as history. */
export const legalSignature = treoo.table('legal_signature', {
  id: uuid('id').primaryKey().defaultRandom(),
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  /** Whom it is about. For the school's own agreements, the administrator who signed. */
  userId: uuid('user_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  document: text('document').notNull(),
  version: text('version').notNull(),
  textHash: text('text_hash').notNull().references(() => legalText.hash, { onDelete: 'restrict' }),
  decision: text('decision').$type<'signed' | 'yes' | 'no'>().notNull(),
  signerName: text('signer_name').notNull(),
  signer: text('signer').$type<'self' | 'guardian'>().notNull(),
  /** "Mother", "Legal guardian"… as the guardian wrote it. */
  relation: text('relation'),
  /** Signed while the documents were drafts: practice only, it never counts once they are in force. */
  draft: boolean('draft').notNull(),
  signedAt: timestamp('signed_at', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
}, (t) => [
  check('legal_signature_decision', sql`${t.decision} in ('signed', 'yes', 'no')`),
  check('legal_signature_signer', sql`${t.signer} in ('self', 'guardian')`),
  check('legal_signature_name_not_blank', sql`length(btrim(${t.signerName})) > 0`),
  index('legal_signature_latest_idx').on(t.academyId, t.userId, t.document, t.signedAt),
]);

/** Age group of a student, to know who signs. No date of birth is kept. */
export const legalAge = treoo.table('legal_age', {
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  userId: uuid('user_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  band: text('band').$type<'under13' | '13to17' | 'adult'>().notNull(),
  setBy: uuid('set_by').references(() => appUser.id, { onDelete: 'set null' }),
  updatedAt: updatedAt(),
}, (t) => [primaryKey({ columns: [t.academyId, t.userId] }), check('legal_age_band', sql`${t.band} in ('under13', '13to17', 'adult')`)]);

/** Link for the parent or guardian of one student. A new one replaces the old one. */
export const legalGuardianLink = treoo.table('legal_guardian_link', {
  academyId: uuid('academy_id').notNull().references(() => academy.id, { onDelete: 'restrict' }),
  userId: uuid('user_id').notNull().references(() => appUser.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  createdBy: uuid('created_by').references(() => appUser.id, { onDelete: 'set null' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.academyId, t.userId] })]);

/** What the documents say about the school: who it is and how long it keeps records. */
export const legalSchool = treoo.table('legal_school', {
  academyId: uuid('academy_id').primaryKey().references(() => academy.id, { onDelete: 'cascade' }),
  legalName: text('legal_name').notNull(),
  address: text('address').notNull(),
  privacyEmail: text('privacy_email').notNull(),
  retentionYears: integer('retention_years').notNull(),
  updatedAt: updatedAt(),
}, (t) => [check('legal_school_retention', sql`${t.retentionYears} between 1 and 10`)]);
