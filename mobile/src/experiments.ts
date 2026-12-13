import type { ExperimentSession } from './api';
import sessions from '../shared/experiment-days.json';

export const EXPERIMENT_DAYS = sessions as ExperimentSession[];
export function sessionSchedule(session: ExperimentSession) {
  // Calendar appointments use the schedule's stated time zone, never the viewer's device zone.
  const date = new Date(session.date + 'T12:00:00Z');
  const monthDay = date.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', timeZone: 'UTC' });
  const weekday = date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
  return `${monthDay} ${weekday} · ${session.starts}–${session.ends}`;
}
