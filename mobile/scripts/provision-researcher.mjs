// Operator-only: enroll the explicitly requested private researcher in PREVIEW.
// The owner chooses their password by email. No password is stored, printed or bundled.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync, chmodSync } from 'node:fs';
import { createClient } from '@aws-amplifygen3/backend-client-js';
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server';
import { fromIni } from '@aws-sdk/credential-providers';

if (!process.argv.includes('--approved-researcher')) throw new Error('Requires the owner to request private researcher access and a password-setup email.');
const emailArg = process.argv.indexOf('--email');
const email = (emailArg >= 0 ? process.argv[emailArg + 1] || '' : '').trim().toLowerCase();
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254 || email.endsWith('@participants.invalid')) throw new Error('Pass the owner-approved real researcher email.');
const flags = ['--region', 'us-east-2', '--profile', 'motor-study-demo', '--output', 'json'];
const cli = (...args) => JSON.parse(execFileSync('/home/aa35037123/.local/bin/aws', [...args, ...flags], { encoding: 'utf8' }));
assert.equal(cli('sts', 'get-caller-identity').Account, '336064787891');
const info = cli('amplifygen3', 'backend', 'info', '--app', 'motor-study-amplify-preview', '--env', 'preview');
assert.equal(info.EnvironmentName, 'preview');
const site = cli('amplifygen3', 'env', 'get', '--app', 'motor-study-amplify-preview', '--env', 'preview').Url;
process.env.AWS_REGION = 'us-east-2';
const credentials = fromIni({ profile: 'motor-study-demo' });
const db = createClient(info.BackendUrl, { awsCredentialsProvider: credentials });
const admin = createServerAdmin({ baseUrl: info.BackendUrl + '/auth', awsCredentialsProvider: credentials });
const checked = result => { if (result.error) throw new Error(`Researcher provisioning failed: ${result.error.code || 'unknown'}`); return result.data; };
const stateDir = new URL('../../.secrets/', import.meta.url);
const stateFile = new URL('researcher-preview.json', stateDir);
mkdirSync(stateDir, { recursive: true, mode: 0o700 }); chmodSync(stateDir, 0o700);
let state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : { project: '336064787891', environment: 'preview', email };
assert.equal(state.project, '336064787891'); assert.equal(state.environment, 'preview'); assert.equal(state.email, email, 'This provisioner state belongs to a different researcher; do not replace their access.');
const persist = () => { writeFileSync(stateFile, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 }); chmodSync(stateFile, 0o600); };
const users = checked(await admin.listUsers({ search: { field: 'email', value: email } })).users;
let user = users.find(u => u.email.toLowerCase() === email);
if (user && state.userId && user.id !== state.userId) throw new Error('Researcher identity changed; refusing to replace it.');
if (!user) {
  const created = checked(await admin.createUser({ email, password: 'Ra1!' + randomBytes(48).toString('base64url'), name: 'MotorStudy researcher' }));
  user = created.user || created; assert.ok(user.id);
  state.userId = user.id; persist();
}
const participant = checked(await db.from('study_participants').select('participant_id').eq('owner_id', user.id).maybeSingle());
if (participant) throw new Error('This identity is enrolled as a participant; use a separate researcher identity.');
const member = checked(await db.from('study_researchers').select('owner_id').eq('owner_id', user.id).maybeSingle());
if (!member) checked(await db.from('study_researchers').insert({ owner_id: user.id }));
state.userId = user.id; state.enrolledAt ||= new Date().toISOString(); persist();
// Re-running preserves the account and password and avoids automatically resending email.
if (!state.setupEmailRequestedAt || process.argv.includes('--resend-setup')) {
  const browser = createClient(info.BackendUrl, info.PublishableKey);
  checked(await browser.auth.requestPasswordReset({ email, redirectTo: site + '/?auth=reset' }));
  state.setupEmailRequestedAt = new Date().toISOString(); persist();
  console.log('Private researcher enrolled; password-setup email requested. The owner chooses their password.');
} else console.log('Private researcher already enrolled; existing password and email state preserved.');
console.log('Researcher sign-in: ' + site + ' (choose Researcher sign in).');
console.log('Operator metadata is stored only in ignored .secrets/researcher-preview.json; no password is stored.');
