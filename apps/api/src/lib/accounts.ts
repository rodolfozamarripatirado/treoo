import { badRequest } from './errors.js';

/** Code of the trial school an address belongs to: "ana@<code>.try" or "maria@gmail.com.<code>.try". */
const trialCode = (email: string | undefined) => /[@.]([a-z0-9]{12})\.try$/i.exec(email ?? '')?.[1]?.toLowerCase() ?? null;

export const isTrial = (email: string) => trialCode(email) !== null;

/**
 * Address under which an administrator may add somebody. Anyone can run a trial school, so its people get an
 * address of that school: they never touch an account of another school, nor take the address of a real person
 * before that person arrives. Nobody else can name the accounts of a trial school.
 */
export function accountEmail(adminEmail: string, email: string): string {
  const own = trialCode(adminEmail), named = trialCode(email);
  if (own && named === own) return email;
  if (/\.try$/i.test(email)) throw badRequest('That email cannot be used here.');
  return own ? `${email}.${own}.try` : email;
}
