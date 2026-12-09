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
      update: async ({ data }) => { Object.assign(user.identities[0], data); return identity; },
      create: async ({ data }) => { user.identities = [{ provider: data.provider }]; identity = { user: { ...user }, ...data }; return identity; },
    },
    $queryRaw: async (strings) => strings[0].includes('set_config') ? [] : [{ id: 'id' }],
    user: { findUniqueOrThrow: async () => identity.user, create: async ({ data }) => { user = { id: 'id', deletedAt: null, identities: [], ...data }; return user; } },
  };
  let user;
  const service = new IdentityService({ client: { $transaction: async (fn) => fn(tx) } });
  const first = await service.resolveGoogle({ subject: 'Sub', email: ' TEST@EXAMPLE.COM ', emailVerified: true, displayName: '' });
  assert.equal(first.email, 'test@example.com');
  assert.equal(first.displayName, 'Google User');
  assert.equal('passwordHash' in first, false);
  const again = await service.resolveGoogle({ subject: 'Sub', email: 'changed@example.com', emailVerified: true });
  assert.deepEqual(again, { id: 'id', email: 'test@example.com', displayName: 'Google User', avatarUrl: null, authentication: { providers: ['google'], canChangePassword: false } });
  identity.user.deletedAt = new Date();
  tx.$queryRaw = async () => [];
  await assert.rejects(service.resolveGoogle({ subject: 'Sub', email: 'a@example.com', emailVerified: true }), { status: 401 });
});

test('OAuth-only account cannot authenticate even when dummy password matches', async () => {
  const service = new AuthService({ client: { user: { findUnique: async () => ({ passwordHash: null, deletedAt: null }) } } });
  await assert.rejects(service.login({ email: 'a@example.com', password: 'FRAME dummy credential never accepted' }), { status: 401 });
});
