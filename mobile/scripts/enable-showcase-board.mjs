// The owner requested pseudonymous result cards for the five fictional showcase participants.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createClient } from '@aws-amplifygen3/backend-client-js';
import { fromIni } from '@aws-sdk/credential-providers';

if (!process.argv.includes('--approved-showcase-sharing')) throw new Error('Requires the owner to request community sharing for these five fictional showcase participants.');
const aws = '/home/aa35037123/.local/bin/aws';
const flags = ['--region', 'us-east-2', '--profile', 'motor-study-demo', '--output', 'json'];
const cli = (...args) => JSON.parse(execFileSync(aws, [...args, ...flags], { encoding: 'utf8' }));
assert.equal(cli('sts', 'get-caller-identity').Account, '336064787891');
const info = cli('amplifygen3', 'backend', 'info', '--app', 'motor-study-amplify-preview', '--env', 'preview');
assert.equal(info.EnvironmentName, 'preview');
process.env.AWS_REGION = 'us-east-2';
const db = createClient(info.BackendUrl, { awsCredentialsProvider: fromIni({ profile: 'motor-study-demo' }) });
const state = JSON.parse(readFileSync(new URL('../../.secrets/showcase-preview.json', import.meta.url), 'utf8'));
assert.equal(state.environment, 'preview'); assert.equal(state.project, '336064787891');
function checked(result) { if (result.error) throw new Error(`Board setup failed: ${result.error.code}`); return result.data; }
for (let i = 1; i <= 5; i++) {
  const id = `DEMO-${String(i).padStart(3, '0')}`;
  const known = state.participants.find(p => p.participantId === id); assert.ok(known?.userId);
  const row = checked(await db.from('study_participants').select('participant_id,synthetic_only,withdrawn_at').eq('owner_id', known.userId).single());
  assert.equal(row.participant_id, id); assert.equal(row.synthetic_only, true);
  if (row.withdrawn_at) { console.log(`Preserved withdrawal: ${id} will not be shared.`); continue; }
  checked(await db.rpc('study_action_v2', { p_owner: known.userId, p_action: 'sharing', p_body: { share: true } }));
  console.log(`Enabled pseudonymous result sharing for fictional showcase participant ${id}; private answers and original files remain protected.`);
}
const board = checked(await db.rpc('study_forum'));
console.log(`Board: ${board.suppressed ? 'suppressed below privacy threshold' : board.cards.length + ' contributor cards'}. Existing answers and study records were preserved.`);
