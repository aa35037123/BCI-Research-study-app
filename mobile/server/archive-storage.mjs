import { S3Client, PutObjectCommand, CopyObjectCommand, HeadObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { validateArchiveDetails, validateStoredZip } from './archives.mjs';
import { StudyError } from './csv.mjs';

let s3;
function storage() {
  if (!process.env.BUCKET_NAME || !process.env.BUCKET_REGION) throw new StudyError('Experiment storage is not connected yet.', 503);
  return s3 ??= new S3Client({ region: process.env.BUCKET_REGION, requestChecksumCalculation: 'WHEN_REQUIRED', maxAttempts: 2, requestHandler: { connectionTimeout: 3000, requestTimeout: 20000 } });
}
const publicColumns = 'id,day,original_name,file_type,size,entry_count,etag,created_at';
const destination = session => session.object_key.replace(/^staging\//, 'experiments/');
export function archiveStorage(db, checked) {
  const Bucket = process.env.BUCKET_NAME;
  const existingReceipt = async (owner, id) => checked(await db.from('study_experiment_archives').select(publicColumns).eq('upload_session_id', id).eq('owner_id', owner).maybeSingle());
  async function removeTemporary(Key) {
    // Versioned staging copies are private and expire through the bucket lifecycle.
    await storage().send(new DeleteObjectCommand({ Bucket, Key }));
  }
  async function start(owner, body) {
    const details = validateArchiveDetails(body);
    const session = checked(await db.rpc('study_begin_archive', { p_owner: owner, p_body: details }));
    const url = await getSignedUrl(storage(), new PutObjectCommand({ Bucket, Key: session.object_key, ContentLength: details.size, ContentType: 'application/zip', ServerSideEncryption: 'AES256', Metadata: { upload_session: session.id } }), { expiresIn: 3600, signableHeaders: new Set(['content-length']) });
    return { session_id: session.id, url };
  }
  async function complete(owner, id) {
    const existing = await existingReceipt(owner, id);
    if (existing) return existing;
    const session = checked(await db.rpc('study_claim_archive', { p_owner: owner, p_session: id }));
    const Key = destination(session); let copied = false;
    try {
      const client = storage();
      let head;
      try { head = await client.send(new HeadObjectCommand({ Bucket, Key: session.object_key })); }
      catch (error) { if (['NotFound', 'NoSuchKey'].includes(error.name) || error.$metadata?.httpStatusCode === 404) throw new StudyError('The ZIP transfer is incomplete. Retry the upload.'); throw error; }
      if (head.ContentLength !== session.size || head.Metadata?.upload_session !== session.id) throw new StudyError('The uploaded file does not match this upload.');
      // Bounded range reads use the same ETag, preventing a staged overwrite during validation.
      const cache = new Map(); let fetched = 0;
      const readRange = async (start, end) => {
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end > session.size) throw new StudyError('Invalid ZIP offsets.');
        const buffers = []; const pageBytes = 1024 * 1024;
        for (let page = Math.floor(start / pageBytes); page <= Math.floor((end - 1) / pageBytes); page++) {
          if (!cache.has(page)) {
            const from = page * pageBytes, to = Math.min(session.size, from + pageBytes);
            fetched += to - from;
            if (fetched > 24 * pageBytes) throw new StudyError('The ZIP metadata is too large to validate.');
            cache.set(page, client.send(new GetObjectCommand({ Bucket, Key: session.object_key, IfMatch: head.ETag, Range: `bytes=${from}-${to - 1}` })).then(async result => Buffer.from(await result.Body.transformToByteArray())));
          }
          const bytes = await cache.get(page);
          buffers.push(bytes.subarray(Math.max(0, start - page * pageBytes), Math.min(bytes.length, end - page * pageBytes)));
        }
        return Buffer.concat(buffers);
      };
      const validated = await validateStoredZip(readRange, session.size);
      // Only this server can write final keys. Reusing a staging URL cannot change a receipt's file.
      const object = await client.send(new CopyObjectCommand({ Bucket, Key, CopySource: `${Bucket}/${session.object_key}`, CopySourceIfMatch: head.ETag, ServerSideEncryption: 'AES256', MetadataDirective: 'COPY' }));
      copied = true;
      const archive = checked(await db.rpc('study_finish_archive', { p_owner: owner, p_session: id, p_version: object.VersionId || null, p_etag: object.CopyObjectResult?.ETag || head.ETag, p_entries: validated.entry_count }));
      await removeTemporary(session.object_key).catch(error => console.error('Temporary ZIP cleanup deferred to lifecycle', { code: error.name }));
      return archive;
    } catch (error) {
      // A lost database response can follow a committed receipt. Reconcile before deleting its file.
      let receipt;
      try { receipt = await existingReceipt(owner, id); }
      catch { throw new StudyError('The upload receipt could not be checked. Refresh your uploads before retrying.', 503); }
      if (receipt) return receipt;
      if (copied) await removeTemporary(Key).catch(e => console.error('Rejected ZIP cleanup deferred to lifecycle', { code: e.name }));
      await removeTemporary(session.object_key).catch(e => console.error('Temporary ZIP cleanup deferred to lifecycle', { code: e.name }));
      await db.from('study_experiment_upload_sessions').update({ state: 'failed' }).eq('id', id).eq('owner_id', owner).eq('state', 'completing');
      throw error;
    }
  }
  async function cancel(owner, id) {
    const session = checked(await db.from('study_experiment_upload_sessions').update({ state: 'cancelled' }).eq('id', id).eq('owner_id', owner).eq('state', 'pending').select('object_key').maybeSingle());
    if (session) await removeTemporary(session.object_key);
    return { detail: 'Upload cancelled. Completed receipts are unchanged.' };
  }
  async function download(owner, id, researcher) {
    let query = db.from('study_experiment_archives').select('object_key,original_name').eq('id', id);
    if (!researcher) query = query.eq('owner_id', owner);
    const archive = checked(await query.maybeSingle());
    if (!archive) throw new StudyError('Upload not found.', 404);
    const url = await getSignedUrl(storage(), new GetObjectCommand({ Bucket, Key: archive.object_key, ResponseContentType: 'application/octet-stream', ResponseCacheControl: 'private, no-store', ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(archive.original_name)}` }), { expiresIn: 300 });
    return { url };
  }
  return { start, complete, cancel, download };
}
