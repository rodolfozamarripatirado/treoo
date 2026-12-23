import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Role } from '../auth/context.js';
import type { Db } from '../db/client.js';
import { legalAge, legalSchool, legalSignature, legalText } from '../db/schema.js';
import type { Env } from '../env.js';
import { DOCUMENTS, documentBySlug, type DocKind, type Lang, type LegalDoc } from '../legal/documents.js';
import { isShared, isTrial } from './accounts.js';
import { badRequest, conflict } from './errors.js';

export type AgeBand = 'under13' | '13to17' | 'adult';
export type Signer = 'self' | 'guardian';
export type School = typeof legalSchool.$inferSelect;
type Reader = Pick<Db, 'select'>;

/** What each {{mark}} means, for the gap that shows while nobody has filled it in. */
const MARKS: Record<string, [en: string, es: string]> = {
  operator: ['company that runs Treoo', 'empresa que gestiona Treoo'],
  operatorAddress: ['address of that company', 'dirección de esa empresa'],
  operatorNumber: ['company registration number', 'número de registro de la empresa'],
  operatorEmail: ['email for privacy at Treoo', 'correo de privacidad de Treoo'],
  hosting: ['region and country of the server', 'región y país del servidor'],
  backups: ['how long backups are kept', 'cuánto se guardan las copias de seguridad'],
  law: ['country whose law applies', 'país cuya ley se aplica'],
  price: ['price and length agreed', 'precio y duración acordados'],
  liability: ['amount to agree', 'importe por acordar'],
  notice: ['how many days', 'cuántos días'],
  school: ['legal name of the school', 'nombre legal de la escuela'],
  schoolAddress: ['address of the school', 'dirección de la escuela'],
  schoolEmail: ['email for privacy at the school', 'correo de privacidad de la escuela'],
  retention: ['how many years', 'cuántos años'],
};
const ofOperator = (env: Env): Record<string, string | undefined> => ({
  operator: env.LEGAL_NAME, operatorAddress: env.LEGAL_ADDRESS, operatorNumber: env.LEGAL_NUMBER, operatorEmail: env.LEGAL_EMAIL, hosting: env.LEGAL_HOSTING,
  backups: env.LEGAL_BACKUPS, law: env.LEGAL_LAW, price: env.LEGAL_PRICE, liability: env.LEGAL_LIABILITY, notice: env.LEGAL_NOTICE,
});

/** Documents with a gap cannot be in force, whatever the setting says. */
export const inForce = (env: Env) => env.LEGAL_IN_FORCE === 'true' && Object.values(ofOperator(env)).every(Boolean);
/** Practice schools and the shared demo accounts hold made-up people: they can sign to see how it works, but never have to. */
export const mustSignHere = (env: Env, email: string) => inForce(env) && !isTrial(email) && !isShared(email);

export interface Filled { slug: string; kind: DocKind; version: string; lang: Lang; title: string; summary: string[]; body: string; hash: string; gaps: string[]; draft: boolean }

/** The text a person reads, with the details of the company and the school in place. The hash proves later which text it was. */
export function fill(env: Env, doc: LegalDoc, lang: Lang, school: School | null): Filled {
  const values: Record<string, string | undefined> = {
    ...ofOperator(env),
    school: school?.legalName, schoolAddress: school?.address, schoolEmail: school?.privacyEmail,
    retention: school ? `${school.retentionYears} ${lang === 'es' ? (school.retentionYears === 1 ? 'año' : 'años') : school.retentionYears === 1 ? 'year' : 'years'}` : undefined,
  };
  const gaps = new Set<string>();
  const put = (s: string) => s.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => {
    if (values[k]) return values[k];
    const name = MARKS[k]![lang === 'es' ? 1 : 0];
    gaps.add(name);
    return `[${lang === 'es' ? 'POR COMPLETAR' : 'TO COMPLETE'}: ${name}]`;
  });
  const t = doc[lang];
  const summary = t.summary.map(put), body = put(t.body);
  const hash = createHash('sha256').update(JSON.stringify([doc.slug, doc.version, lang, t.title, summary, body])).digest('hex');
  return { slug: doc.slug, kind: doc.kind, version: doc.version, lang, title: t.title, summary, body, hash, gaps: [...gaps], draft: !inForce(env) };
}

/** What the signed text is stored as: the short version first, then the whole one. */
const stored = (f: Filled) => `${f.summary.map((x) => `- ${x}`).join('\n')}\n\n${f.body}`;

/** Which documents concern somebody, and who signs each one. */
export function documentsFor(role: Role, band: AgeBand | null): { slug: string; signer: Signer }[] {
  if (role === 'admin') return ['school-agreement', 'dpa', 'privacy-staff', 'terms', 'ai'].map((slug) => ({ slug, signer: 'self' }));
  if (role === 'teacher') return ['privacy-staff', 'terms', 'ai'].map((slug) => ({ slug, signer: 'self' }));
  if (!band) return []; // First Treoo has to know who signs.
  const all = ['privacy-students', 'terms', 'ai', 'location'];
  return band === 'adult' ? all.map((slug) => ({ slug, signer: 'self' }))
    : [{ slug: 'privacy-children', signer: 'self' }, ...all.map((slug) => ({ slug, signer: 'guardian' as const }))];
}
/** One signature is enough for the whole school. */
const OF_SCHOOL = new Set(['school-agreement', 'dpa']);

