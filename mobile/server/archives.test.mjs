import test from 'node:test';
import assert from 'node:assert/strict';
import { validateArchiveDetails, validateStoredZip, MAX_ARCHIVE_BYTES } from './archives.mjs';
import { makeZip } from './zip-fixture.mjs';
const validate = bytes => validateStoredZip(async (start, end) => bytes.subarray(start, end), bytes.length);
test('accepts ZIP structure without experiment analysis or the removed checkbox', async () => {
  const zip = makeZip();
  assert.deepEqual(validateArchiveDetails({ day: 'offline_day1', original_name: 'experiment.zip', size: zip.length }), { day: 'offline_day1', original_name: 'experiment.zip', size: zip.length });
  assert.deepEqual(await validate(zip), { entry_count: 1 });
});
test('rejects malformed ZIPs, unsafe paths, symlinks, duplicate names and invalid day/size', async () => {
  const good = makeZip();
  for (const zip of [Buffer.from('not zip'), good.subarray(0, good.length - 8), makeZip([]), makeZip([{ name: '../escape', content: 'no' }]), makeZip([{ name: 'link', content: 'outside', mode: 0o120777 }]), makeZip([{ name: 'a', content: 'one' }, { name: 'A', content: 'two' }])]) await assert.rejects(() => validate(zip));
  for (const change of [{ day: 'all' }, { size: MAX_ARCHIVE_BYTES + 1 }, { size: '100' }, { original_name: '../file.zip' }, { original_name: 'data.csv' }]) assert.throws(() => validateArchiveDetails({ day: 'online_day1', original_name: 'data.zip', size: 100, ...change }));
});
test('validates a ZIP larger than 50 MB while reading only its metadata', async () => {
  const zip = makeZip([{ name: 'experiment/data.bin', content: Buffer.alloc(52 * 1024 * 1024, 7), store: true }]);
  let read = 0;
  const result = await validateStoredZip(async (start, end) => { read += end - start; return zip.subarray(start, end); }, zip.length);
  assert.equal(result.entry_count, 1); assert.ok(zip.length > 50 * 1024 * 1024); assert.ok(read < 128 * 1024);
});
