import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { existsSync } from 'node:fs';
import { BlockList, isIP } from 'node:net';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { createAiAdapter, type AiAdapter } from './ai/adapter.js';
import { aiUser, withBudget } from './ai/budget.js';
import { COOKIE_NAME, loadAuth } from './auth/context.js';
import type { Db } from './db/client.js';
import type { Env } from './env.js';
import { safeError, safeUrl } from './lib/log.js';
import { HttpError } from './lib/errors.js';
import { Storage } from './lib/storage.js';
import { authRoutes } from './routes/auth.js';
import { homeworkRoutes } from './routes/homework.js';
import { tryRoutes } from './routes/try.js';
import { invitationRoutes } from './routes/invitations.js';
import { legalRoutes } from './routes/legal.js';
import { peopleRoutes } from './routes/people.js';
import { groupRoutes } from './routes/groups.js';
import { libraryRoutes } from './routes/library.js';
import { livePortalRoutes, liveRoutes } from './routes/live.js';
import { materialRoutes } from './routes/materials.js';
import { lessonRoutes } from './routes/lessons.js';
import { aiRoutes } from './routes/ai.js';
import { assistantRoutes } from './routes/assistant.js';
import { reportRoutes } from './routes/reports.js';
import { sessionRoutes } from './routes/sessions.js';
import { exerciseRoutes } from './routes/exercises.js';
import { outcomeRoutes } from './routes/outcomes.js';
import { portalRoutes } from './routes/portal.js';
import { studentHomeRoutes } from './routes/student-home.js';
import { practiceRoutes } from './routes/practice.js';
import { progressRoutes } from './routes/progress.js';
import { vocabRoutes } from './routes/vocab.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { studentRoutes } from './routes/students.js';
import { academyRoutes } from './routes/academy.js';
import { catchUpPortalRoutes, catchUpRoutes } from './routes/catch-up.js';
import { classQuizPortalRoutes, classQuizRoutes } from './routes/class-quiz.js';
import { curriculumRoutes } from './routes/curriculum.js';
import { assessmentRoutes } from './routes/assessments.js';
import { calendarRoutes } from './routes/calendar.js';
import { staffRoutes } from './routes/staff.js';
import { teacherFeedbackRoutes } from './routes/teacher-feedback.js';

const PRIVATE = new BlockList();
PRIVATE.addSubnet('127.0.0.0', 8); PRIVATE.addSubnet('10.0.0.0', 8); PRIVATE.addSubnet('172.16.0.0', 12); PRIVATE.addSubnet('192.168.0.0', 16);
PRIVATE.addAddress('::1', 'ipv6'); PRIVATE.addSubnet('fc00::', 7, 'ipv6');
/**
 * One proxy on this machine or its Docker network stands in front and adds the visitor's address at the end.
 * Whatever comes before was written by the visitor, who could otherwise pick a new address to skip the limits.
 */
const trustOneProxy = (address: string, hop: number) => {
  const a = address.replace(/^::ffff:(?=\d+\.)/i, '');
  return hop === 0 && isIP(a) !== 0 && PRIVATE.check(a, isIP(a) === 6 ? 'ipv6' : 'ipv4');
};

export interface Deps {
  env: Env;
  db: Db;
  ai?: AiAdapter;
  storage?: Storage;
  /** Where the log goes instead of the console. */
  logStream?: { write(line: string): void };
}

export interface AppServices { env: Env; db: Db; ai: AiAdapter; storage: Storage }

declare module 'fastify' {
  interface FastifyInstance { svc: AppServices }
}