export interface DocState {
  slug: string; kind: DocKind; version: string; title: Record<Lang, string>; signer: Signer;
  /** The signature that counts now. Null while it has to be signed, or signed again. */
  current: { id: string; decision: 'signed' | 'yes' | 'no'; name: string; at: Date; draft: boolean } | null;
}
type Row = typeof legalSignature.$inferSelect;

function stateOf(env: Env, need: { slug: string; signer: Signer }[], rows: Row[], userId: string): DocState[] {
  return need.map(({ slug, signer }) => {
    const doc = documentBySlug(slug)!;
    const last = rows.find((r) => r.document === slug && (OF_SCHOOL.has(slug) || r.userId === userId)
      && r.version === doc.version && (!r.draft || !inForce(env)) && (r.signer === signer || r.decision === 'no'));
    return {
      slug, kind: doc.kind, version: doc.version, title: { en: doc.en.title, es: doc.es.title }, signer,
      current: last ? { id: last.id, decision: last.decision, name: last.signerName, at: last.signedAt, draft: last.draft } : null,
    };
  });
}

/** Newest first. */
const signatures = (db: Reader, academyId: string, docs?: string[]) => db.select().from(legalSignature)
  .where(and(eq(legalSignature.academyId, academyId), docs ? inArray(legalSignature.document, docs) : undefined)).orderBy(desc(legalSignature.signedAt));

export const schoolOf = async (db: Reader, academyId: string): Promise<School | null> =>
  (await db.select().from(legalSchool).where(eq(legalSchool.academyId, academyId)))[0] ?? null;
export const ageOf = async (db: Reader, academyId: string, userId: string): Promise<AgeBand | null> =>
  (await db.select({ band: legalAge.band }).from(legalAge).where(and(eq(legalAge.academyId, academyId), eq(legalAge.userId, userId))))[0]?.band ?? null;

export const pending = (docs: DocState[]) => docs.filter((d) => d.kind !== 'consent' && !d.current);

export async function personState(db: Reader, env: Env, p: { academyId: string; userId: string; role: Role }) {
  const band = p.role === 'student' ? await ageOf(db, p.academyId, p.userId) : null;
  const own = await db.select().from(legalSignature)
    .where(and(eq(legalSignature.academyId, p.academyId), p.role === 'admin' ? undefined : eq(legalSignature.userId, p.userId))).orderBy(desc(legalSignature.signedAt));
  return { band, askAge: p.role === 'student' && !band, docs: stateOf(env, documentsFor(p.role, band), own, p.userId) };
}

/** Everybody in the school at once, for the administrator. */
export async function schoolState(db: Reader, env: Env, academyId: string, people: { id: string; role: Role }[]) {
  const rows = await signatures(db, academyId);
  const bands = new Map((await db.select().from(legalAge).where(eq(legalAge.academyId, academyId)).orderBy(asc(legalAge.userId))).map((a) => [a.userId, a.band]));
  return new Map(people.map((p) => {
    const band = p.role === 'student' ? bands.get(p.id) ?? null : null;
    return [p.id, { band, docs: stateOf(env, documentsFor(p.role, band), rows, p.id) }];
  }));
}

/** The school has given its details and signed its two agreements, so its people can be asked to sign theirs. */
export async function schoolReady(db: Reader, env: Env, academyId: string) {
  if (!await schoolOf(db, academyId)) return false;
  const rows = await signatures(db, academyId, [...OF_SCHOOL]);
  return stateOf(env, [...OF_SCHOOL].map((slug) => ({ slug, signer: 'self' })), rows, '').every((d) => d.current);
}

/** Whether somebody has to stop at the documents before using Treoo. */
export async function mustSign(db: Reader, env: Env, p: { email: string; academyId: string; userId: string; role: Role }) {
  if (!mustSignHere(env, p.email)) return false;
  const s = await personState(db, env, p);
  return s.askAge || pending(s.docs).length > 0 || !await schoolReady(db, env, p.academyId);
}

/**
 * Whether Treoo may read a student's location. A "no" always counts. Once the documents are in force nothing is read
 * without a "yes"; before that, and in practice schools, the tap on "I'm here" and the phone's own question decide.
 */
export async function locationAllowed(db: Reader, env: Env, p: { email: string; academyId: string; userId: string }) {
  const { docs } = await personState(db, env, { ...p, role: 'student' });
  const d = docs.find((x) => x.slug === 'location')?.current?.decision;
  return d ? d === 'yes' : !mustSignHere(env, p.email);
}

export interface NewSignature { document: string; lang: Lang; hash: string; decision: 'signed' | 'yes' | 'no'; name: string; relation?: string | null }

