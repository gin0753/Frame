const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const {
  cleanupExpiredCredentials,
} = require('../dist/auth/credential-cleanup');

test('cleanup rejects missing database and reports transaction counts', async () => {
  await assert.rejects(() => cleanupExpiredCredentials({}));
  let executions = 0;
  const client = {
    $transaction: async (work) =>
      work({
        $queryRaw: async () => [],
        $executeRaw: async () => ++executions,
      }),
  };
  assert.deepEqual(await cleanupExpiredCredentials({ client }), {
    sessions: 1,
    oauth: 2,
    email: 3,
    barriers: 4,
  });
});

test('cleanup executable rejects missing explicit confirmation', () => {
  const result = spawnSync(
    process.execPath,
    [require.resolve('../dist/auth/credential-cleanup')],
    {
      encoding: 'utf8',
      env: { ...process.env, DATABASE_URL: '' },
    },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /confirm-expired-only/);
});
