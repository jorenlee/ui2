import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';

const source = stripTypeScriptTypes(readFileSync(new URL('../server/api/auth/callback.get.ts', import.meta.url), 'utf8'))
  .replace(/^import .+;?\r?$/gm, '')
  .replace('export default', 'return');
const callback = new Function('createHmac', 'defineEventHandler', 'getQuery', 'useRuntimeConfig', '$fetch', 'sendRedirect', 'createError', source)(
  createHmac, handler => handler, event => event.query,
  () => ({ public: { googleClientId: 'test-client' }, googleClientSecret: 'test-only', authSecret: 'test-only-secret' }),
  async url => url.includes('/token') ? { access_token: 'test-token' } : { sub: 'test-user', email: 'admin@lsu.edu.ph', name: 'Gallery Admin' },
  (_event, location, status) => ({ location, status }), value => new Error(value.statusMessage),
);

test('RCA login returns to the gallery with the OAuth result', async () => {
  const state = Buffer.from(JSON.stringify({ returnPath: '/rca', redirectUri: 'https://example.com/api/auth/callback' })).toString('base64');
  const result = await callback({ query: { code: 'test-code', state } });
  assert.equal(result.status, 302);
  assert.match(result.location, /^\/rca\?token=/);
});

test('ordinary login keeps its dashboard destination and rejects external return paths', async () => {
  for (const returnPath of [undefined, '/dashboard', 'https://example.net', '//example.net']) {
    const state = Buffer.from(JSON.stringify({ returnPath, redirectUri: 'https://example.com/api/auth/callback' })).toString('base64');
    const result = await callback({ query: { code: 'test-code', state } });
    assert.match(result.location, /^\/dashboard\?token=/);
  }
});
