import { readFileSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import yauzl from 'yauzl';
import { StudyError } from './csv.mjs';

export const MAX_ARCHIVE_BYTES = 1024 * 1024 * 1024;
export const experimentDays = JSON.parse(readFileSync(new URL('../shared/experiment-days.json', import.meta.url), 'utf8'));
export function validateArchiveDetails(body) {
  const { day, original_name, size } = body;
  if (!experimentDays.some(d => d.key === day)) throw new StudyError('Choose one of the scheduled offline or online experiment sessions.');
  if (typeof original_name !== 'string' || original_name.length > 160 || /[\x00-\x1f\x7f/\\]/u.test(original_name) || !original_name.toLowerCase().endsWith('.zip')) throw new StudyError('Choose a ZIP filename without a path, up to 160 characters.');
  if (!Number.isSafeInteger(size) || size < 22 || size > MAX_ARCHIVE_BYTES) throw new StudyError('ZIP files must be non-empty and at most 1 GB.');
  return { day, original_name, size };
}

// Read only bounded ZIP metadata ranges; never download/extract the scientific contents.
export async function validateStoredZip(readRange, size) {
  if ((await readRange(0, 4)).readUInt32LE(0) !== 0x04034b50) throw new StudyError('The uploaded file is not a valid, non-empty ZIP.');
  let metadataBytes = 0;
  class RangeReader extends yauzl.RandomAccessReader {
    _readStreamForRange(start, end) {
      const stream = new PassThrough();
      metadataBytes += end - start;
      if (metadataBytes > 16 * 1024 * 1024) { queueMicrotask(() => stream.destroy(new Error('ZIP metadata is too large.'))); return stream; }
      Promise.resolve(readRange(start, end)).then(bytes => stream.end(bytes), error => stream.destroy(error));
      return stream;
    }
    _close(callback) { callback(null); }
  }
  let zip; let files = 0;
  const seen = new Set();
  try {
    zip = await yauzl.fromRandomAccessReaderPromise(new RangeReader(), size, { strictFileNames: true, validateEntrySizes: true });
    if (zip.entryCount > 5000) throw new StudyError('A ZIP can contain at most 5,000 entries.');
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      if (!name || name.length > 512 || /[\x00-\x1f\x7f\\:]/u.test(name) || name.startsWith('/') || name.split('/').some(part => part === '..' || part === '.')) throw new StudyError('ZIP entry paths must stay inside the archive.');
      if (seen.has(name.toLowerCase())) throw new StudyError('ZIP entries must have unique paths.');
      seen.add(name.toLowerCase());
      const kind = (entry.externalFileAttributes >>> 16) & 0xf000;
      if (kind && ![0x8000, 0x4000].includes(kind)) throw new StudyError('ZIP archives cannot contain symbolic links or special files.');
      if (entry.isEncrypted() || ![0, 8].includes(entry.compressionMethod)) throw new StudyError('Use an unencrypted ZIP with standard store or deflate compression.');
      if (!Number.isSafeInteger(entry.uncompressedSize) || entry.uncompressedSize < 0) throw new StudyError('Invalid ZIP entry size.');
      if (!name.endsWith('/')) files++;
    }
    if (!files) throw new StudyError('The ZIP must contain at least one file.');
  } catch (error) {
    if (error instanceof StudyError) throw error;
    throw new StudyError('The ZIP structure could not be validated. Create a complete, unencrypted ZIP and retry.');
  } finally { zip?.close(); }
  return { entry_count: files };
}
