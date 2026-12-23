import { inflateRawSync } from 'node:zlib';

/**
 * Opens every file of a zip with a limit on the total, because a small zip can hide gigabytes and what it
 * declares about itself can be false. Throws when it is too large or not a plain zip.
 */
export function checkZip(buf: Buffer, maxBytes = 50 * 1024 * 1024): void {
  const bad = () => new Error('it is damaged or too large');
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > buf.length) throw bad();
  const size = buf.readUInt32LE(end + 12), start = buf.readUInt32LE(end + 16);
  // Any other layout (zip64, data before the zip) could be read differently by the library that opens it next.
  if (start + size !== end) throw bad();
  let left = maxBytes;
  for (let at = start; at < end;) {
    if (at + 46 > end || buf.readUInt32LE(at) !== 0x02014b50) throw bad();
    const method = buf.readUInt16LE(at + 10), packed = buf.readUInt32LE(at + 20), local = buf.readUInt32LE(at + 42);
    if (local + 30 > start || buf.readUInt32LE(local) !== 0x04034b50) throw bad();
    const from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    if (from + packed > start) throw bad();
    if (method === 8) {
      try { left -= inflateRawSync(buf.subarray(from, from + packed), { maxOutputLength: Math.max(1, left) }).length; } catch { throw bad(); }
    } else if (method === 0) left -= packed;
    else throw bad();
    if (left <= 0) throw bad();
    at += 46 + buf.readUInt16LE(at + 28) + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
}
