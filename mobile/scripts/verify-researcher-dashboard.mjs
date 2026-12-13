// Authorized disposable preview users and their exact private test files only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createClient } from '@aws-amplifygen3/backend-client-js';
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server';
import { fromIni } from '@aws-sdk/credential-providers';
import { S3Client, ListObjectVersionsCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { chromium, expect } from '@playwright/test';
import { parse } from 'csv-parse/sync';
import { makeZip } from '../server/zip-fixture.mjs';
import { surveyQuestions } from '../server/survey.mjs';

if (!process.argv.includes('--approved-test-users')) throw new Error('Requires approval for disposable preview users and their cleanup.');
const flags = ['--region', 'us-east-2', '--profile', 'motor-study-demo', '--output', 'json'];
const cli = (...args) => JSON.parse(execFileSync('/home/aa35037123/.local/bin/aws', [...args, ...flags], { encoding: 'utf8' }));
assert.equal(cli('sts', 'get-caller-identity').Account, '336064787891');
const info = cli('amplifygen3', 'backend', 'info', '--app', 'motor-study-amplify-preview', '--env', 'preview');
const site = cli('amplifygen3', 'env', 'get', '--app', 'motor-study-amplify-preview', '--env', 'preview').Url;
process.env.AWS_REGION = 'us-east-2';
const credentials = fromIni({ profile: 'motor-study-demo' });
const db = createClient(info.BackendUrl, { awsCredentialsProvider: credentials });
const admin = createServerAdmin({ baseUrl: info.BackendUrl + '/auth', awsCredentialsProvider: credentials });
const s3 = new S3Client({ region: 'us-east-2', credentials });
const Bucket = 'motor-study-zips-336064787891-us-east-2-an';
const created = [], nonce = randomBytes(4).toString('hex').toUpperCase(), password = 'R1!' + randomBytes(24).toString('base64url');
let browser;
function checked(result) { if (result.error) throw new Error(`Researcher test backend error: ${result.error.code}`); return result.data; }
async function createUser(researcher = false) {
  const id = `${researcher ? 'RESEARCH' : 'DEMO'}-DESK-${nonce}`;
  const email = id.toLowerCase() + '@participants.invalid';
  const result = checked(await admin.createUser({ email, password, name: 'Disposable synthetic dashboard test' }));
  const userId = (result.user || result).id; assert.ok(userId); created.push({ userId, email });
  checked(await db.from(researcher ? 'study_researchers' : 'study_participants').insert(researcher ? { owner_id: userId } : { owner_id: userId, participant_id: id }));
  const client = createClient(info.BackendUrl, info.PublishableKey, { auth: { authMode: 'token', sessionStore: 'memory' } });
  checked(await client.auth.signIn.email({ email, password }));
  return { id, email, userId, client };
}
async function api(user, path, body, status = 200) {
  const session = user ? checked(await user.client.auth.getSession()).session : undefined;
  const response = await fetch(site + path, { method: body ? 'POST' : 'GET', headers: { ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert.equal(response.status, status, path); return response.json();
}
async function fileBytes(download) { const stream = await download.createReadStream(); const chunks = []; for await (const chunk of stream) chunks.push(chunk); return Buffer.concat(chunks); }
try {
  const participant = await createUser(), researcher = await createUser(true);
  await api(null, '/api/research/', undefined, 401);
  await api(participant, '/api/research/', undefined, 403);
  assert.ok((await participant.client.from('study_researchers').insert({ owner_id: participant.userId })).error);
  assert.deepEqual(checked(await researcher.client.from('study_participants').select('participant_id')), []);
  await api(participant, '/api/me/consent/', { agree: true });
  const answers = Object.fromEntries(surveyQuestions.map((q, index) => [q.key, index % 5 + 1]));
  await api(participant, '/api/me/survey/', answers);
  const zip = makeZip();
  const upload = await api(participant, '/api/me/experiment-archives/', { day: 'offline_day1', original_name: 'fictional-research-review.zip', size: zip.length }, 201);
  assert.equal((await fetch(upload.url, { method: 'PUT', headers: { 'Content-Type': 'application/zip', 'x-amz-server-side-encryption': 'AES256' }, body: zip })).status, 200);
  const { archive } = await api(participant, `/api/me/experiment-archives/${upload.session_id}/complete/`, {}, 201);
  const csv = `subject,session,window_balanced_accuracy,window_coverage,n_trials\n${participant.id},ON1,0.6,0.98,100\n`;
  await api(participant, '/api/me/uploads/', { session_id: 'research-review', original_name: 'fictional-research-review.csv', synthetic_only: true, csv });
  await api(participant, `/api/research/experiment-archives/${archive.id}/`, undefined, 403);
  const all = (await api(researcher, '/api/research/')).participants;
  const record = all.find(p => p.participant_id === participant.id); assert.equal(record.survey.focus, answers.focus); assert.equal(record.experiment_archives.length, 1);
  assert.equal(JSON.stringify(all).includes('access_code'), false);
  if (process.argv.includes('--check-showcase-data')) {
    for (const [index, target] of [1, 2, 3, 4, 10].entries()) {
      const id = `DEMO-${String(index + 1).padStart(3, '0')}`;
      const demo = all.find(p => p.participant_id === id);
      assert.ok(demo?.survey?.complete, 'Requested showcase survey is complete');
      assert.equal(demo.survey.answered_count, 8);
      assert.ok(demo.experiment_archives.length >= target, 'Requested showcase ZIPs are persistent');
    }
    console.log('PASS: all five persistent showcase surveys and the requested ZIP upload examples are visible to researchers.');
  }
  console.log('PASS: researcher authorization, participant denial/self-enrollment denial, private survey/ZIP visibility, no password exposure.');

  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/opt/google/chrome/chrome' });
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: width < 700 ? 844 : 1100 } });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(site);
    await page.getByRole('button', { name: 'Researcher sign in', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Researcher sign-in', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Use demo login', exact: true })).toHaveCount(0);
    await page.getByRole('textbox', { name: 'Researcher email or ID', exact: true }).fill(participant.id);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Open researcher dashboard', exact: true }).click();
    await expect(page.getByText('This account does not have researcher access.', { exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: 'Researcher email or ID', exact: true }).fill(researcher.email);
    await page.getByRole('button', { name: 'Open researcher dashboard', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Researcher dashboard', exact: true })).toBeVisible({ timeout: 30000 });
    await page.getByRole('textbox', { name: 'Search participant ID', exact: true }).fill(participant.id);
    await expect(page.getByRole('heading', { name: `Participant ${participant.id}`, exact: true })).toBeVisible();
    await expect(page.getByText('8 of 8 questions answered', { exact: false })).toBeVisible();
    await expect(page.getByText('1 of 10 sessions uploaded · ZIP files up to 1 GiB each', { exact: true })).toBeVisible();
    for (const question of surveyQuestions) await expect(page.getByText(question.title, { exact: true })).toHaveCount(1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    const exported = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export survey CSV', exact: true }).click();
    const exportedRows = parse((await fileBytes(await exported)).toString('utf8'), { columns: true });
    assert.equal(exportedRows.find(r => r.participant_id === participant.id).focus, String(answers.focus));
    const zipDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: `Download ZIP ${participant.id} Offline session 1`, exact: true }).click();
    assert.deepEqual(await fileBytes(await zipDownload), zip);
    await expect(page.getByRole('heading', { name: 'Earlier CSV submissions', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Download CSV / })).toHaveCount(0);
    await page.getByRole('button', { name: 'Refresh records', exact: true }).click();
    await expect(page.getByRole('heading', { name: `Participant ${participant.id}`, exact: true })).toBeVisible();
    await page.getByRole('radio', { name: 'Survey pending', exact: true }).click();
    await expect(page.getByText('No participants match your search and filters.', { exact: true })).toBeVisible();
    await page.getByRole('radio', { name: 'All', exact: true }).click();
    if (process.argv.includes('--check-showcase-data')) {
      for (const [id, received] of [['DEMO-001', 1], ['DEMO-005', 10]]) {
        await page.getByRole('textbox', { name: 'Search participant ID', exact: true }).fill(id);
        await expect(page.getByRole('heading', { name: `Participant ${id}`, exact: true })).toBeVisible();
        await expect(page.getByText(`${received} of 10 sessions uploaded · ZIP files up to 1 GiB each`, { exact: true })).toBeVisible();
        await expect(page.getByText(`fictional-showcase-${id}-offline_day1.zip`, { exact: true })).toHaveCount(1);
        await expect(page.getByRole('heading', { name: 'Earlier CSV submissions', exact: true })).toHaveCount(0);
      }
      await page.getByRole('textbox', { name: 'Search participant ID', exact: true }).fill('DEMO-001');
      await page.getByRole('heading', { name: 'Researcher dashboard', exact: true }).scrollIntoViewIfNeeded();
    }
    await page.screenshot({ path: `/tmp/motor-researcher-dashboard-${width}.png`, fullPage: true });
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Welcome to the study', exact: true })).toBeVisible();
    assert.deepEqual(errors, []); await page.close();
    console.log(`PASS: ${width}px researcher email sign-in, participant rejection, search, complete survey review, private ZIP downloads, removed earlier-CSV section, survey export, refresh/filter, sign-out; no browser errors.`);
  }
  // No real email is sent while verifying password-reset form and URL token cleanup.
  const page = await browser.newPage(); await page.goto(site + '/?auth=reset&token=synthetic-invalid-token');
  await expect(page.getByRole('heading', { name: 'Set your researcher password', exact: true })).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.has('token')).toBe(false);
  await page.getByLabel('New password', { exact: true }).fill('short');
  await page.getByLabel('Confirm password', { exact: true }).fill('short');
  await page.getByRole('button', { name: 'Save researcher password', exact: true }).click();
  await expect(page.getByText('Use a password between 12 and 256 characters.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back to researcher sign-in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Researcher sign-in', exact: true })).toBeVisible();
  console.log('PASS: private password-setup form, URL token removal and password validation without sending test emails.');
} finally {
  const failures = []; if (browser) { try { await browser.close(); } catch { failures.push('browser shutdown'); } }
  for (const user of created.reverse()) {
    try {
      const sessions = checked(await db.from('study_experiment_upload_sessions').select('object_key').eq('owner_id', user.userId));
      for (const { object_key } of sessions) for (const Key of new Set([object_key, object_key.replace(/^staging\//, 'experiments/')])) {
        let keyMarker, versionMarker;
        do {
          const page = await s3.send(new ListObjectVersionsCommand({ Bucket, Prefix: Key, KeyMarker: keyMarker, VersionIdMarker: versionMarker }));
          for (const object of [...(page.Versions || []), ...(page.DeleteMarkers || [])].filter(o => o.Key === Key)) await s3.send(new DeleteObjectCommand({ Bucket, Key, VersionId: object.VersionId }));
          keyMarker = page.IsTruncated ? page.NextKeyMarker : undefined; versionMarker = page.NextVersionIdMarker;
        } while (keyMarker);
      }
      checked(await db.from('study_participants').delete().eq('owner_id', user.userId));
      checked(await db.from('study_researchers').delete().eq('owner_id', user.userId));
      checked(await admin.deleteUser({ userId: user.userId }));
      console.log('Removed disposable dashboard test login and its files: ' + user.email);
    } catch { failures.push(user.email); }
  }
  if (failures.length) throw new Error('Cleanup needs attention: ' + failures.join(', '));
}
