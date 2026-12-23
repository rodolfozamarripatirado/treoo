import { z } from 'zod';

/** Docker Compose passes unset variables as empty strings. */
const optional = z.string().optional().transform((v) => v?.trim() || undefined);

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().url().default('postgres://treoo:treoo@localhost:5432/treoo'),
  UPLOAD_DIR: z.string().default('./data/uploads'),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(10),
  LOGIN_RATE_LIMIT: z.coerce.number().int().positive().default(10),
  /** Space for the files of one school. A trial school gets less, because anyone can open one. */
  SCHOOL_MB: z.coerce.number().positive().default(2000),
  TRIAL_SCHOOL_MB: z.coerce.number().positive().default(60),
  /** Questions to a real AI per day: for one person and for the whole installation. */
  AI_DAILY_PERSON: z.coerce.number().int().positive().default(300),
  AI_DAILY_TOTAL: z.coerce.number().int().positive().default(3000),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(12),
  COOKIE_SECURE: z.enum(['true', 'false', 'auto']).default('auto'),
  /** Lets anyone who can open the app try it in a private copy of the demo school, without an account. */
  DEMO_TRY: z.enum(['true', 'false']).default('false'),
  /** Practice schools one connection may open in a day. */
  TRY_DAILY: z.coerce.number().int().positive().default(30),
  WEB_DIST: z.string().optional(),
  /** manual = no AI, mock = labelled simulated output, ollama/openrouter = one provider, api = main provider with a backup */
  AI_MODE: z.enum(['manual', 'mock', 'ollama', 'openrouter', 'api']).default('mock'),
  /** AI_MODE=api. Provider: openrouter, openai, anthropic, gemini, groq, mistral, deepseek or custom (needs the base URL). */
  AI_PRIMARY_PROVIDER: optional, AI_PRIMARY_API_KEY: optional, AI_PRIMARY_MODEL: optional, AI_PRIMARY_VISION_MODEL: optional, AI_PRIMARY_BASE_URL: optional,
  AI_BACKUP_PROVIDER: optional, AI_BACKUP_API_KEY: optional, AI_BACKUP_MODEL: optional, AI_BACKUP_VISION_MODEL: optional, AI_BACKUP_BASE_URL: optional,
  /** How long to wait for one provider: long work (a class, exercises, a photo) and short answers. */
  AI_TIMEOUT_MS: z.coerce.number().positive().default(60_000),
  AI_QUICK_TIMEOUT_MS: z.coerce.number().positive().default(20_000),
  OLLAMA_URL: z.string().url().default('http://localhost:11434'),
  OLLAMA_TEXT_MODEL: z.string().default('qwen3:8b'),
  OLLAMA_VISION_MODEL: z.string().default('qwen3-vl:4b-instruct'),
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_BASE_URL: z.string().url().default('https://openrouter.ai/api/v1'),
  OPENROUTER_TEXT_MODEL: z.string().default('qwen/qwen3-vl-30b-a3b-instruct'),
  OPENROUTER_VISION_MODEL: z.string().default('qwen/qwen3-vl-30b-a3b-instruct'),
  /** Public URL of the app, sent to OpenRouter as HTTP-Referer for attribution (optional). */
  APP_URL: z.string().optional(),
  /** Who runs Treoo, as the legal documents name them. Without a value the documents show a marked gap. */
  LEGAL_NAME: optional, LEGAL_ADDRESS: optional, LEGAL_NUMBER: optional, LEGAL_EMAIL: optional,
  /** Country and region of the server, how long backups are kept, and whose law applies. */
  LEGAL_HOSTING: optional, LEGAL_BACKUPS: optional, LEGAL_LAW: optional,
  /** Terms agreed with the schools: price and length, limit of liability, notice to end. */
  LEGAL_PRICE: optional, LEGAL_LIABILITY: optional, LEGAL_NOTICE: optional,
  /** true only after a lawyer has reviewed the documents. Then real people must sign before they use Treoo. */
  LEGAL_IN_FORCE: z.enum(['true', 'false']).default('false').catch('false'),
  OLLAMA_TIMEOUT_MS: z.coerce.number().positive().default(180_000),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(overrides: Partial<Record<keyof Env, string>> = {}): Env {
  return EnvSchema.parse({ ...process.env, ...overrides });
}
