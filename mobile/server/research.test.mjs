import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'csv-parse/sync';
import { surveyCsv } from '../shared/research-export.mjs';

const keys = ['focus', 'comfort', 'imagery_clarity', 'instruction_clarity', 'mental_effort', 'fatigue', 'confidence', 'ease_of_use'];
test('researcher export preserves original responses and leaves unanswered expanded questions blank', () => {
  const rows = parse(surveyCsv([
    { participant_id: 'DEMO-001', status: 'active', joined_at: '2026-12-01', survey: { focus: 3, comfort: 4, submitted_at: '2026-12-02', answered_count: 2, version: 1 }, experiment_archives: [], uploads: [], tasks: [] },
    { participant_id: 'DEMO-002', status: 'active', joined_at: '2026-12-01', survey: null, experiment_archives: [], uploads: [], tasks: [] },
  ], keys), { columns: true, skip_empty_lines: true });
  assert.equal(rows.length, 2); assert.equal(rows[0].focus, '3'); assert.equal(rows[0].comfort, '4'); assert.equal(rows[0].imagery_clarity, '');
  assert.equal(rows[0].survey_answered, '2'); assert.equal(rows[0].survey_complete, 'false'); assert.equal(rows[1].survey_answered, '0');
  assert.equal(rows[0].experiment_required, '10'); assert.equal(rows[1].survey_submitted_at, '');
  assert.equal('access_code' in rows[0], false); assert.equal('original_name' in rows[0], false); assert.equal('owner_id' in rows[0], false);
});
test('researcher CSV quotes special characters and prevents spreadsheet formula injection', () => {
  const participant = { participant_id: '=HYPERLINK("https://invalid", "x")', status: 'active', joined_at: '2026-12-01', survey: null, uploads: [], tasks: [] };
  const result = parse(surveyCsv([participant], keys), { columns: true });
  assert.equal(result[0].participant_id, "'" + participant.participant_id);
  for (const id of [' +1', '-1', '@SUM(A1)', '\tformula', '\rformula']) {
    const row = parse(surveyCsv([{ ...participant, participant_id: id }], keys), { columns: true });
    assert.equal(row[0].participant_id, "'" + id);
  }
});