/** Records one signature of one document, together with the exact text that was on the screen. */
export async function sign(db: Pick<Db, 'select' | 'insert'>, env: Env, p: { academyId: string; userId: string; role: Role; signer: Signer }, s: NewSignature) {
  const band = p.role === 'student' ? await ageOf(db, p.academyId, p.userId) : null;
  const need = documentsFor(p.role, band).find((d) => d.slug === s.document);
  const doc = documentBySlug(s.document);
  // A child can always turn the location off, but only the parent can turn it on.
  const ownNo = s.document === 'location' && s.decision === 'no' && p.signer === 'self';
  if (!doc || !need || (need.signer !== p.signer && !ownNo)) throw badRequest(need?.signer === 'guardian' ? 'Your parent or guardian signs this document.' : 'This document is not for you to sign.');
  if ((doc.kind === 'consent') === (s.decision === 'signed')) throw badRequest('Choose an answer for this document.');
  const school = await schoolOf(db, p.academyId);
  if (OF_SCHOOL.has(s.document) && !school) throw conflict('Fill in your school’s details first.');
  const f = fill(env, doc, s.lang, school);
  if (f.hash !== s.hash) throw conflict('This document has just changed. Read it again before you sign.');
  await db.insert(legalText).values({ hash: f.hash, document: f.slug, version: f.version, lang: f.lang, title: f.title, body: stored(f) }).onConflictDoNothing();
  const [row] = await db.insert(legalSignature).values({
    academyId: p.academyId, userId: p.userId, document: f.slug, version: f.version, textHash: f.hash, decision: s.decision,
    signerName: s.name, signer: p.signer, relation: p.signer === 'guardian' ? s.relation ?? null : null, draft: f.draft,
  }).returning({ id: legalSignature.id });
  return { id: row!.id };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
function toHtml(body: string) {
  const out: string[] = [];
  let list = false;
  for (const line of body.split('\n')) {
    const item = line.startsWith('- ');
    if (item !== list) { out.push(item ? '<ul>' : '</ul>'); list = item; }
    if (item) out.push(`<li>${inline(line.slice(2))}</li>`);
    else if (line.startsWith('## ')) out.push(`<h2>${inline(line.slice(3))}</h2>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push('</ul>');
  return out.join('\n');
}

export interface CopyOf { signature: Row; text: typeof legalText.$inferSelect; person: string; school: string }

/** A page the signer can keep or print: the text exactly as signed, and who signed it, when and how. */
export function copyHtml({ signature: s, text: t, person, school }: CopyOf) {
  const es = t.lang === 'es';
  const say = es ? { signed: 'Leído y firmado', yes: 'Sí, doy mi consentimiento', no: 'No doy mi consentimiento' } : { signed: 'Read and signed', yes: 'Yes, I give my consent', no: 'I do not give my consent' };
  const agreed = documentBySlug(t.document)?.kind === 'agree';
  const rows: [string, string][] = [
    [es ? 'Respuesta' : 'Answer', s.decision === 'signed' && agreed ? (es ? 'Leído, aceptado y firmado' : 'Read, agreed and signed') : say[s.decision]],
    [es ? 'Firmado por' : 'Signed by', s.signerName + (s.relation ? ` (${s.relation})` : '')],
    [es ? 'Cuenta' : 'Account', person], [es ? 'Escuela' : 'School', school],
    [es ? 'Fecha y hora (UTC)' : 'Date and time (UTC)', s.signedAt.toISOString().replace('T', ' ').slice(0, 19)],
    [es ? 'Versión' : 'Version', t.version], [es ? 'Número de firma' : 'Signature number', s.id], [es ? 'Huella del texto (SHA-256)' : 'Fingerprint of the text (SHA-256)', t.hash],
  ];
  const draft = s.draft ? `<p class="draft">${es ? 'BORRADOR. Firmado como prueba: este documento aún no está en vigor.' : 'DRAFT. Signed as a test: this document is not in force yet.'}</p>` : '';
  return `<!doctype html><html lang="${t.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(t.title)}</title>
<style>body{font:16px/1.55 system-ui,sans-serif;max-width:720px;margin:0 auto;padding:24px;color:#1b2340}h1{font-size:1.6rem}h2{font-size:1.1rem;margin:1.6em 0 .3em}.draft{background:#fff7d1;padding:10px 14px;font-weight:700}table{border-collapse:collapse;width:100%;margin-top:2em}td{border-top:1px solid #d8dce6;padding:8px 8px 8px 0;vertical-align:top;overflow-wrap:anywhere}td:first-child{width:38%;font-weight:700}</style></head>
<body><h1>${esc(t.title)}</h1>${draft}${toHtml(t.body)}<table>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${esc(b)}</td></tr>`).join('')}</table></body></html>`;
}

export const publicList = (env: Env) => DOCUMENTS.map((d) => ({ slug: d.slug, kind: d.kind, version: d.version, draft: !inForce(env), title: { en: d.en.title, es: d.es.title } }));
