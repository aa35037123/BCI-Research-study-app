// Run only after approval to create AND delete disposable preview test users.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createClient } from '@aws-amplifygen3/backend-client-js';
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server';
import { fromIni } from '@aws-sdk/credential-providers';
import { chromium, expect } from '@playwright/test';

if (!process.argv.includes('--approved-test-users')) throw new Error('Requires approval to create, test, and delete fictional preview users; then pass --approved-test-users.');
const aws = '/home/aa35037123/.local/bin/aws';
const flags = ['--region', 'us-east-2', '--profile', 'motor-study-demo', '--output', 'json'];
const cli = (...args) => JSON.parse(execFileSync(aws, [...args, ...flags], { encoding: 'utf8' }));
assert.equal(cli('sts', 'get-caller-identity').Account, '336064787891');
const info = cli('amplifygen3', 'backend', 'info', '--app', 'motor-study-amplify-preview', '--env', 'preview');
const env = cli('amplifygen3', 'env', 'get', '--app', 'motor-study-amplify-preview', '--env', 'preview');
const site = env.Environment?.Url || env.Environment?.URL || env.Url || env.URL;
if (!site || !info.BackendUrl || !info.PublishableKey) throw new Error('Preview URL and backend configuration must exist before testing.');
process.env.AWS_REGION = 'us-east-2';
const credentials = fromIni({ profile: 'motor-study-demo' });
const admin = createServerAdmin({ baseUrl: info.BackendUrl + '/auth', awsCredentialsProvider: credentials });
const db = createClient(info.BackendUrl, { awsCredentialsProvider: credentials });
const anon = createClient(info.BackendUrl, info.PublishableKey);
const created = [];
const nonce = randomBytes(4).toString('hex').toUpperCase();
const password = randomBytes(24).toString('base64url');
let browser;
function checked(result) { if (result.error) throw new Error(`Backend test failed: ${result.error.code || 'unknown'}`); return result.data; }
async function api(user, path, body, expected = 200) {
  const session = checked(await user.client.auth.getSession()).session;
  assert.ok(session);
  const response = await fetch(site + path, {
    method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${session.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  assert.equal(response.status, expected, `${path} status ${response.status}`);
  return response.headers.get('content-type') === 'application/octet-stream' ? response.text() : response.json();
}
async function makeUser(id, researcher = false, enroll = true) {
  const email = `${id.toLowerCase()}@participants.invalid`;
  const data = checked(await admin.createUser({ email, password, name: id }));
  const user = data.user || data;
  assert.ok(user.id);
  created.push({ id: user.id, email });
  if (enroll) checked(await db.from(researcher ? 'study_researchers' : 'study_participants').insert(researcher ? { owner_id: user.id } : { owner_id: user.id, participant_id: id }));
  const client = createClient(info.BackendUrl, info.PublishableKey, { auth: { authMode: 'token', sessionStore: 'memory' } });
  checked(await client.auth.signIn.email({ email, password }));
  return { id: user.id, participantId: id, client };
}
const csvFor = (id, accuracy = 0.54) => `subject,session,window_balanced_accuracy,window_coverage,n_trials\n${id},ON1,${accuracy},0.8,24\n`;
const upload = (id, session = 'check-01', accuracy = 0.54) => ({ session_id: session, original_name: 'synthetic.csv', synthetic_only: true, csv: csvFor(id, accuracy) });
try {
  const baseline = checked(await db.from('study_participants').select('owner_id'));
  assert.equal(baseline.length, 0, 'Use an empty preview cohort for exact threshold tests; never clear existing records.');
  const a = await makeUser(`DEMO-CHECK-${nonce}-1`);
  const b = await makeUser(`DEMO-CHECK-${nonce}-2`);
  const researcher = await makeUser(`RESEARCH-CHECK-${nonce}`, true);
  const outsider = await makeUser(`DEMO-OUTSIDER-${nonce}`, false, false);
  const initial = await api(a, '/api/me/'); assert.equal(initial.status, 'invited');
  await api(a, '/api/me/survey/', { focus: 4, comfort: 3 }, 403);
  assert.equal((await fetch(site + '/api/me/')).status, 401);
  await api(outsider, '/api/me/', undefined, 403);
  assert.equal(checked(await a.client.from('study_participants').select('*')).length, 1);
  assert.deepEqual(checked(await b.client.from('study_participants').select('*').eq('owner_id', a.id)), []);
  assert.ok((await anon.from('study_participants').select('*')).error);
  assert.ok((await b.client.from('study_participants').update({ participant_id: 'DEMO-ATTACK' }).eq('owner_id', a.id)).error);
  assert.ok((await a.client.from('study_researchers').insert({ owner_id: a.id })).error);
  assert.ok((await a.client.rpc('study_dashboard', { p_owner: b.id })).error);
  assert.ok((await a.client.rpc('study_action', { p_owner: a.id, p_action: 'consent', p_body: { agree: true } })).error);
  assert.ok((await a.client.rpc('study_community')).error);
  await api(a, '/api/research/', undefined, 403);
  console.log('PASS: anonymous, unenrolled, cross-participant, direct-write, RPC and researcher permission checks.');

  await api(a, '/api/me/consent/', { agree: true });
  await api(a, '/api/me/tasks/1/complete/', {});
  await api(a, '/api/me/survey/', { focus: 6, comfort: 3 }, 400);
  await api(a, '/api/me/survey/', { focus: 4, comfort: 3 });
  await api(a, '/api/me/survey/', { focus: 4, comfort: 3 }, 409);
  await api(a, '/api/me/uploads/', upload(b.participantId), 400);
  await api(a, '/api/me/uploads/', { ...upload(a.participantId), csv: 'binary\u0000' }, 400);
  const saved = await api(a, '/api/me/uploads/', upload(a.participantId));
  await api(a, '/api/me/uploads/', upload(a.participantId), 409);
  assert.equal((await api(a, '/api/me/')).status, 'completed');
  assert.deepEqual(checked(await b.client.from('study_uploads').select('*')), []);
  await api(b, `/api/research/uploads/${saved.upload.id}/`, undefined, 403);
  assert.equal(await api(researcher, `/api/research/uploads/${saved.upload.id}/`), csvFor(a.participantId));
  console.log('PASS: consent, briefing, survey, duplicate protection, CSV validation, private persistence and researcher download.');

  const people = [a, b];
  await api(b, '/api/me/consent/', { agree: true });
  for (let i = 3; i <= 6; i++) {
    const person = await makeUser(`DEMO-CHECK-${nonce}-${i}`); people.push(person);
    await api(person, '/api/me/consent/', { agree: true });
    if (i === 4 || i === 5) {
      const community = (await api(a, '/api/me/')).community;
      for (const metric of community.metrics.slice(0, 2)) {
        assert.equal(metric.suppressed, i < 5);
        assert.equal(metric.participant_count, i < 5 ? null : 5);
        if (i < 5) assert.equal(metric.value, null);
      }
    }
  }
  for (const p of people.slice(1, 4)) await api(p, '/api/me/uploads/', upload(p.participantId));
  let metric = (await api(a, '/api/me/')).community.metrics[2];
  assert.equal(metric.suppressed, true); assert.equal(metric.value, null); assert.equal(metric.participant_count, null);
  await api(people[4], '/api/me/uploads/', upload(people[4].participantId));
  metric = (await api(a, '/api/me/')).community.metrics[2];
  assert.equal(metric.participant_count, 5); assert.equal(metric.value, 54);
  await api(a, '/api/me/uploads/', upload(a.participantId, 'check-02', 1));
  metric = (await api(a, '/api/me/')).community.metrics[2];
  assert.equal(metric.participant_count, 5); assert.equal(metric.value, 63.2);
  await api(people[4], '/api/me/withdraw/', { confirm: true });
  await api(people[4], '/api/me/uploads/', upload(people[4].participantId, 'after-withdraw'), 403);
  await api(people[4], '/api/me/consent/', { agree: true }, 403);
  metric = (await api(a, '/api/me/')).community.metrics[2];
  assert.equal(metric.suppressed, true); assert.equal(metric.value, null); assert.equal(metric.participant_count, null);
  console.log('PASS: 4/5 contributor boundaries, latest ON1 per person, withdrawal suppression and submission lockout.');

  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/opt/google/chrome/chrome' });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  async function signIn(person) {
    await page.goto(site);
    await page.getByRole('textbox', { name: 'Participant ID', exact: true }).fill(person.participantId);
    await page.getByLabel('Access code', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Enter my study space', exact: true }).click();
  }
  await signIn(people[5]);
  await expect(page.getByText(`PARTICIPANT ${people[5].participantId}`, { exact: true })).toBeVisible({ timeout: 30000 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.getByRole('button', { name: 'Open Complete study survey' }).click();
  await page.getByRole('radio', { name: 'How focused did you feel during imagery? 4 of 5', exact: true }).click();
  await page.getByRole('radio', { name: 'How comfortable was the task? 3 of 5', exact: true }).click();
  await page.getByRole('button', { name: 'Submit survey', exact: true }).click();
  await expect(page.getByText('Survey submitted. Thank you for sharing your experience.')).toBeVisible();
  await page.getByRole('button', { name: 'Open Upload experiment results' }).click();
  await page.getByRole('textbox', { name: 'Session ID', exact: true }).fill('browser-check');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose CSV file', exact: true }).click();
  await (await chooser).setFiles({ name: 'synthetic.csv', mimeType: 'text/csv', buffer: Buffer.from(csvFor(people[5].participantId)) });
  await page.getByRole('checkbox', { name: 'This file contains fictional demo data only.' }).click();
  await page.getByRole('button', { name: 'Upload experiment results', exact: true }).click();
  await expect(page.getByText('Upload confirmed.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByText('Welcome to the study')).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn({ participantId: `RESEARCH-CHECK-${nonce}` });
  await expect(page.getByRole('heading', { name: 'Researcher desk' })).toBeVisible();
  await expect(page.getByText(`${a.participantId} · completed`, { exact: true })).toBeVisible();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: `Download CSV ${a.participantId} check-01`, exact: true }).click();
  assert.equal((await downloading).suggestedFilename(), 'synthetic.csv');
  assert.deepEqual(errors, []);
  console.log('PASS: deployed phone participant survey/CSV/sign-out and desktop researcher review/download, without browser errors.');
} finally {
  if (browser) await browser.close();
  const failures = [];
  for (const user of created.reverse()) {
    try {
      checked(await db.from('study_participants').delete().eq('owner_id', user.id));
      checked(await db.from('study_researchers').delete().eq('owner_id', user.id));
      checked(await admin.deleteUser({ userId: user.id }));
      console.log(`Removed disposable preview login: ${user.email}`);
    } catch { failures.push(user.email); }
  }
  if (failures.length) throw new Error(`Cleanup needs attention for: ${failures.join(', ')}`);
}
