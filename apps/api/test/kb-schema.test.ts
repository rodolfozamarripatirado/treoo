import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';

const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://treoo:treoo@localhost:5432/treoo_test';
const { db, pool } = createDb(DB_URL);

/** HANDOFF MASTER v1.0 §7.2: 14 entities and their prefixes. */
const HANDOFF_TABLES: [table: string, prefix: string][] = [
  ['collocations', 'COL'],
  ['concepts', 'CON'],
  ['contexts', 'CTX'],
  ['error_patterns', 'ERR'],
  ['examples', 'EXM'],
  ['expressions', 'EXP'],
  ['grammar_rules', 'GRM'],
  ['learning_patterns', 'LRN'],
  ['rule_tenses', 'RTN'],
  ['senses', 'SEN'],
  ['structure_slots', 'SSL'],
  ['structures', 'STR'],
  ['tenses', 'TEN'],
  ['word_forms', 'WFM'],
];

beforeAll(async () => {
  await db.execute(sql`drop schema if exists kb cascade; drop schema if exists treoo cascade`);
  await runMigrations(DB_URL);
});
afterAll(async () => { await pool.end(); });

describe('kb schema (HANDOFF §7.2 confirmed scope)', () => {
  it('has exactly the 14 handoff tables and no link tables', async () => {
    const tables = await pool.query<{ table_name: string }>(
      `select table_name from information_schema.tables where table_schema = 'kb' and table_type = 'BASE TABLE' order by table_name`,
    );
    expect(tables.rows.map((r) => r.table_name)).toEqual(HANDOFF_TABLES.map(([t]) => t).sort());

    const linkTables = await pool.query<{ n: number }>(
      `select count(*)::int as n from information_schema.tables where table_schema = 'kb' and table_name in ('concept_contexts', 'expression_contexts', 'collocation_contexts')`,
    );
    expect(linkTables.rows[0]!.n).toBe(0);
  });

  it('has only the code column in every kb table', async () => {
    const columns = await pool.query<{ table_name: string; column_name: string; data_type: string; is_nullable: string }>(
      `select table_name, column_name, data_type, is_nullable from information_schema.columns where table_schema = 'kb' order by table_name, ordinal_position`,
    );
    expect(columns.rows).toHaveLength(HANDOFF_TABLES.length);
    for (const [table] of HANDOFF_TABLES) {
      const cols = columns.rows.filter((c) => c.table_name === table);
      expect(cols.map((c) => c.column_name), table).toEqual(['code']);
      expect(cols[0]!.data_type, table).toBe('text');
      expect(cols[0]!.is_nullable, table).toBe('NO');
    }

    const constraints = await pool.query<{ constraint_type: string; n: number }>(
      `select constraint_type, count(*)::int as n from information_schema.table_constraints where table_schema = 'kb' and constraint_type in ('FOREIGN KEY', 'PRIMARY KEY') group by constraint_type`,
    );
    const byType = Object.fromEntries(constraints.rows.map((r) => [r.constraint_type, r.n]));
    expect(byType['PRIMARY KEY']).toBe(HANDOFF_TABLES.length);
    expect(byType['FOREIGN KEY'] ?? 0).toBe(0);

    const triggers = await pool.query<{ n: number }>(
      `select count(*)::int as n from information_schema.triggers where trigger_schema = 'kb'`,
    );
    expect(triggers.rows[0]!.n).toBe(0);

    const studentData = await pool.query<{ n: number }>(
      `select count(*)::int as n from information_schema.columns where table_schema = 'kb' and column_name = 'academy_id'`,
    );
    expect(studentData.rows[0]!.n).toBe(0);
  });

  it('accepts the confirmed prefix and rejects invalid prefixes in every table', async () => {
    for (const [table, prefix] of HANDOFF_TABLES) {
      const valid = `${prefix}-TEST-1`;
      await pool.query(`insert into kb.${table} (code) values ($1)`, [valid]);
      const stored = await pool.query<{ code: string }>(`select code from kb.${table} where code = $1`, [valid]);
      expect(stored.rows[0]?.code, table).toBe(valid);
      await pool.query(`delete from kb.${table} where code = $1`, [valid]);

      for (const code of ['BAD-001', `${prefix.toLowerCase()}-001`, '', `${prefix}-`]) {
        let errorCode: string | undefined;
        try {
          await pool.query(`insert into kb.${table} (code) values ($1)`, [code]);
        } catch (err) {
          errorCode = (err as { code?: string }).code;
        }
        expect(errorCode, `${table} should reject ${JSON.stringify(code)}`).toBe('23514');
      }
    }
  });
});
