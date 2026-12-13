// Pure CSV formatting, shared by the authenticated researcher UI and security tests.
function cell(value) {
  const text = String(value ?? '');
  const safe = typeof value === 'string' && (/^\s*[=+\-@]/u.test(text) || /^[\t\r\n]/u.test(text)) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}
/** @param {import('../src/api').Dashboard[]} participants @param {string[]} questionKeys */
export function surveyCsv(participants, questionKeys, defaultSessionCount = 10) {
  const headers = ['participant_id', 'status', 'joined_at', 'survey_submitted_at', 'survey_updated_at', 'survey_answered', 'survey_questions', 'survey_complete', 'experiment_uploaded', 'experiment_required', ...questionKeys];
  const rows = participants.map(p => [p.participant_id, p.status, p.joined_at, p.survey?.submitted_at, p.survey?.expanded_at, p.survey ? p.survey.answered_count ?? 2 : 0, questionKeys.length, p.survey?.complete === true || p.survey?.version === 2, p.experiment_archives?.length || 0, p.experiment_schedule?.length || defaultSessionCount, ...questionKeys.map(key => p.survey?.[key] ?? '')]);
  return [headers, ...rows].map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
