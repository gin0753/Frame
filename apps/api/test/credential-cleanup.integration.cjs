const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('../dist/generated/prisma/client');
const {
  cleanupExpiredCredentials,
} = require('../dist/auth/credential-cleanup');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');

test(
  'cleanup removes only expired credentials, is bounded and idempotent in an isolated schema',
  { timeout: 60000 },
  async () => {
    localEnvironment();
    const target = testTarget(
      process.env.TEST_DATABASE_URL,
      process.env.TEST_DATABASE_URL,
    );
    const schema = `frame_test_${randomUUID().replaceAll('-', '')}`;
    const admin = new Pool({ connectionString: target.href, max: 1 });
    const url = new URL(target);
    url.searchParams.set('schema', schema);
    let client;
    try {
      await admin.query(`CREATE SCHEMA "${schema}"`);
      const result = spawnSync(
        process.execPath,
        [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
        {
          cwd: require('node:path').resolve(__dirname, '..'),
          env: { ...process.env, DATABASE_URL: url.href },
          encoding: 'utf8',
          timeout: 30000,
        },
      );
      assert.equal(
        result.status,
        0,
        'Isolated migration failed; diagnostics withheld',
      );
      client = new PrismaClient({
        adapter: new PrismaPg({ connectionString: url.href }, { schema }),
      });
      const user = await client.user.create({
        data: {
          email: `${randomUUID()}@example.invalid`,
          displayName: 'Temporary',
          passwordHash: 'test',
        },
      });
      const past = new Date(Date.now() - 60000);
      const future = new Date(Date.now() + 600000);
      const digest = (n) => n.toString(16).padStart(64, '0');
      await client.session.createMany({
        data: Array.from({ length: 102 }, (_, i) => ({
          userId: user.id,
          tokenHash: digest(i + 1),
          expiresAt: i === 101 ? future : past,
        })),
      });
      await client.oAuthTransaction.createMany({
        data: [1, 2].map((i) => ({
          stateHash: digest(i + 300),
          bindingHash: digest(i + 400),
          verifier: 'test',
          nonce: 'test',
          source: 'login',
          expiresAt: i === 1 ? past : future,
        })),
      });
      await client.emailActionToken.createMany({
        data: [1, 2].map((i) => ({
          userId: user.id,
          purpose: i === 1 ? 'verify' : 'reset',
          tokenHash: digest(i + 500),
          credentialDigest: digest(600),
          expiresAt: i === 1 ? past : future,
        })),
      });
      await client.deletedIdentityBarrier.createMany({
        data: [1, 2].map((i) => ({
          identityHash: digest(i + 700),
          deletedAt: past,
          expiresAt: i === 1 ? past : future,
        })),
      });
      assert.deepEqual(await cleanupExpiredCredentials({ client, schema }), {
        sessions: 100,
        oauth: 1,
        email: 1,
        barriers: 1,
      });
      assert.deepEqual(await cleanupExpiredCredentials({ client, schema }), {
        sessions: 1,
        oauth: 0,
        email: 0,
        barriers: 0,
      });
      assert.deepEqual(await cleanupExpiredCredentials({ client, schema }), {
        sessions: 0,
        oauth: 0,
        email: 0,
        barriers: 0,
      });
      assert.equal(await client.session.count(), 1);
      assert.equal(await client.oAuthTransaction.count(), 1);
      assert.equal(await client.emailActionToken.count(), 1);
      assert.equal(await client.deletedIdentityBarrier.count(), 1);
    } finally {
      await client?.$disconnect();
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.end();
    }
  },
);
