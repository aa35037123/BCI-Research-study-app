// Authorized disposable preview test-user lifecycle; never clears existing showcase records.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createClient } from '@aws-amplifygen3/backend-client-js';
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server';
import { fromIni } from '@aws-sdk/credential-providers';
import { chromium, expect } from '@playwright/test';
import { surveyQuestions } from '../server/survey.mjs';

if (!process.argv.includes('--approved-test-users')) throw new Error('Requires approval for disposable preview test users and cleanup.');
const flags = ['--region', 'us-east-2', '--profile', 'motor-study-demo', '--output', 'json'];
const cli = (...args) => JSON.parse(execFileSync('/home/aa35037123/.local/bin/aws', [...args, ...flags], { encoding: 'utf8' }));
assert.equal(cli('sts', 'get-caller-identity').Account, '336064787891');
const info = cli('amplifygen3', 'backend', 'info', '--app', 'motor-study-amplify-preview', '--env', 'preview');
const site = cli('amplifygen3', 'env', 'get', '--app', 'motor-study-amplify-preview', '--env', 'preview').Url;
process.env.AWS_REGION = 'us-east-2';
const credentials = fromIni({ profile: 'motor-study-demo' });
const db = createClient(info.BackendUrl, { awsCredentialsProvider: credentials });
const admin = createServerAdmin({ baseUrl: info.BackendUrl + '/auth', awsCredentialsProvider: credentials });
const publicLogin = JSON.parse(readFileSync(new URL('../showcase.public.json', import.meta.url), 'utf8'));
const known = JSON.parse(readFileSync(new URL('../../.secrets/showcase-preview.json', import.meta.url), 'utf8')).participants;
const created = [];
const nonce = randomBytes(4).toString('hex').toUpperCase();
const password = randomBytes(24).toString('base64url');
let browser; let originalSharing; let publicUser;
function checked(result) { if (result.error) throw new Error(`Test backend error: ${result.error.code}`); return result.data; }
async function signIn(id, code) {
  const client = createClient(info.BackendUrl, info.PublishableKey, { auth: { authMode: 'token', sessionStore: 'memory' } });
  checked(await client.auth.signIn.email({ email: id.toLowerCase() + '@participants.invalid', password: code }));
  return { participantId: id, client };
}
async function api(user, path, body, expected = 200) {
  const session = checked(await user.client.auth.getSession()).session;
  const response = await fetch(site + path, {
    method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${session.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  assert.equal(response.status, expected, path);
  return response.json();
}
async function makeUser(suffix, researcher = false) {
  const participantId = `${researcher ? 'RESEARCH' : 'DEMO'}-BOARD-${nonce}-${suffix}`;
  const email = participantId.toLowerCase() + '@participants.invalid';
  const data = checked(await admin.createUser({ email, password, name: 'Disposable synthetic board test' }));
  const id = (data.user || data).id; assert.ok(id); created.push({ id, email });
  checked(await db.from(researcher ? 'study_researchers' : 'study_participants').insert(researcher ? { owner_id: id } : { owner_id: id, participant_id: participantId }));
  return { ...await signIn(participantId, password), id };
}
function verifyBoard(board) {
  assert.equal(board.suppressed, false); assert.equal(board.cards.length, 5);
  assert.equal('metrics' in board, false);
  for (const card of board.cards) {
    assert.deepEqual(Object.keys(card).sort(), ['alias', 'results', 'survey']);
    assert.match(card.alias, /^Member-[A-F0-9]{12}$/);
    assert.deepEqual(Object.keys(card.survey).sort(), ['answered_count', 'completed', 'completion_rate', 'question_count']);
    assert.equal(card.survey.question_count, 8);
  }
  const json = JSON.stringify(board);
  for (const p of known) { assert.equal(json.includes(p.participantId), false); assert.equal(json.includes(p.userId), false); assert.equal(json.includes(p.accessCode), false); }
  for (const privateKey of ['raw_csv', 'original_name', 'session_id', 'owner_id', 'submitted_at', 'focus', 'comfort', 'imagery_clarity']) assert.equal(json.includes(`"${privateKey}"`), false);
}
try {
  publicUser = await signIn(publicLogin.participantId, publicLogin.accessCode);
  const initial = await api(publicUser, '/api/me/'); originalSharing = initial.sharing.enabled;
  verifyBoard(initial.forum);
  // Exercise the privacy boundary without adding/removing showcase participants or changing their answers.
  await api(publicUser, '/api/me/community-sharing/', { share: false });
  const hidden = (await api(publicUser, '/api/me/')).forum;
  assert.equal(hidden.suppressed, true); assert.deepEqual(hidden.cards, []);
  assert.equal(hidden.participant_count, null); assert.equal(hidden.survey_completion_rate, null); assert.equal(hidden.survey_completed_count, null);
  await api(publicUser, '/api/me/community-sharing/', { share: originalSharing });
  verifyBoard((await api(publicUser, '/api/me/')).forum);
  console.log('PASS: individually shared cards, alias-only metadata, private-answer/file exclusion, four/five contributor suppression, and sharing restored.');

  const a = await makeUser('A'), b = await makeUser('B'), researcher = await makeUser('R', true);
  await api(a, '/api/me/survey/', Object.fromEntries(surveyQuestions.map(q => [q.key, 4])), 403);
  for (const p of [a, b]) await api(p, '/api/me/consent/', { agree: true });
  assert.equal((await api(a, '/api/me/')).sharing.enabled, false);
  assert.deepEqual(checked(await a.client.from('study_participants').select('*').eq('owner_id', b.id)), []);
  assert.ok((await a.client.rpc('study_forum')).error);
  assert.ok((await a.client.rpc('study_dashboard_v2', { p_owner: b.id })).error);
  assert.ok((await a.client.from('study_participants').update({ share_results: true }).eq('owner_id', a.id)).error);
  await api(a, '/api/me/community-sharing/', { share: 'true' }, 400);
  await api(a, '/api/me/survey/', { focus: 4, comfort: 4 }, 400);

  checked(await db.rpc('study_action', { p_owner: b.id, p_action: 'survey', p_body: { focus: 3, comfort: 4 } }));
  const legacy = (await api(b, '/api/me/')).survey;
  assert.equal(legacy.answered_count, 2); assert.equal(legacy.complete, false);
  const expanded = Object.fromEntries(surveyQuestions.map(q => [q.key, 4])); expanded.focus = 3;
  await api(b, '/api/me/survey/', { ...expanded, focus: 5 }, 400);
  await api(b, '/api/me/survey/', expanded);
  const upgraded = (await api(b, '/api/me/')).survey;
  assert.equal(upgraded.focus, 3); assert.equal(upgraded.comfort, 4); assert.equal(upgraded.submitted_at, legacy.submitted_at);
  assert.equal(upgraded.answered_count, 8); assert.equal(upgraded.complete, true);
  await api(b, '/api/me/survey/', expanded, 409);
  console.log('PASS: eight-question server validation, consent, legacy answer/timestamp preservation, expanded completion and duplicate protection.');

  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/opt/google/chrome/chrome' });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(site);
  await page.getByRole('textbox', { name: 'Participant ID', exact: true }).fill(a.participantId);
  await page.getByLabel('Access code', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Enter my study space', exact: true }).click();
  await expect(page.getByText('Your progress, in focus.', { exact: true })).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: 'Open Complete study survey', exact: true }).click();
  await page.getByRole('button', { name: 'Submit survey', exact: true }).click();
  await expect(page.getByText('Choose a response for all eight questions.', { exact: true })).toBeVisible();
  for (const question of surveyQuestions) await page.getByRole('radio', { name: `${question.title} 4 of 5`, exact: true }).click();
  await expect(page.getByText('8 OF 8 ANSWERED', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Submit survey', exact: true }).click();
  await expect(page.getByText('Survey submitted. Thank you for sharing your experience.', { exact: true })).toBeVisible();
  assert.equal((await api(a, '/api/me/')).survey.complete, true);
  const research = await api(researcher, '/api/research/');
  const reviewed = research.participants.find(p => p.participant_id === a.participantId).survey;
  assert.equal(reviewed.ease_of_use, 4); assert.equal(reviewed.answered_count, 8);

  const csv = `subject,session,window_balanced_accuracy,window_coverage,n_trials\n${a.participantId},ON1,0.61,0.98,100\n`;
  await api(a, '/api/me/uploads/', { session_id: 'board-check', original_name: 'fictional.csv', csv, synthetic_only: true });
  assert.equal((await api(a, '/api/me/')).forum.cards.length, 5);
  await api(a, '/api/me/community-sharing/', { share: true });
  const shared = await api(a, '/api/me/');
  assert.equal(shared.forum.cards.length, 6);
  const ownCard = shared.forum.cards.find(card => card.alias === shared.sharing.alias);
  assert.equal(ownCard.survey.completion_rate, 100); assert.equal(ownCard.results[0].window_balanced_accuracy, 0.61);
  await api(a, '/api/me/withdraw/', { confirm: true });
  assert.equal((await api(publicUser, '/api/me/')).forum.cards.length, 5);
  await api(a, '/api/me/community-sharing/', { share: true }, 403);
  assert.deepEqual(errors, []);
  console.log('PASS: phone eight-question submission, researcher review, explicit sharing, per-person metrics/progress and withdrawal exclusion.');
} finally {
  const failures = [];
  if (browser) { try { await browser.close(); } catch { failures.push('browser shutdown'); } }
  if (publicUser && originalSharing !== undefined) {
    try { await api(publicUser, '/api/me/community-sharing/', { share: originalSharing }); }
    catch { failures.push('restore original DEMO-001 sharing preference'); }
  }
  for (const user of created.reverse()) {
    try {
      checked(await db.from('study_participants').delete().eq('owner_id', user.id));
      checked(await db.from('study_researchers').delete().eq('owner_id', user.id));
      checked(await admin.deleteUser({ userId: user.id }));
      console.log('Removed disposable test login: ' + user.email);
    } catch { failures.push(user.email); }
  }
  if (failures.length) throw new Error('Cleanup needs attention: ' + failures.join(', '));
}
