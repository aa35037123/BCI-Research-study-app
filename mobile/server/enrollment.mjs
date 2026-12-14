import { randomBytes } from 'node:crypto';
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server';
import { StudyError } from './csv.mjs';

export async function enrollParticipant(db, body, checked) {
  const username = typeof body?.username === 'string' ? body.username.trim() : '';
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(username) ||
      !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254 || email.endsWith('.invalid')) {
    throw new StudyError('Enter a valid username and delivery email.');
  }
  const taken = checked(await db.from('study_participants').select('owner_id').ilike('participant_id', username.replaceAll('_', '\\_')).maybeSingle());
  const admin = createServerAdmin({ baseUrl: process.env.AMPLIFY_BACKEND_URL + '/auth' });
  // Exact email matching is essential: the admin search uses "contains".
  let user;
  for (let offset = 0; ; offset += 100) {
    const listed = await admin.listUsers({ search: { field: 'email', value: email }, limit: 100, offset, sortBy: 'email' });
    if (listed.error) throw new StudyError('Could not check the Auth account. Please retry.', 503);
    user = listed.data.users.find(u => u.email.toLowerCase() === email);
    if (user || offset + listed.data.users.length >= listed.data.total) break;
    if (!listed.data.users.length) throw new StudyError('Could not finish checking the Auth account. Please retry.', 503);
  }
  if (taken && taken.owner_id !== user?.id) throw new StudyError('This username is already enrolled.', 409);
  if (!user) {
    const created = await admin.createUser({ email, password: randomBytes(32).toString('base64url'), name: username });
    if (created.error || !created.data.user) throw new StudyError('Could not create the Auth account. Retry to link it if it already exists.', 409);
    user = created.data.user;
  }
  // Auth creation and SQL are separate operations. A retry safely links an
  // existing account without resetting its password or changing its role.
  checked(await db.rpc('study_enroll_participant', { p_owner: user.id, p_username: username, p_email: email }));
  return { username, enrolled: true };
}