export async function buildApp(deps: Deps): Promise<FastifyInstance> {
  const { env, db } = deps;
  const app = Fastify({
    logger: env.NODE_ENV === 'test' && !deps.logStream ? false : { level: 'info', redact: ['req.headers.cookie', 'req.headers.authorization'], serializers: {
      err: safeError, req: (req: FastifyRequest) => ({ method: req.method, url: safeUrl(req.url), host: req.host, remoteAddress: req.ip }),
    // Logging an error directly would also copy its full message next to the safe version.
    }, hooks: { logMethod(args, method) { method.apply(this, (args[0] as unknown) instanceof Error ? [{ err: args[0] }, 'Error'] : args); } }, ...(deps.logStream ? { stream: deps.logStream } : {}) },
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: trustOneProxy,
  });
  const svc: AppServices = { env, db, ai: withBudget(deps.ai ?? createAiAdapter(env, (e) => app.log.info(e, 'ai')), db, env), storage: deps.storage ?? new Storage(path.resolve(env.UPLOAD_DIR)) };
  app.decorate('svc', svc);
  app.decorateRequest('auth', null);

  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 10 } });
  await app.register(rateLimit, { global: false, hook: 'preHandler' });

  app.addHook('onRequest', async (req) => {
    if (req.url.startsWith('/api/')) req.auth = await loadAuth(db, req.cookies[COOKIE_NAME]);
  });

  // Basic CSRF defence for cookie auth: state-changing API calls must come from our own origin.
  app.addHook('onRequest', async (req) => {
    if (!req.url.startsWith('/api/') || ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return;
    const origin = req.headers.origin;
    if (origin && (!URL.canParse(origin) || new URL(origin).host !== req.headers.host)) throw new HttpError(403, 'bad_origin', 'Request origin not allowed.');
  });

  // Runs once the body is read, so everything the handler starts knows whose AI questions it is asking.
  app.addHook('preHandler', (req, _reply, done) => {
    if (req.auth) aiUser.run({ userId: req.auth.userId, academyId: req.auth.academyId, ip: req.ip }, done); else done();
  });

  app.addHook('onSend', async (req, reply) => {
    // Answers about people are not kept by the browser or by anything in between, unless a route says so.
    if (req.url.startsWith('/api/') && !reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    reply.header('permissions-policy', 'geolocation=(self), camera=(), microphone=(), payment=(), usb=()');
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'same-origin');
    reply.header('x-frame-options', 'DENY');
    // Pages only run and load what this server sends.
    if (String(reply.getHeader('content-type')).startsWith('text/html')) {
      reply.header('content-security-policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) {
      return reply.status(err.statusCode).send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    const e = err as { statusCode?: number; code?: string; message: string };
    if (e.code === 'FST_REQ_FILE_TOO_LARGE') return reply.status(413).send({ error: { code: 'too_large', message: `Files must be smaller than ${env.MAX_UPLOAD_MB} MB.` } });
    if (e.statusCode && e.statusCode < 500) return reply.status(e.statusCode).send({ error: { code: e.code ?? 'bad_request', message: e.message } });
    // The database refused a value, such as a day that does not exist: the request is wrong, not the server.
    const cause = (err as { cause?: { code?: unknown } }).cause?.code;
    if (typeof cause === 'string' && ['22P02', '22P05', '22003', '22007', '22008', '22021'].includes(cause)) return reply.status(400).send({ error: { code: 'bad_request', message: 'Some fields are not valid. Please check them and try again.' } });
    req.log.error(err);
    return reply.status(500).send({ error: { code: 'internal', message: 'Something went wrong on our side. Your last saved version is safe — please try again.' } });
  });

  app.get('/api/health', async () => {
    await db.execute(sql`select 1`);
    return { ok: true };
  });

  await app.register(authRoutes, { prefix: '/api/auth' });
  await app.register(homeworkRoutes, { prefix: '/api/homework' });
  await app.register(tryRoutes, { prefix: '/api/try' });
  await app.register(invitationRoutes, { prefix: '/api/invitations' });
  await app.register(legalRoutes, { prefix: '/api/legal' });
  await app.register(peopleRoutes, { prefix: '/api/people' });
  await app.register(groupRoutes, { prefix: '/api/groups' });
  await app.register(materialRoutes, { prefix: '/api/materials' });
  await app.register(libraryRoutes, { prefix: '/api/library' });
  await app.register(reportRoutes, { prefix: '/api/reports' });
  await app.register(catchUpRoutes, { prefix: '/api/catch-up' });
  await app.register(catchUpPortalRoutes, { prefix: '/api/portal/catch-up' });
  await app.register(outcomeRoutes, { prefix: '/api/outcomes' });
  await app.register(lessonRoutes, { prefix: '/api/lessons' });
  await app.register(aiRoutes, { prefix: '/api/ai' });
  await app.register(assistantRoutes, { prefix: '/api/assistant' });
  await app.register(sessionRoutes, { prefix: '/api/sessions' });
  await app.register(liveRoutes, { prefix: '/api/live' });
  await app.register(livePortalRoutes, { prefix: '/api/portal/live' });
  await app.register(classQuizRoutes, { prefix: '/api/sessions' });
  await app.register(exerciseRoutes, { prefix: '/api' });
  await app.register(portalRoutes, { prefix: '/api/portal' });
  await app.register(studentHomeRoutes, { prefix: '/api/portal' });
  await app.register(practiceRoutes, { prefix: '/api/portal' });
  await app.register(classQuizPortalRoutes, { prefix: '/api/portal' });
  await app.register(progressRoutes, { prefix: '/api/progress' });
  await app.register(vocabRoutes, { prefix: '/api' });
  await app.register(dashboardRoutes, { prefix: '/api/dashboard' });
  await app.register(studentRoutes, { prefix: '/api/students' });
  await app.register(academyRoutes, { prefix: '/api/academy' });
  await app.register(curriculumRoutes, { prefix: '/api/curriculum' });
  await app.register(assessmentRoutes, { prefix: '/api/assessments' });
  await app.register(calendarRoutes, { prefix: '/api' });
  await app.register(staffRoutes, { prefix: '/api/staff' });
  await app.register(teacherFeedbackRoutes, { prefix: '/api/teacher-feedback' });

  // Serve the built web app (single container) with SPA fallback.
  const webDist = env.WEB_DIST ? path.resolve(env.WEB_DIST) : null;
  if (webDist && existsSync(path.join(webDist, 'index.html'))) {
    await app.register(fastifyStatic, { root: webDist, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.method !== 'GET') return reply.status(404).send({ error: { code: 'not_found', message: 'Not found.' } });
      return reply.sendFile('index.html');
    });
  }
  return app;
}
