import { sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';

/** Removes records that only served for a while: old sessions, retried requests, unanswered invitations and AI counts. */
export async function cleanUp(db: Db) {
  await db.execute(sql`delete from treoo.auth_session where expires_at < now() - interval '30 days'`);
  await db.execute(sql`delete from treoo.mutation_dedup where created_at < now() - interval '7 days'`);
  await db.execute(sql`delete from treoo.invitation where expires_at < now() - interval '30 days'`);
  await db.execute(sql`delete from treoo.ai_usage where day < (now() at time zone 'utc')::date - 30`);
}
