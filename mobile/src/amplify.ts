import { createClient } from '@aws-amplifygen3/backend-client-js';
import { ApiError } from './errors';

let client: ReturnType<typeof createClient> | undefined;
let loginMarker: string | undefined;
export function backendClient() {
  const url = process.env.EXPO_PUBLIC_AMPLIFY_BACKEND_URL;
  const key = process.env.EXPO_PUBLIC_AMPLIFY_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('This build is missing its Amplify backend configuration.');
  // Sessions leave memory when this page closes. No privileged credentials enter this module.
  return client ??= createClient(url, key, {
    auth: { authMode: 'token', sessionStore: 'memory' },
    global: { fetch: async (input, init) => {
      const target = new URL(input instanceof Request ? input.url : input.toString());
      if (target.origin === new URL(url).origin && target.pathname === '/auth/sign-in/email' && (init?.method ?? (input instanceof Request ? input.method : 'GET')) === 'POST') {
        const payload = typeof init?.body === 'string' ? init.body : input instanceof Request ? await input.clone().text() : '';
        const { email, password } = payload ? JSON.parse(payload) : {};
        const alias = typeof email === 'string' && /^([a-z0-9][a-z0-9_-]{0,63})@participant-login\.invalid$/.exec(email);
        if (alias) return fetch('/api/auth/participant-login/', {
          method: 'POST', signal: init?.signal, cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ participant_id: alias[1], password }),
        });
      }
      return fetch(input, init);
    } },
  });
}
export async function amplifyRequest<T>(path: string, marker?: string, body?: object | FormData, method = body ? 'POST' : 'GET'): Promise<T> {
  const backend = backendClient();
  if (path === '/api/auth/login/') {
    const input = body as { participant_id: string; access_code: string; expected_role?: string };
    const id = input.participant_id.trim();
    let email: string;
    if (input.expected_role !== 'researcher' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) email = `${id.toLowerCase()}@participant-login.invalid`;
    else if (input.expected_role === 'researcher' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(id) && id.length <= 254) email = id.toLowerCase();
    else if (input.expected_role === 'researcher' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) email = `${id.toLowerCase()}@participants.invalid`;
    else throw new ApiError('Your sign-in details are incorrect.', 401);
    loginMarker = undefined;
    const { data, error } = await backend.auth.signIn.email({ email, password: input.access_code });
    if (error || !data.session) throw new ApiError(error?.status === 0 ? 'Cannot reach the study sign-in service. Please try again.' : 'Your sign-in details are incorrect.', error?.status || 401);
    const researcher = await backend.from('study_researchers').select('owner_id').maybeSingle();
    if (researcher.error) { await backend.auth.signOut(); throw new ApiError('Study enrollment could not be checked. Please try again.', 503); }
    if (input.expected_role === 'researcher' && !researcher.data) { await backend.auth.signOut(); throw new ApiError('This account does not have researcher access.', 403); }
    if (input.expected_role !== 'researcher' && researcher.data) { await backend.auth.signOut(); throw new ApiError('Use researcher sign-in for this account.', 403); }
    loginMarker = `${data.session.user.id}:${Date.now()}`;
    return { token: loginMarker, role: researcher.data ? 'researcher' : 'participant' } as T;
  }
  if (!marker || marker !== loginMarker) throw new ApiError('Your session ended. Please sign in again.', 401);
  if (path === '/api/auth/logout/') {
    const { error } = await backend.auth.signOut();
    if (error) throw new ApiError('Sign-out could not be completed. Please try again.', error.status || 503);
    loginMarker = undefined;
    return undefined as T;
  }
  const { data: { session }, error } = await backend.auth.getSession();
  if (error || !session || marker !== loginMarker) throw new ApiError('Your session ended. Please sign in again.', 401);
  let payload: object | undefined = body;
  if (body instanceof FormData) {
    const file = body.get('file');
    if (!(file instanceof Blob)) throw new ApiError('Amplify file uploads currently require the web app.', 400);
    if (file.size > 2097152) throw new ApiError('CSV files must be at most 2 MB.', 400);
    const bytes = await file.arrayBuffer();
    let csv;
    try { csv = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw new ApiError('Use a valid UTF-8 CSV export.', 400); }
    payload = { session_id: body.get('session_id'), synthetic_only: body.get('synthetic_only') === 'true', original_name: (file as File).name, csv };
  }
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 45000);
  try {
    const response = await fetch(path, {
      method, signal: abort.signal, cache: 'no-store',
      headers: { Authorization: `Bearer ${session.access_token}`, ...(payload ? { 'Content-Type': 'application/json' } : {}) },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    if (response.ok && response.headers.get('Content-Type') === 'application/octet-stream') return await response.blob() as T;
    const result = await response.json().catch(() => ({ detail: 'The study service returned an unexpected response.' }));
    if (!response.ok) throw new ApiError(result.detail || 'The study request failed.', response.status);
    return result as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new Error('Cannot reach the study service. Please try again.');
  } finally { clearTimeout(timer); }
}

// File bodies travel directly to private storage; the app API receives metadata only.
export async function uploadExperimentZip(day: string, file: File, marker: string, onProgress: (percent: number, verifying: boolean) => void, signal: AbortSignal) {
  let upload: { session_id: string; url: string } | undefined;
  const cancelled = () => { if (signal.aborted) throw new DOMException('Upload cancelled.', 'AbortError'); };
  try {
    cancelled();
    upload = await amplifyRequest<NonNullable<typeof upload>>('/api/me/experiment-archives/', marker, { day, original_name: file.name, size: file.size });
    for (let attempt = 0; ; attempt++) {
      cancelled();
      try {
        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          const abort = () => xhr.abort();
          const finish = (error?: Error) => { signal.removeEventListener('abort', abort); error ? reject(error) : resolve(); };
          xhr.open('PUT', upload!.url); xhr.timeout = 3600000;
          xhr.setRequestHeader('Content-Type', 'application/zip');
          xhr.setRequestHeader('x-amz-server-side-encryption', 'AES256');
          xhr.upload.onprogress = event => onProgress(Math.min(100, Math.floor(event.loaded * 100 / file.size)), false);
          xhr.onload = () => finish(xhr.status >= 200 && xhr.status < 300 ? undefined : new Error('The ZIP transfer failed. Please retry.'));
          xhr.onerror = xhr.ontimeout = () => finish(new Error('The ZIP transfer lost its connection. Please retry.'));
          xhr.onabort = () => finish(new DOMException('Upload cancelled.', 'AbortError'));
          signal.addEventListener('abort', abort, { once: true });
          if (signal.aborted) { finish(new DOMException('Upload cancelled.', 'AbortError')); return; }
          xhr.send(file);
        });
        break;
      } catch (error) { cancelled(); if (attempt >= 2) throw error; onProgress(0, false); }
    }
    cancelled(); onProgress(100, true);
    // Completion is idempotent if its first response is lost after the receipt was saved.
    try { return await amplifyRequest(`/api/me/experiment-archives/${upload.session_id}/complete/`, marker, {}); }
    catch (error) { if (error instanceof ApiError) throw error; return await amplifyRequest(`/api/me/experiment-archives/${upload.session_id}/complete/`, marker, {}); }
  } catch (error) {
    if (upload) await amplifyRequest(`/api/me/experiment-archives/${upload.session_id}/`, marker, undefined, 'DELETE').catch(() => {});
    throw error;
  }
}

export async function requestResearcherPasswordReset(email: string) {
  const address = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address) || address.length > 254 || address.endsWith('@participants.invalid')) throw new Error('Enter your researcher email address to receive a password-setup link.');
  const { error } = await backendClient().auth.requestPasswordReset({ email: address, redirectTo: window.location.origin + '/?auth=reset' });
  if (error) throw new Error('The password link could not be requested. Please try again shortly.');
}
export async function requestParticipantAccessCode(participantId: string) {
  const participant_id = participantId.trim().toUpperCase();
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(participant_id)) throw new Error('Enter your participant username to request an access-code link.');
  const result = await fetch('/api/auth/participant-reset/', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ participant_id }), cache: 'no-store',
  });
  if (!result.ok) throw new Error('The access-code link could not be requested. Please try again shortly.');
}
export async function resetStudyPassword(token: string, newPassword: string) {
  if (!token || token.length > 4096) throw new Error('This link is invalid. Request a new link from sign-in.');
  const { error } = await backendClient().auth.resetPassword({ token, newPassword });
  if (error) throw new Error('This link has expired or could not be used. Request a new link from sign-in.');
}
