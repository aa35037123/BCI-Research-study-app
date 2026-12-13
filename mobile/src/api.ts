export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://localhost:8000').replace(/\/$/, '');
export const AMPLIFY_MODE = process.env.EXPO_PUBLIC_BACKEND_MODE === 'amplify';
import { ApiError } from './errors';
export { ApiError } from './errors';

export type Task = { id: number; code: 'briefing' | 'survey' | 'upload'; title: string; completed_at: string | null };
export type Survey = { focus: number; comfort: number; submitted_at: string; imagery_clarity?: number | null; instruction_clarity?: number | null; mental_effort?: number | null; fatigue?: number | null; confidence?: number | null; ease_of_use?: number | null; version?: number; expanded_at?: string | null; answered_count?: number; question_count?: number; complete?: boolean };
export type SessionSummary = { session: string; window_balanced_accuracy: number; window_coverage: number; n_trials: number };
export type Upload = { id: string; session_id: string; created_at: string; original_name: string; file_type: string; size: number; summary: SessionSummary[] };
export type ExperimentDay = `${'offline' | 'online'}_day${1 | 2 | 3 | 4 | 5}`;
export type ExperimentSession = { key: ExperimentDay; label: string; kind: 'offline' | 'online'; number: number; date: string; starts: string; ends: string; timezone: string };
export type ExperimentArchive = { id: string; day: ExperimentDay; created_at: string; original_name: string; file_type: 'application/zip'; size: number; entry_count: number; etag: string };
export type Metric = { key: string; label: string; suppressed: boolean; value: number | null; participant_count: number | null; message?: string; period: { start: string; end: string; timezone: string } };
export type Community = { minimum_group_size: number; cohort: string; period: Metric['period']; metrics: Metric[] };
export type CommunityCard = { alias: string; survey: { answered_count: number; question_count: number; completion_rate: number; completed: boolean }; results: SessionSummary[] };
export type Forum = { minimum_group_size: number; suppressed: boolean; message?: string; participant_count: number | null; survey_completed_count: number | null; survey_completion_rate: number | null; cards: CommunityCard[] };
export type Dashboard = { participant_id: string; status: 'invited' | 'consented' | 'active' | 'completed' | 'withdrawn'; joined_at: string; tasks: Task[]; survey: Survey | null; uploads: Upload[]; upload_limit_bytes: number; experiment_archives?: ExperimentArchive[]; experiment_schedule?: ExperimentSession[]; experiment_upload_limit_bytes?: number; community?: Community; forum?: Forum; sharing?: { enabled: boolean; alias: string } };


function errorText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(errorText).join(' ');
  if (value && typeof value === 'object') return Object.entries(value).map(([key, message]) => `${key === 'detail' || key === 'non_field_errors' ? '' : key + ': '}${errorText(message)}`).join('\n');
  return 'Something went wrong. Please try again.';
}

export async function request<T>(path: string, token?: string, body?: object | FormData, method = body ? 'POST' : 'GET'): Promise<T> {
  if (AMPLIFY_MODE) return (await import('./amplify')).amplifyRequest<T>(path, token, body, method);
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 15000);
  try {
    const multipart = body instanceof FormData;
    const response = await fetch(API_URL + path, {
      method, signal: abort.signal,
      headers: { ...(token ? { Authorization: `Token ${token}` } : {}), ...(!multipart && body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: multipart ? body : JSON.stringify(body) } : {}),
    });
    if (response.status === 204) return undefined as T;
    const data = await response.json().catch(() => ({ detail: `The server returned an unexpected response (${response.status}).` }));
    if (!response.ok) throw new ApiError(errorText(data), response.status);
    return data as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new Error('Cannot reach the study server. Check your connection and EXPO_PUBLIC_API_URL, then try again.');
  } finally { clearTimeout(timeout); }
}
