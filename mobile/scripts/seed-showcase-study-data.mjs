// Operator-only, additive PREVIEW showcase data. Never replaces answers, files, credentials or consent.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync, chmodSync } from 'node:fs';
import { createClient } from '@aws-amplifygen3/backend-client-js';
import { fromIni } from '@aws-sdk/credential-providers';
import { makeZip } from '../server/zip-fixture.mjs';
import { surveyQuestions } from '../server/survey.mjs';

const apply = process.argv.includes('--approved-study-data');
if (!apply && !process.argv.includes('--plan')) throw new Error('Use --plan for a read-only plan, or --approved-study-data after the owner requests persistent fictional surveys and ZIP uploads.');
const flags = ['--region', 'us-east-2', '--profile', 'motor-study-demo', '--output', 'json'];
const cli = (...args) => JSON.parse(execFileSync('/home/aa35037123/.local/bin/aws', [...args, ...flags], { encoding: 'utf8' }));
assert.equal(cli('sts', 'get-caller-identity').Account, '336064787891');
const info = cli('amplifygen3', 'backend', 'info', '--app', 'motor-study-amplify-preview', '--env', 'preview');
assert.equal(info.EnvironmentName, 'preview');
const site = cli('amplifygen3', 'env', 'get', '--app', 'motor-study-amplify-preview', '--env', 'preview').Url;
const publicConfig = JSON.parse(readFileSync(new URL('../showcase.public.json', import.meta.url), 'utf8'));
assert.equal(publicConfig.backendUrl, info.BackendUrl, 'This seed is restricted to the existing showcase backend.');
const known = JSON.parse(readFileSync(new URL('../../.secrets/showcase-preview.json', import.meta.url), 'utf8')).participants;
const schedule = JSON.parse(readFileSync(new URL('../shared/experiment-days.json', import.meta.url), 'utf8'));
assert.equal(schedule.length, 10);
process.env.AWS_REGION = 'us-east-2';
const db = createClient(info.BackendUrl, { awsCredentialsProvider: fromIni({ profile: 'motor-study-demo' }) });
const checked = result => { if (result.error) throw new Error(`Showcase data request failed: ${result.error.code || 'unknown'}`); return result.data; };
const dashboard = owner => db.rpc('study_dashboard_v4', { p_owner: owner }).then(checked);
const prepared = [];
for (let index = 1; index <= 5; index++) {
  const participantId = `DEMO-${String(index).padStart(3, '0')}`;
  const identity = known.find(p => p.participantId === participantId);
  assert.ok(identity?.userId && identity.accessCode, 'Existing showcase identity is missing.');
  const enrolled = checked(await db.from('study_participants').select('participant_id').eq('owner_id', identity.userId).maybeSingle());
  assert.equal(enrolled?.participant_id, participantId);
  assert.equal(checked(await db.from('study_researchers').select('owner_id').eq('owner_id', identity.userId).maybeSingle()), null);
  const before = await dashboard(identity.userId);
  prepared.push({ identity, before, index, eligible: !['invited', 'withdrawn'].includes(before.status) });
}
const eligible = prepared.filter(p => p.eligible);
for (const [index, participant] of eligible.entries()) participant.target = index === eligible.length - 1 ? 10 : index + 1;
for (const p of prepared) console.log(`${p.identity.participantId}: ${p.before.status}; survey ${p.before.survey?.answered_count || (p.before.survey ? 2 : 0)}/8; ZIPs ${p.before.experiment_archives?.length || 0}/10; ${p.eligible ? `target at least ${p.target}/10, preserving existing records` : 'skipped: consent/withdrawal state is preserved'}`);
if (!apply) { console.log('Read-only plan complete. No study records or files changed.'); process.exit(0); }
if (!eligible.length) throw new Error('No consented active showcase participants; no records were changed.');
const stateDir = new URL('../../.secrets/', import.meta.url);
const stateFile = new URL('showcase-study-data-preview.json', stateDir);
mkdirSync(stateDir, { recursive: true, mode: 0o700 }); chmodSync(stateDir, 0o700);
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : { project: '336064787891', environment: 'preview', backendUrl: info.BackendUrl, synthetic: true, surveys: [], archives: [] };
assert.equal(state.project, '336064787891'); assert.equal(state.environment, 'preview'); assert.equal(state.backendUrl, info.BackendUrl);
const persist = () => { writeFileSync(stateFile, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 }); chmodSync(stateFile, 0o600); };
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
async function api(client, path, body, expected = 200, method = body ? 'POST' : 'GET') {
  const session = checked(await client.auth.getSession()).session; assert.ok(session);
  const response = await fetch(site + path, { method, headers: { Authorization: `Bearer ${session.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const result = await response.json();
  if (response.status !== expected) throw new Error(`${path}: ${response.status} ${result.detail || 'Study request failed.'}`);
  return result;
}
function fictionalArchive(participantId, session, participantIndex) {
  const metadata = { synthetic: true, study: 'MotorStudy showcase', participant_id: participantId, session_key: session.key, session_label: session.label, fictional_scheduled_date: session.date, timezone: session.timezone, sample_count: 64, note: 'Generated demonstration values, not measured EEG or scientific results.' };
  const samples = ['sample_index,time_ms,demo_channel_a,demo_channel_b', ...Array.from({ length: 64 }, (_, n) => `${n},${n * 20},${Math.sin((n + participantIndex + session.number) * 0.27).toFixed(4)},${Math.cos((n + participantIndex) * 0.19).toFixed(4)}`)].join('\n') + '\n';
  return makeZip([
    { name: 'README.txt', content: `FICTIONAL MOTORSTUDY SHOWCASE ARCHIVE\n\nParticipant: ${participantId}\nSession: ${session.label}\n\nAll values are generated for demonstrating upload and researcher-review workflows.\nThey are not measured EEG, original study records, or evidence of BCI performance.\nThe scheduled date is fictional; the app records the actual upload time separately.\n` },
    { name: 'session.json', content: JSON.stringify(metadata, null, 2) + '\n' },
    { name: 'synthetic-samples.csv', content: samples },
  ]);
}
let surveyChanges = 0, newFiles = 0, storedBytes = 0;
for (const item of eligible) {
  const { identity, before, index, target } = item;
  const client = createClient(info.BackendUrl, info.PublishableKey, { auth: { authMode: 'token', sessionStore: 'memory' } });
  checked(await client.auth.signIn.email({ email: identity.email, password: identity.accessCode }));
  let added = 0;
  try {
    const current = await api(client, '/api/me/'); assert.equal(current.participant_id, identity.participantId);
    if (!(current.survey?.complete === true || current.survey?.version === 2)) {
      const answers = Object.fromEntries(surveyQuestions.map((q, questionIndex) => [q.key, current.survey?.[q.key] ?? (1 + (index + questionIndex * 2) % 5)]));
      await api(client, '/api/me/survey/', answers);
      surveyChanges++; state.surveys.push({ participantId: identity.participantId, completedAt: new Date().toISOString(), preservedOriginal: !!current.survey }); persist();
    }
    let now = await api(client, '/api/me/');
    for (const session of schedule.slice(0, target)) {
      if (now.experiment_archives.some(a => a.day === session.key)) continue;
      const bytes = fictionalArchive(identity.participantId, session, index);
      const original_name = `fictional-showcase-${identity.participantId}-${session.key}.zip`;
      const upload = await api(client, '/api/me/experiment-archives/', { day: session.key, original_name, size: bytes.length }, 201);
      try {
        const sent = await fetch(upload.url, { method: 'PUT', headers: { 'Content-Type': 'application/zip', 'x-amz-server-side-encryption': 'AES256' }, body: bytes });
        assert.equal(sent.status, 200, 'Private showcase ZIP upload');
        const { archive } = await api(client, `/api/me/experiment-archives/${upload.session_id}/complete/`, {}, 201);
        assert.equal(archive.entry_count, 3); assert.equal(archive.size, bytes.length);
        state.archives.push({ participantId: identity.participantId, id: archive.id, day: archive.day, name: original_name, size: bytes.length, sha256: sha256(bytes), createdAt: archive.created_at }); persist();
        const download = await api(client, `/api/me/experiment-archives/${archive.id}/`);
        const received = await fetch(download.url); assert.equal(received.status, 200);
        assert.equal(sha256(Buffer.from(await received.arrayBuffer())), sha256(bytes), 'Saved showcase ZIP downloads exactly');
        added++; newFiles++; storedBytes += bytes.length;
      } catch (error) {
        // Cancels only this just-started session; completed receipts are never deleted by this route.
        await api(client, `/api/me/experiment-archives/${upload.session_id}/`, undefined, 200, 'DELETE').catch(() => {});
        throw error;
      }
      now = await api(client, '/api/me/');
    }
    const after = await api(client, '/api/me/');
    assert.equal(after.survey.complete, true);
    for (const question of surveyQuestions) if (before.survey?.[question.key] != null) assert.equal(after.survey[question.key], before.survey[question.key], 'Earlier survey answers remain unchanged');
    if (before.survey) assert.equal(after.survey.submitted_at, before.survey.submitted_at);
    assert.deepEqual(after.uploads, before.uploads, 'Earlier CSV records remain stored unchanged');
    assert.deepEqual(after.sharing, before.sharing, 'Sharing choices and aliases are preserved');
    for (const archive of before.experiment_archives || []) assert.deepEqual(after.experiment_archives.find(a => a.id === archive.id), archive, 'Earlier ZIP receipts remain unchanged');
    console.log(`Ready: ${identity.participantId} — survey 8/8; ZIPs ${after.experiment_archives.length}/10; ${added} small fictional ZIPs added.`);
  } finally { checked(await client.auth.signOut()); }
}
state.lastRunAt = new Date().toISOString(); persist();
console.log(`Complete: ${surveyChanges} missing/partial surveys completed; ${newFiles} fictional ZIPs added (${storedBytes} bytes). Existing answers, files, sharing choices and credentials preserved.`);
