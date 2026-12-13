// Explicitly authorized disposable preview users; cleanup touches only this run's rows/objects.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { createClient } from '@aws-amplifygen3/backend-client-js';
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server';
import { fromIni } from '@aws-sdk/credential-providers';
import { S3Client, ListObjectVersionsCommand, DeleteObjectCommand, ListMultipartUploadsCommand, AbortMultipartUploadCommand, HeadObjectCommand, GetBucketLifecycleConfigurationCommand } from '@aws-sdk/client-s3';
import { chromium, expect } from '@playwright/test';
import { makeZip } from '../server/zip-fixture.mjs';

if (!process.argv.includes('--approved-test-users')) throw new Error('Requires approval for temporary preview users and cleanup.');
const flags = ['--region', 'us-east-2', '--profile', 'motor-study-demo', '--output', 'json'];
const cli = (...args) => JSON.parse(execFileSync('/home/aa35037123/.local/bin/aws', [...args, ...flags], { encoding: 'utf8' }));
assert.equal(cli('sts', 'get-caller-identity').Account, '336064787891');
const info = cli('amplifygen3', 'backend', 'info', '--app', 'motor-study-amplify-preview', '--env', 'preview');
const site = cli('amplifygen3', 'env', 'get', '--app', 'motor-study-amplify-preview', '--env', 'preview').Url;
const schedule = JSON.parse(readFileSync(new URL('../shared/experiment-days.json', import.meta.url), 'utf8'));
const Bucket = 'motor-study-zips-336064787891-us-east-2-an';
process.env.AWS_REGION = 'us-east-2';
const credentials = fromIni({ profile: 'motor-study-demo' });
const db = createClient(info.BackendUrl, { awsCredentialsProvider: credentials });
const admin = createServerAdmin({ baseUrl: info.BackendUrl + '/auth', awsCredentialsProvider: credentials });
const s3 = new S3Client({ region: 'us-east-2', credentials });
const created = [], nonce = randomBytes(4).toString('hex').toUpperCase(), password = randomBytes(24).toString('base64url');
let browser;
const fixtureDir = mkdtempSync(join(tmpdir(), 'motor-study-zip-check-'));
function checked(result) { if (result.error) throw new Error(`Backend test error: ${result.error.code}`); return result.data; }
async function makeUser(suffix, researcher = false) {
  const participantId = `${researcher ? 'RESEARCH' : 'DEMO'}-ZIP-${nonce}-${suffix}`;
  const email = participantId.toLowerCase() + '@participants.invalid';
  const user = checked(await admin.createUser({ email, password, name: 'Disposable synthetic ZIP test' }));
  const id = (user.user || user).id; assert.ok(id); created.push({ id, email });
  checked(await db.from(researcher ? 'study_researchers' : 'study_participants').insert(researcher ? { owner_id: id } : { owner_id: id, participant_id: participantId }));
  const client = createClient(info.BackendUrl, info.PublishableKey, { auth: { authMode: 'token', sessionStore: 'memory' } });
  checked(await client.auth.signIn.email({ email, password }));
  return { id, participantId, client };
}
async function api(user, path, body, expected = 200, method = body ? 'POST' : 'GET') {
  const session = user ? checked(await user.client.auth.getSession()).session : undefined;
  const response = await fetch(site + path, { method, headers: { ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert.equal(response.status, expected, `${method} ${path}`);
  return response.json();
}
async function start(user, day, bytes, name = 'fictional-experiment.zip', expected = 201) {
  return api(user, '/api/me/experiment-archives/', { day, original_name: name, size: bytes.length }, expected);
}
async function transfer(upload, bytes) {
  const response = await fetch(upload.url, { method: 'PUT', headers: { 'Content-Type': 'application/zip', 'x-amz-server-side-encryption': 'AES256' }, body: bytes });
  assert.equal(response.status, 200, 'direct private ZIP transfer');
}
const finish = (user, upload, expected = 201) => api(user, `/api/me/experiment-archives/${upload.session_id}/complete/`, {}, expected);
async function login(page, user) {
  await page.goto(site);
  await page.getByRole('textbox', { name: 'Participant ID', exact: true }).fill(user.participantId);
  await page.getByLabel('Access code', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Enter my study space', exact: true }).click();
  await expect(page.getByText('Your progress, in focus.', { exact: true })).toBeVisible({ timeout: 30000 });
}
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
try {
  const [a, b, researcher] = [await makeUser('A'), await makeUser('B'), await makeUser('R', true)];
  const small = makeZip(), big = makeZip([{ name: 'experiment/fictional-data.bin', content: Buffer.alloc(52 * 1024 * 1024, 7), store: true }]);
  await api(null, '/api/me/experiment-archives/', { day: 'offline_day1', original_name: 'demo.zip', size: small.length }, 401);
  await start(a, 'offline_day1', small, 'demo.zip', 403);
  for (const user of [a, b]) await api(user, '/api/me/consent/', { agree: true });
  await start(a, 'all_days', small, 'demo.zip', 400);
  await start(a, 'offline_day1', small, 'demo.csv', 400);
  await api(a, '/api/me/experiment-archives/', { day: 'offline_day1', original_name: 'demo.zip', size: 1073741825 }, 400);
  assert.ok((await a.client.rpc('study_dashboard_v4', { p_owner: b.id })).error);
  assert.ok((await a.client.rpc('study_begin_archive', { p_owner: b.id, p_body: {} })).error);
  assert.ok((await a.client.from('study_experiment_archives').insert({ owner_id: a.id })).error);
  console.log('PASS: authentication, consent, day/type/size validation, service-only actions and browser write denial.');

  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/opt/google/chrome/chrome' });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await login(page, a);
  await page.getByRole('tab', { name: 'My results', exact: true }).click();
  const bar = page.getByRole('progressbar', { name: 'Experiment upload completion', exact: true });
  await expect(bar).toHaveAttribute('aria-valuenow', '0');
  await page.getByRole('button', { name: 'Upload ZIP for Offline session 1', exact: true }).click();
  await expect(page.getByText('10/19 Mon · 10:00–12:00 · Central Time (CT)', { exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose ZIP file', exact: true }).click();
  const bigPath = join(fixtureDir, 'fictional-52mb.zip'); writeFileSync(bigPath, big);
  await (await chooser).setFiles(bigPath);
  const confirmation = page.waitForResponse(r => /\/complete\/?$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST', { timeout: 90000 });
  await page.getByRole('button', { name: 'Upload ZIP', exact: true }).click();
  await expect(page.getByRole('progressbar', { name: 'ZIP transfer', exact: true })).toBeVisible();
  assert.equal((await confirmation).status(), 201, 'private ZIP finalization');
  await expect(bar).toHaveAttribute('aria-valuenow', '1', { timeout: 30000 });
  await expect(page.getByText('1 of 10 experiment sessions uploaded', { exact: true })).toBeVisible();
  await expect(page.getByText(/balanced accuracy/i)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Close dialog', exact: true })).toBeHidden();
  await page.screenshot({ path: '/tmp/motor-zip-tracker-phone-1of10.png', fullPage: true });
  let dashboard = await api(a, '/api/me/');
  const receipt = dashboard.experiment_archives[0];
  assert.deepEqual(dashboard.experiment_schedule, schedule);
  assert.equal(receipt.size, big.length); assert.equal(receipt.day, 'offline_day1');
  for (const key of ['object_key', 'object_version', 'owner_id', 'upload_session_id']) assert.equal(key in receipt, false);
  assert.equal(dashboard.tasks.find(t => t.code === 'upload').completed_at, null);
  const ownDownload = await api(a, `/api/me/experiment-archives/${receipt.id}/`);
  const downloaded = await fetch(ownDownload.url); assert.equal(downloaded.status, 200);
  assert.equal(hash(Buffer.from(await downloaded.arrayBuffer())), hash(big));
  const unsigned = new URL(ownDownload.url); unsigned.search = '';
  assert.equal((await fetch(unsigned)).status, 403);
  await api(b, `/api/me/experiment-archives/${receipt.id}/`, undefined, 404);
  await api(null, `/api/me/experiment-archives/${receipt.id}/`, undefined, 401);
  await api(a, `/api/research/experiment-archives/${receipt.id}/`, undefined, 403);
  assert.deepEqual(checked(await b.client.from('study_experiment_archives').select('id,owner_id').eq('owner_id', a.id)), []);
  assert.ok((await a.client.from('study_experiment_archives').select('object_key')).error);
  const researcherDownload = await api(researcher, `/api/research/experiment-archives/${receipt.id}/`);
  const researchHead = await fetch(researcherDownload.url, { headers: { Range: 'bytes=0-3' } });
  assert.equal(researchHead.status, 206); assert.deepEqual(Buffer.from(await researchHead.arrayBuffer()), big.subarray(0, 4));
  await start(a, 'offline_day1', small, 'duplicate.zip', 409);
  await page.reload(); await login(page, a);
  await page.getByRole('tab', { name: 'My results', exact: true }).click();
  await expect(bar).toHaveAttribute('aria-valuenow', '1');
  console.log('PASS: real 52 MB phone-browser direct transfer, saved 1/10 progress, reload persistence, exact private download, researcher download and cross-participant isolation.');

  const cancelled = await start(a, 'online_day1', small); await transfer(cancelled, small);
  await api(a, `/api/me/experiment-archives/${cancelled.session_id}/`, undefined, 200, 'DELETE');
  await finish(a, cancelled, 409);
  const incomplete = await start(a, 'online_day1', big); await finish(a, incomplete, 400);
  const malformed = await start(a, 'online_day1', Buffer.alloc(100, 65), 'renamed-file.zip'); await transfer(malformed, Buffer.alloc(100, 65)); await finish(a, malformed, 400);
  assert.equal((await api(a, '/api/me/')).experiment_archives.length, 1);
  for (const [index, day] of schedule.filter(s => s.key !== 'offline_day1').map(s => s.key).entries()) {
    const upload = await start(a, day, small); await transfer(upload, small);
    const saved = await finish(a, upload); assert.equal(saved.archive.day, day);
    assert.equal((await finish(a, upload)).archive.id, saved.archive.id);
    if (index === 0) {
      await transfer(upload, Buffer.alloc(small.length, 65));
      const immutable = await api(a, `/api/me/experiment-archives/${saved.archive.id}/`);
      assert.equal(hash(Buffer.from(await (await fetch(immutable.url)).arrayBuffer())), hash(small), 'reusing a staging URL cannot change the accepted file');
    }
    await page.getByRole('button', { name: 'Refresh study data', exact: true }).click();
    await expect(bar).toHaveAttribute('aria-valuenow', String(index + 2));
    const progress = await api(a, '/api/me/');
    assert.equal(!!progress.tasks.find(t => t.code === 'upload').completed_at, index + 2 === schedule.length, 'upload task stays pending until every scheduled session is received');
    if (index + 2 === 3) await expect(page.getByText('30%', { exact: true })).toBeVisible();
  }
  dashboard = await api(a, '/api/me/'); assert.equal(dashboard.experiment_archives.length, schedule.length);
  assert.ok(dashboard.tasks.find(t => t.code === 'upload').completed_at);
  await expect(page.getByText('100%', { exact: true })).toBeVisible();
  await expect(page.getByText('All 10 experiment sessions are uploaded.', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.screenshot({ path: '/tmp/motor-zip-tracker-desktop-10of10.png', fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.equal((await api(researcher, '/api/research/')).participants.find(p => p.participant_id === a.participantId).experiment_archives.length, schedule.length);
  const pending = await start(b, 'offline_day1', small); await transfer(pending, small);
  await api(b, '/api/me/withdraw/', { confirm: true }); await finish(b, pending, 403);
  await start(b, 'online_day1', small, 'withdrawn.zip', 403);
  assert.equal((await api(b, '/api/me/')).experiment_archives.length, 0);
  const sessions = checked(await db.from('study_experiment_upload_sessions').select('object_key,state').in('owner_id', [a.id, b.id]));
  for (const rejected of sessions.filter(s => ['failed', 'cancelled'].includes(s.state))) {
    await assert.rejects(() => s3.send(new HeadObjectCommand({ Bucket, Key: rejected.object_key })), error => error.$metadata?.httpStatusCode === 404);
  }
  const lifecycle = await s3.send(new GetBucketLifecycleConfigurationCommand({ Bucket }));
  assert.ok(lifecycle.Rules.some(rule => rule.Filter?.Prefix === 'staging/' && rule.Expiration?.Days === 1 && rule.NoncurrentVersionExpiration?.NoncurrentDays === 1));
  assert.deepEqual(errors, []);
  console.log('PASS: cancellation/incomplete/malformed uploads leave no receipt or current downloadable file; temporary versions expire through lifecycle; progress advances 1→10 and completes only at 10; withdrawn completion denied; phone/desktop no runtime errors.');
} finally {
  const failures = [];
  if (browser) { try { await browser.close(); } catch { failures.push('browser shutdown'); } }
  rmSync(fixtureDir, { recursive: true, force: true });
  for (const user of created.reverse()) {
    try {
      const sessions = checked(await db.from('study_experiment_upload_sessions').select('object_key').eq('owner_id', user.id));
      for (const { object_key } of sessions) for (const Key of new Set([object_key, object_key.replace(/^staging\//, 'experiments/')])) {
        let keyMarker, versionMarker;
        do {
          const page = await s3.send(new ListObjectVersionsCommand({ Bucket, Prefix: Key, KeyMarker: keyMarker, VersionIdMarker: versionMarker }));
          for (const object of [...(page.Versions || []), ...(page.DeleteMarkers || [])].filter(o => o.Key === Key)) await s3.send(new DeleteObjectCommand({ Bucket, Key, VersionId: object.VersionId }));
          keyMarker = page.IsTruncated ? page.NextKeyMarker : undefined; versionMarker = page.NextVersionIdMarker;
        } while (keyMarker);
        let keyMarker2, uploadMarker;
        do {
          const page = await s3.send(new ListMultipartUploadsCommand({ Bucket, Prefix: Key, KeyMarker: keyMarker2, UploadIdMarker: uploadMarker }));
          for (const upload of (page.Uploads || []).filter(o => o.Key === Key)) await s3.send(new AbortMultipartUploadCommand({ Bucket, Key, UploadId: upload.UploadId }));
          keyMarker2 = page.IsTruncated ? page.NextKeyMarker : undefined; uploadMarker = page.NextUploadIdMarker;
        } while (keyMarker2);
      }
      checked(await db.from('study_participants').delete().eq('owner_id', user.id));
      checked(await db.from('study_researchers').delete().eq('owner_id', user.id));
      checked(await admin.deleteUser({ userId: user.id }));
      console.log('Removed disposable ZIP test login and its private objects: ' + user.email);
    } catch { failures.push(user.email); }
  }
  if (failures.length) throw new Error('Cleanup needs attention: ' + failures.join(', '));
}
