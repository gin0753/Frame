const { test } = require('node:test');
const assert = require('node:assert/strict');
const { IdentityService } = require('../dist/auth/identity.service');

test('session uniqueness errors cannot trigger identity race recovery', async () => {
  let transactions = 0;
  const tx = {
    $queryRaw: async (strings) => strings[0].includes('set_config') ? [] : [{ id: 'user' }],
    oAuthIdentity: { update: async () => ({}), findUnique: async () => ({ user: { id: 'user', deletedAt: null } }) },
    user: {
      findUniqueOrThrow: async () => ({ id: 'user', email: 'test@example.com', displayName: 'Test', passwordHash: null, deletedAt: null, identities: [{ provider: 'google' }] }),
    },
    session: { create: async () => { throw { code: 'P2002' }; } },
  };
  const service = new IdentityService({ client: { $transaction: async (fn) => { transactions++; return fn(tx); } } });
  await assert.rejects(service.authenticateGoogle({ subject: 'subject', email: 'test@example.com', emailVerified: true }), { status: 503 });
  assert.equal(transactions, 1);
});
