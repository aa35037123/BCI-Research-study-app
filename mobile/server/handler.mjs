// Server entrypoint only. Never import this module from the Expo application.
import { createClient } from '@aws-amplifygen3/backend-client-js';
import { fromNodeProviderChain } from '@aws-sdk/credential-providers';
import { StudyError, validateUpload } from './csv.mjs';
import { validateSurvey } from './survey.mjs';
import { archiveStorage } from './archive-storage.mjs';
import { enrollParticipant } from './enrollment.mjs';

let admin;
function service() {
  // Amplify injects the environment role; local operator tools must use their named profile.
  return admin ??= createClient(process.env.AMPLIFY_BACKEND_URL, { awsCredentialsProvider: fromNodeProviderChain() });
}
function checked(result) {
  if (result.error) {
    const code = result.error.code;
    if (code === '23505' || code === 'WRITE_CONFLICT') throw new StudyError('This survey, session, or experiment day has already been submitted.', 409);
    if (code === 'P0002') throw new StudyError('Upload not found.', 404);
    if (code === '42501') throw new StudyError('Consent is required. Withdrawn participants cannot submit study data.', 403);
    if (code === '22023' || code === '23514') throw new StudyError('The submission is invalid. Check your responses and try again.');
    // Do not expose SQL, auth tokens, or backend error details to participants.
    console.error('Study backend request failed', { code, requestId: result.error.requestId });
    throw new StudyError('The study service could not complete this request. Please try again.', 503);
  }
  return result.data;
}
async function identity(req) {
  const bearer = /^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1];
  if (!bearer || bearer.length > 16384) throw new StudyError('Please sign in again.', 401);
  // The backend validates this JWT. Never decode an unverified token to authorize a caller.
  const user = createClient(process.env.AMPLIFY_BACKEND_URL, process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY, { webTokenProvider: () => bearer });
  const [participant, researcher] = await Promise.all([
    user.from('study_participants').select('owner_id,participant_id').maybeSingle(),
    user.from('study_researchers').select('owner_id').maybeSingle(),
  ]);
  if (participant.error || researcher.error) throw new StudyError('Your session could not be verified. Please sign in again.', 401);
  if (researcher.data) return { owner: researcher.data.owner_id, researcher: true };
  if (participant.data) return { owner: participant.data.owner_id, participantId: participant.data.participant_id, researcher: false };
  throw new StudyError('This login has not been enrolled in the fictional study.', 403);
}
async function readBody(req, limit = 13 * 1024 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new StudyError('The request is too large.', 413);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new StudyError('Send a valid JSON submission.'); }
}
async function participantAuth(req, res, reset) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw new StudyError('Send a JSON request.', 415);
  let callback;
  if (reset) {
    try { callback = new URL('/?auth=participant-reset', req.headers.origin); }
    catch { throw new StudyError('Request the link from the study sign-in page.', 400); }
    if (callback.protocol !== 'https:' && !(callback.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(callback.hostname))) {
      throw new StudyError('Request the link from the study sign-in page.', 400);
    }
  }
  const body = await readBody(req, 4096);
  const id = typeof body?.participant_id === 'string' ? body.participant_id.trim() : '';
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) throw new StudyError('Enter a valid participant username.', 400);
  // Escape LIKE wildcards so usernames are matched literally, case-insensitively.
  const pattern = id.replaceAll('_', '\\_');
  const participant = checked(await service().from('study_participants').select('owner_id').ilike('participant_id', pattern).maybeSingle());
  const login = participant && checked(await service().from('study_participant_login_emails').select('email').eq('owner_id', participant.owner_id).maybeSingle());
  const backend = process.env.AMPLIFY_BACKEND_URL;
  const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
  if (reset) {
    if (login) {
      // Amplify validates the callback against its trusted frontend origins.
      const auth = createClient(backend, key, { auth: { authMode: 'token', sessionStore: 'memory' } }).auth;
      const { error } = await auth.requestPasswordReset({ email: login.email, redirectTo: callback.href });
      if (error && error.status !== 429) console.error('Participant access-code email request failed', { code: error.code });
    }
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  if (typeof body.password !== 'string' || !body.password || body.password.length > 256) throw new StudyError('Your sign-in details are incorrect.', 401);
  const upstream = await fetch(new URL('/auth/sign-in/email', backend), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { apikey: key, 'Content-Type': 'application/json', Origin: new URL(backend).origin, 'X-AmplifyGen3-Session': '' },
    body: JSON.stringify({ email: login?.email ?? `${id.toLowerCase()}@participants.invalid`, password: body.password }),
  });
  if (!upstream.ok) throw new StudyError(upstream.status === 429 ? 'Too many attempts. Try again shortly.' : 'Your sign-in details are incorrect.', upstream.status === 429 ? 429 : upstream.status >= 500 ? 503 : 401);
  const result = await upstream.json();
  const session = upstream.headers.get('X-AmplifyGen3-Set-Session');
  if (!participant || result.user?.id !== participant.owner_id || !session) throw new StudyError('Your sign-in details are incorrect.', 401);
  res.setHeader('X-AmplifyGen3-Set-Session', session);
  // The SDK uses the session header to retrieve the signed-in user's own session.
  res.end(JSON.stringify({ user: { ...result.user, email: `${id.toLowerCase()}@participants.invalid` } }));
}
export async function handle(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', 'application/json');
  try {
    // Hosting normalizes away trailing slashes before forwarding to Node.
    const pathname = new URL(req.url, 'http://study.local').pathname;
    const path = pathname.endsWith('/') ? pathname : pathname + '/';
    if ((path === '/api/health/' || path === '/') && req.method === 'GET') { res.end(JSON.stringify({ status: 'ok', mode: 'synthetic-demo' })); return; }
    if (req.method === 'POST' && (path === '/api/auth/participant-login/' || path === '/api/auth/participant-reset/')) {
      await participantAuth(req, res, path === '/api/auth/participant-reset/');
      return;
    }
    const who = await identity(req);
    const archives = /^\/api\/(me|research)\/experiment-archives\/([0-9a-f-]{36})(?:\/(complete))?\/$/.exec(path);
    if (archives) {
      const researcher = archives[1] === 'research';
      if (researcher && !who.researcher) throw new StudyError('Researcher access is required.', 403);
      if (!researcher && who.researcher) throw new StudyError('Use the researcher desk.', 403);
      const store = archiveStorage(service(), checked);
      if (req.method === 'GET' && !archives[3]) { res.end(JSON.stringify(await store.download(who.owner, archives[2], researcher))); return; }
      if (req.method === 'DELETE' && !researcher && !archives[3]) { res.end(JSON.stringify(await store.cancel(who.owner, archives[2]))); return; }
      if (req.method === 'POST' && !researcher && archives[3] === 'complete') { const archive = await store.complete(who.owner, archives[2]); res.statusCode = 201; res.end(JSON.stringify({ archive })); return; }
      throw new StudyError('Method not allowed.', 405);
    }
    if (path.startsWith('/api/research/')) {
      if (!who.researcher) throw new StudyError('Researcher access is required.', 403);
      if (path === '/api/research/participants/' && req.method === 'POST') {
        res.end(JSON.stringify(await enrollParticipant(service(), await readBody(req, 4096), checked)));
        return;
      }
      if (req.method !== 'GET') throw new StudyError('Method not allowed.', 405);
      const download = /^\/api\/research\/uploads\/([0-9a-f-]{36})\/$/.exec(path);
      if (download) {
        const upload = checked(await service().from('study_uploads').select('raw_csv,original_name').eq('id', download[1]).maybeSingle());
        if (!upload) throw new StudyError('Upload not found.', 404);
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(upload.original_name)}`);
        res.end(upload.raw_csv); return;
      }
      if (path !== '/api/research/') throw new StudyError('Not found.', 404);
      const participants = checked(await service().from('study_participants').select('owner_id,participant_id,joined_at,consented_at,withdrawn_at,briefing_completed_at').order('participant_id'));
      const records = await Promise.all(participants.map(p => service().rpc('study_dashboard_v4', { p_owner: p.owner_id }).then(checked)));
      res.end(JSON.stringify({ participants: records })); return;
    }
    if (who.researcher) throw new StudyError('Use the researcher desk for this login.', 403);
    if (path === '/api/me/' && req.method === 'GET') {
      res.end(JSON.stringify(checked(await service().rpc('study_dashboard_v4', { p_owner: who.owner })))); return;
    }
    if (req.method !== 'POST') throw new StudyError('Not found.', 404);
    const body = await readBody(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new StudyError('Send a valid study submission.');
    if (path === '/api/me/experiment-archives/') {
      res.statusCode = 201;
      res.end(JSON.stringify(await archiveStorage(service(), checked).start(who.owner, body))); return;
    }
    const actions = { '/api/me/consent/': 'consent', '/api/me/withdraw/': 'withdraw', '/api/me/tasks/1/complete/': 'briefing', '/api/me/survey/': 'survey', '/api/me/uploads/': 'upload', '/api/me/community-sharing/': 'sharing' };
    const action = actions[path];
    if (!action) throw new StudyError('Not found.', 404);
    const payload = action === 'upload' ? validateUpload(body, who.participantId) : action === 'survey' ? validateSurvey(body) : body;
    const data = checked(await service().rpc('study_action_v2', { p_owner: who.owner, p_action: action, p_body: payload }));
    res.end(JSON.stringify(data));
  } catch (error) {
    if (!(error instanceof StudyError)) console.error('Study storage request failed', { code: error.name, requestId: error.$metadata?.requestId });
    res.statusCode = error instanceof StudyError ? error.status : 503;
    res.end(JSON.stringify({ detail: error instanceof StudyError ? error.message : 'The study service is temporarily unavailable.' }));
  }
}
