import { Worker } from 'node:worker_threads';
import { checkZip } from './zip.js';

/** Teachable files a teacher can upload besides a photo or pasted text. */
export type DocumentKind = 'pdf' | 'docx' | 'doc' | 'md';

/** Same cap as pasted text; longer extractions are cut and the teacher can edit the result. */
export const MAX_MATERIAL_TEXT = 50_000;

/** The file was recognised, but it has no text we can read (for example a scanned PDF). */
export class EmptyDocumentError extends Error {}

const WORKER = new URL(`./document-worker${import.meta.url.endsWith('.ts') ? '.ts' : '.js'}`, import.meta.url);
/** Files read at the same time, and files that may wait for their turn. */
const AT_ONCE = 2, MAX_WAITING = 20;
const MAX_MEMORY = 700 * 1024 * 1024;
let running = 0;
const waiting: (() => void)[] = [];

/**
 * Reads a file in its own thread, so one that is slow or huge on purpose is stopped without holding up anybody else.
 * What a file unpacks can live outside the memory Node limits per thread, so the growth of the process is watched too.
 */
export async function readApart(buf: Buffer, kind: Exclude<DocumentKind, 'md'>, limitMs = 15_000): Promise<string> {
  if (running >= AT_ONCE) {
    if (waiting.length >= MAX_WAITING) throw new Error('too many files are being read, try again in a minute');
    await new Promise<void>((go) => waiting.push(go));
  } else running++;
  const before = process.memoryUsage.rss();
  const worker = new Worker(WORKER, { workerData: { buf, kind }, resourceLimits: { maxOldGenerationSizeMb: 256 }, stdout: true, stderr: true });
  let timer: NodeJS.Timeout | undefined, watch: NodeJS.Timeout | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('it takes too long to open')), limitMs);
      watch = setInterval(() => { if (process.memoryUsage.rss() - before > MAX_MEMORY) reject(new Error('it is too large once opened')); }, 100);
      worker.once('message', (m: { text?: string; error?: string }) => m.text === undefined ? reject(new Error(m.error)) : resolve(m.text));
      worker.once('error', reject);
      worker.once('exit', () => reject(new Error('it could not be opened')));
    });
  } finally {
    clearTimeout(timer); clearInterval(watch);
    await worker.terminate();
    // The place passes straight to the next file, if one is waiting.
    const next = waiting.shift();
    if (next) next(); else running--;
  }
}

/** Even spaces between lines, reading only as much as could end up in the material. */
export function tidy(raw: string): string {
  return raw.slice(0, MAX_MATERIAL_TEXT * 20)
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    .split('\n').map((line) => line.trimEnd()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Reads the text of an uploaded PDF, Word or Markdown file on the server.
 * The original file is never changed. Scanned PDFs have no text layer: the teacher
 * gets a clear message and can upload a photo of each page or paste the text.
 */
export async function extractDocumentText(buf: Buffer, kind: DocumentKind): Promise<string> {
  let raw: string;
  try {
    if (kind === 'md') {
      raw = buf.toString('utf8').replace(/^\uFEFF/, '');
    } else {
      if (kind === 'docx') checkZip(buf);
      raw = await readApart(buf, kind);
    }
  } catch (e) {
    throw new EmptyDocumentError(`The file could not be read (${(e as Error).message}). Upload a photo of the page or paste the text.`);
  }
  const text = tidy(raw);
  if (!text) {
    throw new EmptyDocumentError(
      kind === 'pdf'
        ? 'This PDF has no text layer (it looks scanned). Upload a photo of each page or paste the text.'
        : 'No readable text was found in this file. Upload a photo of the page or paste the text.',
    );
  }
  return text.slice(0, MAX_MATERIAL_TEXT);
}
