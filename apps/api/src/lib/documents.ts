import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import WordExtractor from 'word-extractor';
import { checkZip } from './zip.js';

/** Teachable files a teacher can upload besides a photo or pasted text. */
export type DocumentKind = 'pdf' | 'docx' | 'doc' | 'md';

/** Same cap as pasted text; longer extractions are cut and the teacher can edit the result. */
export const MAX_MATERIAL_TEXT = 50_000;

/** The file was recognised, but it has no text we can read (for example a scanned PDF). */
export class EmptyDocumentError extends Error {}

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
    } else if (kind === 'pdf') {
      const pdf = await getDocumentProxy(new Uint8Array(buf));
      const result = await extractText(pdf, { mergePages: true });
      raw = result.text;
    } else if (kind === 'docx') {
      checkZip(buf);
      raw = (await mammoth.extractRawText({ buffer: buf })).value;
    } else {
      raw = (await new WordExtractor().extract(buf)).getBody();
    }
  } catch (e) {
    throw new EmptyDocumentError(`The file could not be read (${(e as Error).message}). Upload a photo of the page or paste the text.`);
  }
  const text = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\u0000/g, '')
    .trim();
  if (!text) {
    throw new EmptyDocumentError(
      kind === 'pdf'
        ? 'This PDF has no text layer (it looks scanned). Upload a photo of each page or paste the text.'
        : 'No readable text was found in this file. Upload a photo of the page or paste the text.',
    );
  }
  return text.slice(0, MAX_MATERIAL_TEXT);
}
