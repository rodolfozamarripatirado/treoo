import { and, asc, eq, gt } from 'drizzle-orm';
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { z } from 'zod';
import { ctx, hashToken, newToken, type Role } from '../auth/context.js';
import { academy, appUser, legalAge, legalGuardianLink, legalSchool, legalSignature, legalText, membership } from '../db/schema.js';
import { documentBySlug } from '../legal/documents.js';
import { HttpError, badRequest, notFound } from '../lib/errors.js';
import { ageOf, copyHtml, fill, inForce, mustSignHere, pending, personState, publicList, schoolOf, schoolReady, schoolState, sign, type CopyOf } from '../lib/legal.js';
import { optText, parse, reqText, uuidParam } from '../lib/validate.js';

const LINK_DAYS = 30;
const Lang = z.enum(['en', 'es']).default('en');
const Band = z.enum(['under13', '13to17', 'adult']);
const Token = z.string().regex(/^[\w-]{43}$/, 'This link is not complete. Ask for it again.');
const Signature = z.object({
  document: z.string().max(40), lang: Lang, hash: z.string().length(64),
  decision: z.enum(['signed', 'yes', 'no']), name: reqText(120, 'Your full name'),
});
const gone = () => new HttpError(404, 'not_found', 'This link doesn’t work any more. Ask the school for a new one.');

