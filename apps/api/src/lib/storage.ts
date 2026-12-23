import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, statfs, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from './errors.js';

export type ImageExt = 'png' | 'jpg' | 'webp';
export type DocumentExt = 'pdf' | 'docx' | 'doc' | 'md' | 'txt';
export type FileExt = ImageExt | DocumentExt;

const MIN_FREE_BYTES = 1024 ** 3;

/** Files live outside the image in a persistent volume, partitioned by academy, named by UUID. */
export class Storage {
  constructor(private root: string) {}

  private resolve(key: string) {
    if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(png|jpg|webp|txt|pdf|doc|docx|md)$/.test(key)) throw new Error('Invalid storage key');
    return path.join(this.root, key);
  }

  private async used(academyId: string) {
    const dir = path.join(this.root, academyId);
    const names = await readdir(dir).catch(() => [] as string[]);
    return (await Promise.all(names.map((n) => stat(path.join(dir, n)).then((x) => x.size, () => 0)))).reduce((a, b) => a + b, 0);
  }

  /** `limitMb` is all the space the academy may use. The server also keeps some disk free for everything else on it. */
  async save(academyId: string, data: Buffer, ext: FileExt, limitMb: number): Promise<string> {
    const key = `${academyId}/${randomUUID()}.${ext}`;
    const full = this.resolve(key);
    if (await this.used(academyId) + data.length > limitMb * 1024 * 1024) throw new HttpError(413, 'school_full', 'Your school has used all its space for files.');
    await mkdir(path.dirname(full), { recursive: true });
    const disk = await statfs(this.root);
    if (disk.bavail * disk.bsize < MIN_FREE_BYTES + data.length) throw new HttpError(507, 'disk_full', 'There is no space for more files right now.');
    await writeFile(full, data, { flag: 'wx' });
    return key;
  }

  /** For a file nothing points at any more. */
  async remove(key: string) { await rm(this.resolve(key), { force: true }); }
  /** Callers must have already checked that key belongs to the caller's academy. */
  read(key: string) { return readFile(this.resolve(key)); }
  stream(key: string) { return createReadStream(this.resolve(key)); }
  async exists(key: string) { try { await stat(this.resolve(key)); return true; } catch { return false; } }
}

/** Detects image type from magic bytes rather than trusting the client's MIME type. */
export function sniffImage(buf: Buffer): { ext: ImageExt; mime: string } | null {
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', mime: 'image/png' };
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  return null;
}

export type SniffedDocument = { kind: 'pdf' | 'docx' | 'doc' | 'md'; ext: DocumentExt; mime: string };

/**
 * Detects a PDF, Word (.docx / .doc) or Markdown / plain text file from its magic bytes and name.
 * The client MIME type is never trusted.
 */
export function sniffDocument(buf: Buffer, filename: string): SniffedDocument | null {
  const name = filename.toLowerCase();
  if (buf.length > 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { kind: 'pdf', ext: 'pdf', mime: 'application/pdf' };
  }
  if (name.endsWith('.docx') && buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    return { kind: 'docx', ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  }
  const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  if (name.endsWith('.doc') && buf.length > 8 && buf.subarray(0, 8).equals(ole)) {
    return { kind: 'doc', ext: 'doc', mime: 'application/msword' };
  }
  if (name.endsWith('.md') || name.endsWith('.markdown')) {
    return { kind: 'md', ext: 'md', mime: 'text/markdown' };
  }
  if (name.endsWith('.txt')) {
    return { kind: 'md', ext: 'txt', mime: 'text/plain' };
  }
  return null;
}
