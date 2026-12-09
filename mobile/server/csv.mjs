import { parse } from 'csv-parse/sync';

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
export class StudyError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export function validateUpload(body, participantId) {
  const { session_id, original_name, csv, synthetic_only } = body;
  if (synthetic_only !== true) throw new StudyError('Only fictional demo data is allowed.');
  if (typeof session_id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(session_id)) throw new StudyError('Use a session ID with 1–64 letters, numbers, hyphens, or underscores.');
  if (typeof original_name !== 'string' || original_name.length > 160 || /[\x00-\x1f\x7f/\\]/u.test(original_name) || !original_name.toLowerCase().endsWith('.csv')) throw new StudyError('Choose a printable CSV filename without a path, up to 160 characters.');
  if (typeof csv !== 'string' || csv.includes('\0') || csv.includes('\ufffd')) throw new StudyError('Use a valid UTF-8 CSV export.');
  const size = Buffer.byteLength(csv, 'utf8');
  if (!size || size > MAX_UPLOAD_BYTES) throw new StudyError('CSV files must be between 1 byte and 2 MB.');
  let headers;
  let rows;
  try {
    rows = parse(csv, {
      bom: true, skip_empty_lines: true, max_record_size: MAX_UPLOAD_BYTES,
      columns: columns => {
        headers = columns;
        if (new Set(columns).size !== columns.length) throw new Error('Duplicate columns');
        return columns;
      },
    });
  } catch { throw new StudyError('Use a valid CSV with unique headers and the same number of columns in each row.'); }
  const required = ['subject', 'session', 'window_balanced_accuracy', 'window_coverage', 'n_trials'];
  if (!headers || required.some(key => !headers.includes(key))) throw new StudyError('Use session_metrics.csv with subject, session, window_balanced_accuracy, window_coverage, and n_trials columns.');
  if (!rows.length || rows.length > 3) throw new StudyError('Upload one to three session rows.');
  const seen = new Set();
  const summary = rows.map(row => {
    if (row.subject !== participantId) throw new StudyError('Every subject must match your fictional participant ID.');
    if (!['OFF_nested', 'ON1', 'ON2'].includes(row.session) || seen.has(row.session)) throw new StudyError('Sessions must be unique and one of OFF_nested, ON1, ON2.');
    seen.add(row.session);
    const numeric = value => typeof value === 'string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim());
    const accuracy = Number(row.window_balanced_accuracy), coverage = Number(row.window_coverage), trials = Number(row.n_trials);
    if (![row.window_balanced_accuracy, row.window_coverage].every(numeric) || ![accuracy, coverage].every(value => Number.isFinite(value) && value >= 0 && value <= 1) || !/^\+?\d+$/.test(row.n_trials.trim()) || !Number.isInteger(trials) || trials < 1 || trials > 1000000) throw new StudyError('Accuracy and coverage must be finite values from 0 to 1; trials must be an integer from 1 to 1,000,000.');
    return { session: row.session, window_balanced_accuracy: accuracy, window_coverage: coverage, n_trials: trials };
  });
  return { session_id, original_name, raw_csv: csv, size, summary };
}
