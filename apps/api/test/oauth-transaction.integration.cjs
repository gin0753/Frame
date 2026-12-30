const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');
const { DatabaseService } = require('../dist/database/database.service');
const {
  OAuthTransactionService,
} = require('../dist/auth/oauth-transaction.service');
const hash = (s) => createHash('sha256').update(s).digest('hex');

test(
  'OAuth transaction lifecycle on isolated PostgreSQL',
  { timeout: 120000 },
  async () => {
    localEnvironment();
    const target = testTarget(
      process.env.TEST_DATABASE_URL,
      process.env.TEST_DATABASE_URL,
    );
    const schema = `frame_oauth_${randomUUID().replaceAll('-', '')}`;
    const pool = new Pool({ connectionString: target.href });
    const url = new URL(target);
    url.searchParams.set('schema', schema);
    let db;
    let created = false;
    try {
      assert.equal(
        (await pool.query('select current_database() as db')).rows[0].db,
        'frame_test',
      );
      await pool.query(`CREATE SCHEMA "${schema}"`);
      created = true;
      const migration = spawnSync(
        process.execPath,
        [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
        {
          env: { ...process.env, DATABASE_URL: url.href },
          cwd: require('node:path').resolve(__dirname, '..'),
          timeout: 30000,
        },
      );
      assert.equal(migration.status, 0, 'isolated migration failed');
      process.env.DATABASE_URL = url.href;
      db = new DatabaseService();
      const service = new OAuthTransactionService(db, { secure: false });
      const start = Date.now();
      const first = await service.create('login', undefined, '/for-you');
      assert.ok(
        first.expiresAt.getTime() >= start + 600000 &&
          first.expiresAt.getTime() <= Date.now() + 600000,
      );
      assert.equal(new Set([first.state, first.binding, first.nonce]).size, 3);
      const stored = await db.client.oAuthTransaction.findUnique({
        where: { stateHash: hash(first.state) },
      });
      assert.equal(stored.bindingHash, hash(first.binding));
      assert.equal(stored.destination, '/for-you');
      assert.equal(
        first.challenge,
        createHash('sha256').update(stored.verifier).digest('base64url'),
      );
      await assert.rejects(service.consume(first.state, 'invalid'), {
        status: 401,
      });
      await assert.rejects(service.consume(first.state, 'A'.repeat(43)), {
        status: 401,
      });
      await assert.rejects(service.consume(first.state, undefined), {
        status: 401,
      });
      await assert.rejects(service.consume('invalid', first.binding), {
        status: 401,
      });
      const result = await service.consume(first.state, first.binding);
      assert.equal(result.nonce, first.nonce);
      assert.equal(result.source, 'login');
      assert.equal(result.destination, '/for-you');
      await assert.rejects(
        service.create('login', undefined, '//evil.example'),
        { status: 401 },
      );
      await assert.rejects(service.consume(first.state, first.binding), {
        status: 401,
      });
      await assert.rejects(service.create('other'), { status: 401 });
      const old = await service.create('register');
      const replacement = await service.create('login', old.binding);
      await assert.rejects(service.consume(old.state, old.binding), {
        status: 401,
      });
      const staleRetry = await service.create('login', old.binding);
      assert.ok(staleRetry.binding);
      const concurrent = await Promise.allSettled(
        Array.from({ length: 8 }, () =>
          service.consume(replacement.state, replacement.binding),
        ),
      );
      assert.equal(
        concurrent.filter((r) => r.status === 'fulfilled').length,
        1,
      );
      const prior = await service.create('login');
      const competing = await Promise.allSettled([
        service.create('login', prior.binding),
        service.create('register', prior.binding),
      ]);
      assert.equal(competing.filter((r) => r.status === 'fulfilled').length, 2);
      await assert.rejects(service.consume(prior.state, prior.binding), {
        status: 401,
      });
      const expired = await service.create('login');
      const active = await service.create('login');
      await db.client.oAuthTransaction.update({
        where: { stateHash: hash(expired.state) },
        data: { expiresAt: new Date(0) },
      });
      await assert.rejects(service.consume(expired.state, expired.binding), {
        status: 401,
      });
      assert.equal(await service.cleanup(), 1);
      assert.ok(
        await db.client.oAuthTransaction.findUnique({
          where: { stateHash: hash(active.state) },
        }),
      );
      await db.client.oAuthTransaction.createMany({
        data: Array.from({ length: 101 }, (_, i) => ({
          stateHash: hash(`state-${i}`),
          bindingHash: hash(`binding-${i}`),
          verifier: 'test',
          nonce: 'test',
          source: 'login',
          expiresAt: new Date(0),
        })),
      });
      assert.equal(await service.cleanup(), 100);
      assert.equal(
        await db.client.oAuthTransaction.count({
          where: { expiresAt: { lte: new Date() } },
        }),
        1,
      );
      assert.ok(
        await db.client.oAuthTransaction.findUnique({
          where: { stateHash: hash(active.state) },
        }),
      );
    } finally {
      if (db) await db.onApplicationShutdown();
      if (created) await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
      await pool.end();
    }
  },
);
