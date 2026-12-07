"""Read the existing bci.pipeline session_metrics.csv export, without importing bci."""
import csv
import io
import math

from rest_framework.exceptions import ValidationError

REQUIRED_COLUMNS = {'subject', 'session', 'window_balanced_accuracy', 'window_coverage', 'n_trials'}
SESSIONS = {'OFF_nested', 'ON1', 'ON2'}


def parse_session_metrics(content, participant_id):
    try:
        text = content.decode('utf-8-sig')
        if '\x00' in text:
            raise ValueError('Binary content is not supported.')
        reader = csv.DictReader(io.StringIO(text), strict=True)
        columns = reader.fieldnames or []
        if not REQUIRED_COLUMNS.issubset(columns) or len(columns) != len(set(columns)):
            raise ValueError('Use session_metrics.csv with subject, session, window_balanced_accuracy, window_coverage, and n_trials columns.')
        summaries = []
        seen = set()
        for row in reader:
            if len(summaries) >= 3 or None in row or any(v is None for v in row.values()):
                raise ValueError('Upload one participant with at most one row per session (OFF_nested, ON1, ON2).')
            if row['subject'] != participant_id:
                raise ValueError('Every subject must match your fictional participant ID. Do not upload the original study records.')
            session = row['session']
            if session not in SESSIONS or session in seen:
                raise ValueError('Sessions must be unique and one of OFF_nested, ON1, ON2.')
            seen.add(session)
            accuracy, coverage = float(row['window_balanced_accuracy']), float(row['window_coverage'])
            trials = int(row['n_trials'])
            if not all(math.isfinite(v) and 0 <= v <= 1 for v in [accuracy, coverage]) or not 1 <= trials <= 1000000:
                raise ValueError('Accuracy and coverage must be finite values from 0 to 1; n_trials must be a positive integer up to 1,000,000.')
            summaries.append({'session': session, 'window_balanced_accuracy': accuracy, 'window_coverage': coverage, 'n_trials': trials})
        if not summaries:
            raise ValueError('The export contains no session rows.')
        return summaries
    except (UnicodeDecodeError, csv.Error, ValueError, OverflowError) as exc:
        raise ValidationError({'file': str(exc) if isinstance(exc, ValueError) else 'Use a valid UTF-8 session_metrics.csv export.'}) from exc
