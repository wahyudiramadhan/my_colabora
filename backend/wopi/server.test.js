// Run: node --test backend/wopi/server.test.js
process.env.WOPI_SECRET = 'test-secret';
const test = require('node:test');
const assert = require('node:assert');
const { toId, fromId, seal, unseal, makeToken, readToken } = require('./server');
const { createOidc } = require('./oidc');

const ana = { sub: 'u1', name: 'Ana', roles: ['editor'] };
const budi = { sub: 'u2', name: 'Budi', roles: ['viewer'] };

test('file ids reject path traversal and unknown types', () => {
  assert.equal(fromId(toId('Report.docx')), 'Report.docx');
  assert.equal(fromId(toId('../etc/passwd.docx')), null);
  assert.equal(fromId(toId('a/b.docx')), null);
  assert.equal(fromId(toId('script.sh')), null);
});

test('WOPI tokens are bound to one file and cannot be forged', () => {
  const id = toId('a.xlsx');
  const { token } = makeToken(id, ana);
  assert.equal(readToken(token, id).name, 'Ana');
  assert.equal(readToken(token, toId('b.xlsx')), null);
  const [body] = token.split('.');
  assert.equal(readToken(`${body}.forged`, id), null);
  assert.equal(readToken('', id), null);
});

test('WOPI tokens carry identity, not permissions', () => {
  const id = toId('a.docx');
  const t = readToken(makeToken(id, { ...ana, username: 'ana' }).token, id);
  assert.deepEqual([t.username, t.roles, t.write], ['ana', ['editor'], undefined]);
});

test('sealed values expire', () => {
  assert.equal(unseal(seal({ x: 1, exp: Date.now() - 1 })), null);
  assert.equal(unseal(seal({ x: 1, exp: Date.now() + 1000 })).x, 1);
});

test('OIDC login URL uses PKCE and carries state and nonce', () => {
  const oidc = createOidc({ issuer: 'http://kc/realms/r', clientId: 'c', clientSecret: 's', redirectUri: 'http://app/auth/callback' });
  const { url, pending } = oidc.start();
  const q = new URL(url).searchParams;
  assert.equal(q.get('state'), pending.state);
  assert.equal(q.get('nonce'), pending.nonce);
  assert.equal(q.get('code_challenge_method'), 'S256');
  assert.notEqual(q.get('code_challenge'), pending.verifier);
  assert.ok(pending.verifier.length >= 43, 'PKCE verifier must be 43-128 chars');
});
