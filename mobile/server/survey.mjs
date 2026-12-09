import { readFileSync } from 'node:fs';
import { StudyError } from './csv.mjs';
// Literal URL lets the Node adapter include the same question bank used by the interface.
export const surveyQuestions = JSON.parse(readFileSync(new URL('../shared/survey.json', import.meta.url), 'utf8'));
export function validateSurvey(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new StudyError('Answer all eight survey questions.');
  const answers = {};
  for (const question of surveyQuestions) {
    const value = body[question.key];
    if (!Number.isInteger(value) || value < 1 || value > 5) throw new StudyError('Choose a response from 1 to 5 for all eight questions.');
    answers[question.key] = value;
  }
  return answers;
}
