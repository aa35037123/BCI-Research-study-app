import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSurvey, surveyQuestions } from './survey.mjs';

test('expanded survey rejects incomplete, non-integer, and out-of-range responses', () => {
  const complete = Object.fromEntries(surveyQuestions.map(q => [q.key, 4]));
  assert.equal(surveyQuestions.length, 8);
  assert.deepEqual(validateSurvey({ ...complete, owner_id: 'cannot-override-identity' }), complete);
  for (const key of Object.keys(complete)) {
    for (const bad of [undefined, null, true, '4', 0, 6, 1.5, NaN, Infinity]) assert.throws(() => validateSurvey({ ...complete, [key]: bad }));
  }
  for (const invalid of [null, [], {}, { focus: 3, comfort: 4 }]) assert.throws(() => validateSurvey(invalid));
});
