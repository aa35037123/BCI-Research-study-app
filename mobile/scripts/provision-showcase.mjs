// Operator tool: creates only the five explicitly requested synthetic PREVIEW participants.
// One access code is intentionally public. The other codes stay in ignored .secrets/.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync, chmodSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createClient } from '@aws-amplifygen3/backend-client-js';
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server';
import { fromIni } from '@aws-sdk/credential-providers';
import { validateUpload } from '../server/csv.mjs';

if (!process.argv.includes('--approved-showcase')) throw new Error('Requires the project owner to request five persistent showcase participants and a public demo login.');
const aws = '/home/aa35037123/.local/bin/aws';
const flags = ['--region', 'us-east-2', '--profile', 'motor-study-demo', '--output', 'json'];
const cli = (...args) => JSON.parse(execFileSync(aws, [...args, ...flags], { encoding: 'utf8' }));
assert.equal(cli('sts', 'get-caller-identity').Account, '336064787891');
const info = cli('amplifygen3', 'backend', 'info', '--app', 'motor-study-amplify-preview', '--env', 'preview');
assert.equal(info.EnvironmentName, 'preview');
process.env.AWS_REGION = 'us-east-2';
const credentials = fromIni({ profile: 'motor-study-demo' });
const admin = createServerAdmin({ baseUrl: info.BackendUrl + '/auth', awsCredentialsProvider: credentials });
const db = createClient(info.BackendUrl, { awsCredentialsProvider: credentials });
function checked(result) {
  if (result.error) throw new Error(`Showcase provisioning failed: ${result.error.code || 'unknown'}`);
  return result.data;
}
const privateDir = fileURLToPath(new URL('../../.secrets/', import.meta.url));
// Repository-root .secrets is ignored and never included in either deployment package.
const statePath = privateDir + 'showcase-preview.json';
mkdirSync(privateDir, { recursive: true, mode: 0o700 });
chmodSync(privateDir, 0o700);
const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : { project: '336064787891', environment: 'preview', participants: [] };
assert.equal(state.project, '336064787891'); assert.equal(state.environment, 'preview');
function persist() { writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 }); chmodSync(statePath, 0o600); }
for (let i = 1; i <= 5; i++) {
  const participantId = `DEMO-${String(i).padStart(3, '0')}`;
  const email = participantId.toLowerCase() + '@participants.invalid';
  const users = checked(await admin.listUsers({ search: { field: 'email', value: email } })).users;
  const existing = users.find(u => u.email.toLowerCase() === email);
  let record = state.participants.find(p => p.participantId === participantId);
  if (existing && (!record?.userId || record.userId !== existing.id)) throw new Error(`${participantId} already exists outside this provisioner's state; refusing to replace it.`);
  if (!record) {
    record = { participantId, email, accessCode: i === 1 ? 'MotorDemo2026!' : randomBytes(24).toString('base64url') };
    state.participants.push(record); persist();
  }
  if (!existing) {
    const created = checked(await admin.createUser({ email, password: record.accessCode, name: `Fictional showcase participant ${i}` }));
    record.userId = (created.user || created).id;
    assert.ok(record.userId); persist();
  }
  const enrollment = checked(await db.from('study_participants').select('owner_id,participant_id,withdrawn_at').eq('owner_id', record.userId).maybeSingle());
  if (!enrollment) checked(await db.from('study_participants').insert({ owner_id: record.userId, participant_id: participantId }));
  else {
    assert.equal(enrollment.participant_id, participantId);
    if (enrollment.withdrawn_at) throw new Error(`${participantId} has withdrawn; this script never reverses withdrawal or clears records.`);
  }
  // Seed only missing fictional records. Re-running preserves visitors' existing progress.
  const dashboard = checked(await db.rpc('study_dashboard', { p_owner: record.userId }));
  if (dashboard.status === 'invited') checked(await db.rpc('study_action', { p_owner: record.userId, p_action: 'consent', p_body: { agree: true } }));
  if (i > 1) {
    checked(await db.rpc('study_action', { p_owner: record.userId, p_action: 'briefing', p_body: {} }));
    if (!dashboard.survey) checked(await db.rpc('study_action', { p_owner: record.userId, p_action: 'survey', p_body: { focus: 3 + i % 3, comfort: 3 + i % 2 } }));
  }
  if (!dashboard.uploads.some(u => u.session_id === 'fictional-showcase')) {
    const csv = 'subject,session,window_balanced_accuracy,window_coverage,n_trials,evaluation,model\n' +
      `${participantId},OFF_nested,0.52,0.99,180,OFF_nested,fictional-demo\n` +
      `${participantId},ON1,${(0.52 + i * 0.02).toFixed(2)},0.98,100,heldout_ON1,fictional-demo\n` +
      `${participantId},ON2,0.51,0.97,100,heldout_ON2,fictional-demo\n`;
    const payload = validateUpload({ session_id: 'fictional-showcase', original_name: `fictional-${participantId}-session_metrics.csv`, synthetic_only: true, csv }, participantId);
    checked(await db.rpc('study_action', { p_owner: record.userId, p_action: 'upload', p_body: payload }));
  }
  const auth = createClient(info.BackendUrl, info.PublishableKey, { auth: { authMode: 'token', sessionStore: 'memory' } });
  checked(await auth.auth.signIn.email({ email, password: record.accessCode }));
  const own = checked(await auth.from('study_participants').select('participant_id'));
  assert.deepEqual(own.map(p => p.participant_id), [participantId]);
  assert.deepEqual(checked(await auth.from('study_researchers').select('owner_id')), []);
  checked(await auth.auth.signOut());
  console.log(`Ready: ${participantId} — synthetic participant, isolated data, no researcher access.`);
}
const community = checked(await db.rpc('study_community'));
assert.ok(community.metrics.every(metric => !metric.suppressed && metric.participant_count >= 5));
const publicLogin = state.participants.find(p => p.participantId === 'DEMO-001');
const config = { environment: 'preview', backendUrl: info.BackendUrl, participantId: publicLogin.participantId, accessCode: publicLogin.accessCode };
writeFileSync(new URL('../showcase.public.json', import.meta.url), JSON.stringify(config, null, 2) + '\n');
console.log('Public showcase login prepared for DEMO-001. The other four access codes were not printed or published.');
console.log('Private operator record: ' + statePath);
