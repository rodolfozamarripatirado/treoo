import { parentPort, workerData } from 'node:worker_threads';

/** Runs in its own thread (see documents.ts). It imports only packages, so it also starts straight from TypeScript. */
const { buf, kind } = workerData as { buf: Uint8Array; kind: 'pdf' | 'docx' | 'doc' };

const read = async (): Promise<string> => {
  if (kind === 'pdf') {
    const { extractText, getDocumentProxy } = await import('unpdf');
    return (await extractText(await getDocumentProxy(new Uint8Array(buf)), { mergePages: true })).text;
  }
  if (kind === 'docx') {
    const { default: mammoth } = await import('mammoth');
    return (await mammoth.extractRawText({ buffer: Buffer.from(buf) })).value;
  }
  const { default: WordExtractor } = await import('word-extractor');
  return (await new WordExtractor().extract(Buffer.from(buf))).getBody();
};

try { parentPort!.postMessage({ text: await read() }); }
catch (e) { parentPort!.postMessage({ error: (e as Error).message }); }