/** Legal documents: reading them needs no account; signing is one document at a time. */
export const legalRoutes: FastifyPluginAsync = async (app) => {
  const { db, env } = app.svc;
  const limit = { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } };

  const text = (slug: string, lang: 'en' | 'es', school: Awaited<ReturnType<typeof schoolOf>>) => {
    const doc = documentBySlug(slug);
    if (!doc) throw notFound('Document');
    return fill(env, doc, lang, school);
  };
  const sendCopy = async (reply: FastifyReply, where: Parameters<typeof and>) => {
    const [r] = await db.select({ signature: legalSignature, text: legalText, person: appUser.displayName, school: academy.name }).from(legalSignature)
      .innerJoin(legalText, eq(legalText.hash, legalSignature.textHash)).innerJoin(appUser, eq(appUser.id, legalSignature.userId)).innerJoin(academy, eq(academy.id, legalSignature.academyId))
      .where(and(...where));
    if (!r) throw notFound('Signature');
    return reply.type('text/html; charset=utf-8')
      .header('content-disposition', `attachment; filename="treoo-${r.signature.document}-${r.signature.signedAt.toISOString().slice(0, 10)}.html"`)
      .header('cache-control', 'private, no-store').send(copyHtml(r satisfies CopyOf));
  };

  app.get('/documents', async () => ({ inForce: inForce(env), documents: publicList(env) }));

  app.get('/documents/:slug', async (req) => {
    const { slug } = parse(z.object({ slug: z.string().max(40) }), req.params);
    const { lang } = parse(z.object({ lang: Lang }), req.query);
    return text(slug, lang, req.auth?.academyId ? await schoolOf(db, req.auth.academyId) : null);
  });

  /** My documents: which ones, who signs them and what is signed. */
  app.get('/mine', async (req) => {
    const c = ctx(req);
    const s = await personState(db, env, c);
    return { ...s, required: mustSignHere(env, req.auth!.email), inForce: inForce(env), schoolReady: await schoolReady(db, env, c.academyId), hasSchool: !!await schoolOf(db, c.academyId) };
  });

  /** A student says their age group once. After that only the school changes it, so nobody grows up to skip a parent. */
  app.put('/age', async (req) => {
    const c = ctx(req, 'student');
    const { band } = parse(z.object({ band: Band }), req.body);
    const r = await db.insert(legalAge).values({ academyId: c.academyId, userId: c.userId, band, setBy: c.userId }).onConflictDoNothing().returning();
    if (!r.length) throw badRequest('Your age group is already set. Ask your school to correct it.');
    return { band };
  });

  app.post('/sign', limit, async (req, reply) => {
    const c = ctx(req);
    const b = parse(Signature, req.body);
    return reply.status(201).send(await sign(db, env, { ...c, signer: 'self' }, b));
  });

  /** The copy of one signature: for the person it is about, and for the school. */
  app.get('/signatures/:id/copy', async (req, reply) => {
    const c = ctx(req);
    const { id } = parse(uuidParam, req.params);
    return sendCopy(reply, [eq(legalSignature.id, id), eq(legalSignature.academyId, c.academyId), c.role === 'admin' ? undefined : eq(legalSignature.userId, c.userId)]);
  });

  // ---------- The school ----------

  const student = async (academyId: string, id: string) => {
    const [p] = await db.select({ id: membership.userId }).from(membership).where(and(eq(membership.academyId, academyId), eq(membership.userId, id), eq(membership.role, 'student')));
    if (!p) throw notFound('Student');
  };

  app.get('/school', async (req) => {
    const c = ctx(req, 'admin');
    const people = await db.select({ id: appUser.id, displayName: appUser.displayName, role: membership.role }).from(membership).innerJoin(appUser, eq(appUser.id, membership.userId))
      .where(eq(membership.academyId, c.academyId)).orderBy(asc(membership.role), asc(appUser.displayName));
    const state = await schoolState(db, env, c.academyId, people);
    const s = await schoolOf(db, c.academyId);
    return {
      school: s && { legalName: s.legalName, address: s.address, privacyEmail: s.privacyEmail, retentionYears: s.retentionYears },
      people: people.map((p) => { const x = state.get(p.id)!; return { ...p, ...x, left: pending(x.docs).length }; }),
    };
  });

  app.put('/school', async (req) => {
    const c = ctx(req, 'admin');
    const b = parse(z.object({
      legalName: reqText(200, 'Legal name'), address: reqText(400, 'Address'), privacyEmail: z.string().trim().email('Enter a valid email.').max(200),
      retentionYears: z.number().int().min(1, 'Choose from 1 to 10 years.').max(10, 'Choose from 1 to 10 years.'),
    }), req.body);
    await db.insert(legalSchool).values({ academyId: c.academyId, ...b }).onConflictDoUpdate({ target: legalSchool.academyId, set: { ...b, updatedAt: new Date() } });
    return b;
  });

  app.put('/people/:id/age', async (req) => {
    const c = ctx(req, 'admin');
    const { id } = parse(uuidParam, req.params);
    const { band } = parse(z.object({ band: Band }), req.body);
    await student(c.academyId, id);
    await db.insert(legalAge).values({ academyId: c.academyId, userId: id, band, setBy: c.userId })
      .onConflictDoUpdate({ target: [legalAge.academyId, legalAge.userId], set: { band, setBy: c.userId, updatedAt: new Date() } });
    return { band };
  });

  /** The link for a parent or guardian. The school sends it, to a contact it has already checked. Shown only this once. */
  app.post('/people/:id/guardian', async (req, reply) => {
    const c = ctx(req, 'admin');
    const { id } = parse(uuidParam, req.params);
    await student(c.academyId, id);
    const band = await ageOf(db, c.academyId, id);
    if (!band || band === 'adult') throw badRequest('Only students under 18 need a parent or guardian. Set the age group first.');
    const token = newToken();
    const set = { tokenHash: hashToken(token), createdBy: c.userId, expiresAt: new Date(Date.now() + LINK_DAYS * 86_400_000) };
    await db.insert(legalGuardianLink).values({ academyId: c.academyId, userId: id, ...set }).onConflictDoUpdate({ target: [legalGuardianLink.academyId, legalGuardianLink.userId], set });
    return reply.status(201).send({ token, days: LINK_DAYS });
  });

  // ---------- The parent or guardian, who has no account ----------
  // The secret always travels in the body, so it stays out of the server log.

  const child = async (token: string) => {
    const [r] = await db.select({ academyId: legalGuardianLink.academyId, userId: legalGuardianLink.userId, name: appUser.displayName, academyName: academy.name, role: membership.role })
      .from(legalGuardianLink).innerJoin(appUser, eq(appUser.id, legalGuardianLink.userId)).innerJoin(academy, eq(academy.id, legalGuardianLink.academyId))
      .innerJoin(membership, and(eq(membership.academyId, legalGuardianLink.academyId), eq(membership.userId, legalGuardianLink.userId)))
      .where(and(eq(legalGuardianLink.tokenHash, hashToken(token)), gt(legalGuardianLink.expiresAt, new Date())));
    // Grown up since the link was made: from then on the student signs.
    const band = r && await ageOf(db, r.academyId, r.userId);
    if (!r || r.role !== 'student' || !band || band === 'adult') throw gone();
    return { ...r, role: r.role as Role };
  };

  app.post('/guardian/open', limit, async (req) => {
    const k = await child(parse(z.object({ token: Token }), req.body).token);
    const { docs } = await personState(db, env, k);
    return { student: k.name, school: k.academyName, inForce: inForce(env), docs: docs.filter((d) => d.signer === 'guardian') };
  });

  app.post('/guardian/document', limit, async (req) => {
    const b = parse(z.object({ token: Token, slug: z.string().max(40), lang: Lang }), req.body);
    return text(b.slug, b.lang, await schoolOf(db, (await child(b.token)).academyId));
  });

  app.post('/guardian/sign', limit, async (req, reply) => {
    const b = parse(Signature.extend({ token: Token, relation: optText(60) }), req.body);
    const k = await child(b.token);
    if (!b.relation) throw badRequest('Say who you are to the student, for example “Mother”.');
    return reply.status(201).send(await sign(db, env, { academyId: k.academyId, userId: k.userId, role: k.role, signer: 'guardian' }, b));
  });

  app.post('/guardian/copy', limit, async (req, reply) => {
    const b = parse(z.object({ token: Token, id: z.string().uuid() }), req.body);
    const k = await child(b.token);
    return sendCopy(reply, [eq(legalSignature.id, b.id), eq(legalSignature.academyId, k.academyId), eq(legalSignature.userId, k.userId), eq(legalSignature.signer, 'guardian')]);
  });
};
