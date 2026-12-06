const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');
const { DatabaseService } = require('../dist/database/database.service');
const { IdentityService } = require('../dist/auth/identity.service');
const { AuthService } = require('../dist/auth/auth.service');

test('Google identity resolution and password compatibility on isolated PostgreSQL', { timeout: 120000 }, async () => {
  localEnvironment();
  const target = testTarget(process.env.TEST_DATABASE_URL, process.env.TEST_DATABASE_URL);
  const schema = `frame_identity_${randomUUID().replaceAll('-', '')}`;
  const pool = new Pool({ connectionString: target.href });
  const url = new URL(target);
  url.searchParams.set('schema', schema);
  let db;
  try {
    assert.equal((await pool.query('select current_database() as db')).rows[0].db, 'frame_test');
    await pool.query(`CREATE SCHEMA "${schema}"`);
    const migration = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
      env: { ...process.env, DATABASE_URL: url.href }, cwd: require('node:path').resolve(__dirname, '..'), timeout: 30000,
    });
    assert.equal(migration.status, 0, 'isolated migration failed');
    process.env.DATABASE_URL = url.href;
    db = new DatabaseService();
    const identities = new IdentityService(db);
    const auth = new AuthService(db);
    const claim = (subject, email, displayName = ' Person ') => ({ subject, email, emailVerified: true, displayName });
    const created = await identities.resolveGoogle(claim('subject-1', ' PERSON@EXAMPLE.COM '));
    assert.equal(created.email, 'person@example.com');
    assert.equal(created.displayName, 'Person');
    assert.deepEqual(await identities.resolveGoogle(claim('subject-1', 'changed@example.com', 'Changed')), created);
    assert.equal((await db.client.user.findUnique({ where: { id: created.id } })).passwordHash, null);
    await assert.rejects(auth.login({ email: created.email, password: 'FRAME dummy credential never accepted' }), { status: 401 });
    await assert.rejects(auth.register({ email: created.email, password: 'a long password', displayName: 'Person' }), { status: 409 });
    await assert.rejects(identities.resolveGoogle(claim('other', created.email)), { status: 409 });
    for (const invalid of [claim('', 'a@example.com'), claim('bad subject', 'a@example.com'), claim('valid', 'bad'), { ...claim('valid', 'a@example.com'), emailVerified: false }])
      await assert.rejects(identities.resolveGoogle(invalid), { status: 401 });
    // Block inserts after each transaction has found no identity, forcing the race.
    await pool.query(`CREATE FUNCTION "${schema}".race_barrier() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.email IN ('race@example.com', 'compete@example.com') THEN PERFORM pg_advisory_xact_lock_shared(665566); END IF; RETURN NEW; END $$`);
    await pool.query(`CREATE TRIGGER race_barrier BEFORE INSERT ON "${schema}"."User" FOR EACH ROW EXECUTE FUNCTION "${schema}".race_barrier()`);
    async function race(inputs) {
      const gate = await pool.connect();
      await gate.query('SELECT pg_advisory_lock(665566)');
      const pending = Promise.allSettled(inputs.map((input) => identities.resolveGoogle(input)));
      try {
        const deadline = Date.now() + 800;
        let waiting = 0;
        while (Date.now() < deadline) {
          const result = await pool.query("SELECT count(*)::int AS n FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE l.locktype = 'advisory' AND l.objid = 665566 AND NOT l.granted AND a.query LIKE $1", [`%${schema}%`]);
          waiting = result.rows[0].n;
          if (waiting >= inputs.length) break;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        assert.equal(waiting, inputs.length, 'all transactions reached the insertion barrier');
      } finally {
        await gate.query('SELECT pg_advisory_unlock(665566)');
        gate.release();
      }
      return pending;
    }
    const sameResults = await race(Array.from({ length: 2 }, () => claim('race', 'race@example.com', '')));
    assert.ok(sameResults.every((result) => result.status === 'fulfilled'));
    const simultaneous = sameResults.map((result) => result.value);
    assert.equal(new Set(simultaneous.map((user) => user.id)).size, 1);
    assert.equal(simultaneous[0].displayName, 'Google User');
    const competing = await race(['one', 'two'].map((sub) => claim(sub, 'compete@example.com')));
    assert.equal(competing.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(competing.filter((result) => result.status === 'rejected' && result.reason.status === 409).length, 1);
    assert.equal(await db.client.user.count({ where: { email: 'compete@example.com' } }), 1);
    assert.equal(await db.client.oAuthIdentity.count({ where: { subject: { in: ['one', 'two'] } } }), 1);
    assert.equal(await db.client.oAuthIdentity.count({ where: { subject: 'race' } }), 1);
    assert.equal(await db.client.user.count({ where: { email: 'race@example.com' } }), 1);
    await pool.query(`CREATE FUNCTION "${schema}".reject_identity() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.subject = 'rollback' THEN RAISE EXCEPTION 'test failure'; END IF; RETURN NEW; END $$`);
    await pool.query(`CREATE TRIGGER reject_identity BEFORE INSERT ON "${schema}"."OAuthIdentity" FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_identity()`);
    await assert.rejects(identities.resolveGoogle(claim('rollback', 'rollback@example.com')), { status: 503 });
    assert.equal(await db.client.user.count({ where: { email: 'rollback@example.com' } }), 0);
    await assert.rejects(db.client.oAuthIdentity.create({ data: { userId: created.id, provider: 'google', subject: 'different' } }), { code: 'P2002' });
    await assert.rejects(db.client.oAuthIdentity.create({ data: { userId: simultaneous[0].id, provider: 'google', subject: 'subject-1' } }), { code: 'P2002' });
    await db.client.user.update({ where: { id: created.id }, data: { deletedAt: new Date() } });
    await assert.rejects(identities.resolveGoogle(claim('subject-1', 'person@example.com')), { status: 401 });
    assert.equal(await db.client.oAuthIdentity.count({ where: { userId: created.id } }), 1);
  } finally {
    if (db) await db.onApplicationShutdown();
    await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await pool.end();
  }
});
