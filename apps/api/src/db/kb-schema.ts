import { sql } from 'drizzle-orm';
import { check, pgSchema, text } from 'drizzle-orm/pg-core';

/**
 * Knowledge Base (master English-learning content). Schema `kb` lives in the same
 * PostgreSQL 16 database as the Treoo app schema (`treoo`) and uses the same
 * Drizzle migrations. It is content only: no academy_id and no student data
 * (DEC-006). The app schema never references `kb` tables with foreign keys.
 *
 * Scope: confirmed by HANDOFF MASTER v1.0 §7.2 only. It lists 14 entities, their
 * prefixes and their purpose. This schema keeps just the prefixed code of each
 * entity. Columns, relations, link tables and validation fields are NOT defined
 * by the handoff or by the data dictionary yet. They are an explicit proposal in
 * docs/KNOWLEDGE-BASE.md, not an obligation. Reconcile them with migration 0005
 * when the dictionary and CSV files arrive.
 */
export const kb = pgSchema('kb');

/** Prefix + at least one character (underscore matches exactly one character). */
const codePrefix = (prefix: string) => sql.raw(`code LIKE '${prefix}-_%'`);

// 1. KB_Concepts (CON) — conceptos lingüísticos
export const concepts = kb.table('concepts', {
  code: text('code').primaryKey(),
}, (t) => [check('concepts_code_prefix', codePrefix('CON'))]);

// 2. KB_Senses (SEN) — sentidos y usos
export const senses = kb.table('senses', {
  code: text('code').primaryKey(),
}, (t) => [check('senses_code_prefix', codePrefix('SEN'))]);

// 3. KB_GrammarRules (GRM) — reglas gramaticales
export const grammarRules = kb.table('grammar_rules', {
  code: text('code').primaryKey(),
}, (t) => [check('grammar_rules_code_prefix', codePrefix('GRM'))]);

// 4. KB_Tenses (TEN) — tiempos verbales
export const tenses = kb.table('tenses', {
  code: text('code').primaryKey(),
}, (t) => [check('tenses_code_prefix', codePrefix('TEN'))]);

// 5. KB_RuleTenses (RTN) — aplicabilidad de reglas por tiempo verbal
export const ruleTenses = kb.table('rule_tenses', {
  code: text('code').primaryKey(),
}, (t) => [check('rule_tenses_code_prefix', codePrefix('RTN'))]);

// 6. KB_Structures (STR) — estructuras lingüísticas
export const structures = kb.table('structures', {
  code: text('code').primaryKey(),
}, (t) => [check('structures_code_prefix', codePrefix('STR'))]);

// 7. KB_StructureSlots (SSL) — componentes de estructuras
export const structureSlots = kb.table('structure_slots', {
  code: text('code').primaryKey(),
}, (t) => [check('structure_slots_code_prefix', codePrefix('SSL'))]);

// 8. KB_WordForms (WFM) — formas de palabras
export const wordForms = kb.table('word_forms', {
  code: text('code').primaryKey(),
}, (t) => [check('word_forms_code_prefix', codePrefix('WFM'))]);

// 9. KB_Expressions (EXP) — expresiones lingüísticas
export const expressions = kb.table('expressions', {
  code: text('code').primaryKey(),
}, (t) => [check('expressions_code_prefix', codePrefix('EXP'))]);

// 10. KB_Collocations (COL) — colocaciones
export const collocations = kb.table('collocations', {
  code: text('code').primaryKey(),
}, (t) => [check('collocations_code_prefix', codePrefix('COL'))]);

// 11. KB_Contexts (CTX) — contextos de uso
export const contexts = kb.table('contexts', {
  code: text('code').primaryKey(),
}, (t) => [check('contexts_code_prefix', codePrefix('CTX'))]);

// 12. KB_Examples (EXM) — ejemplos lingüísticos
export const examples = kb.table('examples', {
  code: text('code').primaryKey(),
}, (t) => [check('examples_code_prefix', codePrefix('EXM'))]);

// 13. KB_ErrorPatterns (ERR) — patrones de error
export const errorPatterns = kb.table('error_patterns', {
  code: text('code').primaryKey(),
}, (t) => [check('error_patterns_code_prefix', codePrefix('ERR'))]);

// 14. KB_LearningPatterns (LRN) — patrones de aprendizaje
export const learningPatterns = kb.table('learning_patterns', {
  code: text('code').primaryKey(),
}, (t) => [check('learning_patterns_code_prefix', codePrefix('LRN'))]);
