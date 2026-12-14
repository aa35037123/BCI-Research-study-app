import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { handle } from './handler.mjs';

test('HTTP server supports hosting-normalized routes and denies anonymous study requests', async () => {
  const server = createServer(handle);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    for (const path of ['/api/health', '/api/health/', '/']) {
      const response = await fetch(origin + path);
      assert.equal(response.status, 200);
      assert.equal((await response.json()).mode, 'synthetic-demo');
    }
    for (const path of ['/api/me', '/api/me/', '/api/research', '/api/research/']) {
      const response = await fetch(origin + path);
      assert.equal(response.status, 401);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      assert.deepEqual(await response.json(), { detail: 'Please sign in again.' });
    }
    for (const path of ['/api/auth/participant-login', '/api/auth/participant-reset']) {
      const response = await fetch(origin + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify({ participant_id: 'invalid@username', password: 'irrelevant' }),
      });
      assert.equal(response.status, 400);
      assert.equal(response.headers.get('x-amplifygen3-set-session'), null);
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
});
