export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://localhost:8000').replace(/\/$/, '');

export type Task = { id: number; code: 'briefing' | 'survey' | 'upload'; title: string; completed_at: string | null };
export type Survey = { focus: number; comfort: number; submitted_at: string };
export type SessionSummary = { session: string; window_balanced_accuracy: number; window_coverage: number; n_trials: number };
export type Upload = { id: string; session_id: string; created_at: string; original_name: string; file_type: string; size: number; summary: SessionSummary[] };
export type Metric = { key: string; label: string; suppressed: boolean; value: number | null; participant_count: number | null; message?: string; period: { start: string; end: string; timezone: string } };
export type Community = { minimum_group_size: number; cohort: string; period: Metric['period']; metrics: Metric[] };
export type Dashboard = { participant_id: string; status: 'invited' | 'consented' | 'active' | 'completed' | 'withdrawn'; joined_at: string; tasks: Task[]; survey: Survey | null; uploads: Upload[]; upload_limit_bytes: number; community: Community };

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

function errorText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(errorText).join(' ');
  if (value && typeof value === 'object') return Object.entries(value).map(([key, message]) => `${key === 'detail' || key === 'non_field_errors' ? '' : key + ': '}${errorText(message)}`).join('\n');
  return 'Something went wrong. Please try again.';
}

export async function request<T>(path: string, token?: string, body?: object | FormData, method = body ? 'POST' : 'GET'): Promise<T> {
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
