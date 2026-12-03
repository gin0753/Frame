const { test } = require('node:test');
const assert = require('node:assert/strict');
const { IdentityService } = require('../dist/auth/identity.service');
const { AuthService } = require('../dist/auth/auth.service');

test('identity claims require a verified valid email and unmodified valid subject', async () => {
  const service = new IdentityService({ client: {} });
  for (const input of [
    { subject: '', email: 'a@example.com', emailVerified: true },
    { subject: 'has space', email: 'a@example.com', emailVerified: true },
    { subject: 'abc', email: 'invalid', emailVerified: true },
    { subject: 'abc', email: 'a@example.com', emailVerified: false },
  ]) await assert.rejects(service.resolveGoogle(input), { status: 401 });
});

test('identity resolution normalizes new accounts and preserves returning profiles', async () => {
  let identity;
  const tx = {
    oAuthIdentity: {
      findUnique: async () => identity,
      create: async ({ data }) => { identity = { user: { ...user, deletedAt: null }, ...data }; },
    },
    user: { create: async ({ data }) => { user = { id: 'id', ...data }; return user; } },
  };
  let user;
  const service = new IdentityService({ client: { $transaction: async (fn) => fn(tx) } });
  const first = await service.resolveGoogle({ subject: 'Sub', email: ' TEST@EXAMPLE.COM ', emailVerified: true, displayName: '' });
  assert.equal(first.email, 'test@example.com');
  assert.equal(first.displayName, 'Google User');
  assert.equal(first.passwordHash, null);
  const again = await service.resolveGoogle({ subject: 'Sub', email: 'changed@example.com', emailVerified: true });
  assert.deepEqual(again, { id: 'id', email: 'test@example.com', displayName: 'Google User' });
  identity.user.deletedAt = new Date();
  await assert.rejects(service.resolveGoogle({ subject: 'Sub', email: 'a@example.com', emailVerified: true }), { status: 401 });
});

test('OAuth-only account cannot authenticate even when dummy password matches', async () => {
  const service = new AuthService({ client: { user: { findUnique: async () => ({ passwordHash: null, deletedAt: null }) } } });
  await assert.rejects(service.login({ email: 'a@example.com', password: 'FRAME dummy credential never accepted' }), { status: 401 });
});
