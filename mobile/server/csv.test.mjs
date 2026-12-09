import test from 'node:test';
import assert from 'node:assert/strict';
import { validateUpload, MAX_UPLOAD_BYTES } from './csv.mjs';

const headers = 'subject,session,window_balanced_accuracy,window_coverage,n_trials\n';
const valid = { session_id: 'synthetic-01', original_name: 'metrics.csv', synthetic_only: true, csv: headers + 'DEMO-001,ON1,0.54,0.8,24\n' };
test('accepts a quoted UTF-8 synthetic export and preserves its private original', () => {
  const csv = '\ufeff' + headers + '"DEMO-001",ON1,5.4e-1,0.8,24\n';
  const upload = validateUpload({ ...valid, csv }, 'DEMO-001');
  assert.equal(upload.raw_csv, csv);
  assert.equal(upload.size, Buffer.byteLength(csv));
  assert.deepEqual(upload.summary, [{ session: 'ON1', window_balanced_accuracy: 0.54, window_coverage: 0.8, n_trials: 24 }]);
});
test('rejects cross-participant data, malformed CSV, duplicate sessions, and invalid metrics', () => {
  for (const csv of [
    headers + 'DEMO-002,ON1,0.54,0.8,24\n',
    headers + 'DEMO-001,ON1,0.54,0.8\n',
    valid.csv + 'DEMO-001,ON1,0.6,0.8,24\n',
    headers + 'DEMO-001,ON3,0.54,0.8,24\n',
    headers + 'DEMO-001,ON1,NaN,0.8,24\n',
    headers + 'DEMO-001,ON1,1.1,0.8,24\n',
    headers + 'DEMO-001,ON1,,0.8,24\n',
    headers + 'DEMO-001,ON1,0.54,0.8,1.5\n',
    headers + 'DEMO-001,ON1,0.54,0.8,1000001\n',
    'subject,session,window_balanced_accuracy,window_coverage,n_trials,n_trials\nDEMO-001,ON1,0.5,0.8,2,3',
    'not a CSV\0', '', 'a'.repeat(MAX_UPLOAD_BYTES + 1),
  ]) assert.throws(() => validateUpload({ ...valid, csv }, 'DEMO-001'));
});
test('rejects unsafe filenames, oversized uploads, non-synthetic declarations and invalid session IDs', () => {
  for (const override of [{ original_name: '../metrics.csv' }, { original_name: 'model.pkl' }, { original_name: 'a\n.csv' }, { synthetic_only: false }, { synthetic_only: 'true' }, { session_id: '../abc' }]) {
    assert.throws(() => validateUpload({ ...valid, ...override }, 'DEMO-001'));
  }
});
