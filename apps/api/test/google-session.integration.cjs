const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');
const { DatabaseService } = require('../dist/database/database.service');
const { IdentityService } = require('../dist/auth/identity.service');
const { AuthService } = require('../dist/auth/auth.service');

test(
  'Google identity and session are atomic on PostgreSQL',
  { timeout: 120000 },
  async () => {
    localEnvironment();
    const target = testTarget(
      process.env.TEST_DATABASE_URL,
      process.env.TEST_DATABASE_URL,
    );
    const schema = `frame_google_session_${randomUUID().replaceAll('-', '')}`;
    const pool = new Pool({ connectionString: target.href });
    const url = new URL(target);
    url.searchParams.set('schema', schema);
    let db;
    let created = false;
    try {
      const info = (
        await pool.query(
          "SELECT current_database() AS db, current_setting('server_version') AS version",
        )
      ).rows[0];
      assert.equal(info.db, 'frame_test');
      assert.match(info.version, /^17\.11/);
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
      const identity = new IdentityService(db);
      const auth = new AuthService(db);
      const originalSearchPath = (
        await db.client.$queryRaw`SELECT current_setting('search_path') AS path`
      )[0].path;
      const claim = (subject, email, displayName = 'Person') => ({
        subject,
        email,
        emailVerified: true,
        displayName,
      });
      const start = Date.now();
      const first = await identity.authenticateGoogle(
        claim('first', 'first@example.com'),
      );
      const beforeUpdatedAt = (
        await db.client.user.findUnique({ where: { id: first.user.id } })
      ).updatedAt;
      const returning = await identity.authenticateGoogle(
        claim('first', 'changed@example.com', 'Changed'),
      );
      const pathsAfter = await Promise.all(
        Array.from(
          { length: 5 },
          () =>
            db.client.$queryRaw`SELECT current_setting('search_path') AS path`,
        ),
      );
      assert.ok(
        pathsAfter.every((rows) => rows[0].path === originalSearchPath),
      );
      assert.equal(
        (
          await db.client.user.findUnique({ where: { id: first.user.id } })
        ).updatedAt.getTime(),
        beforeUpdatedAt.getTime(),
      );
      assert.deepEqual(first.user.authentication, {
        providers: ['google'],
        canChangePassword: false,
      });
      assert.deepEqual(returning.user, first.user);
      assert.notEqual(first.token, returning.token);
      assert.equal(
        await db.client.oAuthIdentity.count({
          where: { userId: first.user.id },
        }),
        1,
      );
      assert.equal(
        await db.client.session.count({ where: { userId: first.user.id } }),
        2,
      );
      const stored = await db.client.session.findUnique({
        where: {
          tokenHash: createHash('sha256').update(first.token).digest('hex'),
        },
      });
      assert.ok(
        stored.expiresAt.getTime() >= start + 604800000 &&
          stored.expiresAt.getTime() <= Date.now() + 604800000,
      );
      assert.deepEqual(await auth.current(first.token), first.user);
      await auth.logout(first.token);
      await assert.rejects(auth.current(first.token), { status: 401 });
      const passwordAccount = await auth.register({
        email: 'password@example.com',
        displayName: 'Password',
        password: 'correct horse battery',
      });
      assert.deepEqual(passwordAccount.user.authentication, {
        providers: ['password'],
        canChangePassword: true,
      });
      // Synthetic multiple-provider database fixture, not an account-linking operation.
      await db.client.oAuthIdentity.create({
        data: {
          userId: passwordAccount.user.id,
          provider: 'google',
          subject: 'dual-provider',
        },
      });
      const dual = await auth.login({
        email: 'password@example.com',
        password: 'correct horse battery',
      });
      assert.deepEqual(dual.user.authentication, {
        providers: ['password', 'google'],
        canChangePassword: true,
      });
      assert.deepEqual(await auth.current(dual.token), dual.user);
      assert.deepEqual(
        (
          await identity.authenticateGoogle(
            claim('dual-provider', 'password@example.com'),
          )
        ).user,
        dual.user,
      );
      assert.deepEqual(
        await identity.resolveGoogle(
          claim('dual-provider', 'password@example.com'),
        ),
        dual.user,
      );
      await assert.rejects(
        identity.authenticateGoogle(claim('conflict', 'password@example.com')),
        { status: 409 },
      );
      assert.equal(
        await db.client.oAuthIdentity.count({ where: { subject: 'conflict' } }),
        0,
      );
      await pool.query(
        `CREATE FUNCTION "${schema}".reject_google_session() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF EXISTS (SELECT 1 FROM "${schema}"."User" WHERE id = NEW."userId" AND email = 'rollback@example.com') THEN RAISE EXCEPTION 'test failure'; END IF; RETURN NEW; END $$`,
      );
      await pool.query(
        `CREATE TRIGGER reject_google_session BEFORE INSERT ON "${schema}"."Session" FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_google_session()`,
      );
      await assert.rejects(
        identity.authenticateGoogle(claim('rollback', 'rollback@example.com')),
        { status: 503 },
      );
      assert.equal(
        await db.client.user.count({
          where: { email: 'rollback@example.com' },
        }),
        0,
      );
      assert.equal(
        await db.client.oAuthIdentity.count({ where: { subject: 'rollback' } }),
        0,
      );
      assert.equal(
        await db.client.session.count({
          where: { user: { email: 'rollback@example.com' } },
        }),
        0,
      );

      await pool.query(
        `CREATE FUNCTION "${schema}".google_race() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.email IN ('race@example.com', 'compete@example.com') THEN PERFORM pg_advisory_xact_lock_shared(665567); END IF; RETURN NEW; END $$`,
      );
      await pool.query(
        `CREATE TRIGGER google_race BEFORE INSERT ON "${schema}"."User" FOR EACH ROW EXECUTE FUNCTION "${schema}".google_race()`,
      );
      async function race(claims) {
        const gate = await pool.connect();
        await gate.query('SELECT pg_advisory_lock(665567)');
        const pending = Promise.allSettled(
          claims.map((item) => identity.authenticateGoogle(item)),
        );
        try {
          const deadline = Date.now() + 800;
          let waiting = 0;
          while (Date.now() < deadline) {
            waiting = (
              await pool.query(
                "SELECT count(*)::int AS n FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE l.locktype='advisory' AND l.objid=665567 AND NOT l.granted AND a.query LIKE $1",
                [`%${schema}%`],
              )
            ).rows[0].n;
            if (waiting === 1) break;
            await new Promise((resolve) => setTimeout(resolve, 10));
          }
          // The deletion barrier serializes Google identity writes before this insert.
          assert.equal(waiting, 1);
        } finally {
          await gate.query('SELECT pg_advisory_unlock(665567)');
          gate.release();
        }
        return pending;
      }
      const same = await race([
        claim('race', 'race@example.com'),
        claim('race', 'race@example.com'),
      ]);
      assert.ok(same.every((r) => r.status === 'fulfilled'));
      assert.equal(same[0].value.user.id, same[1].value.user.id);
      assert.notEqual(same[0].value.token, same[1].value.token);
      assert.equal(
        await db.client.user.count({ where: { email: 'race@example.com' } }),
        1,
      );
      assert.equal(
        await db.client.oAuthIdentity.count({ where: { subject: 'race' } }),
        1,
      );
      assert.equal(
        await db.client.session.count({
          where: { userId: same[0].value.user.id },
        }),
        2,
      );
      const competing = await race([
        claim('compete-1', 'compete@example.com'),
        claim('compete-2', 'compete@example.com'),
      ]);
      assert.equal(competing.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal(
        competing.filter(
          (r) => r.status === 'rejected' && r.reason.status === 409,
        ).length,
        1,
      );
      assert.equal(
        await db.client.user.count({ where: { email: 'compete@example.com' } }),
        1,
      );
      assert.equal(
        await db.client.oAuthIdentity.count({
          where: { subject: { in: ['compete-1', 'compete-2'] } },
        }),
        1,
      );
      assert.equal(
        await db.client.session.count({
          where: { user: { email: 'compete@example.com' } },
        }),
        1,
      );

      // Hold a deletion lock while login begins, then commit deletion before issuance.
      const deletion = await pool.connect();
      const deletionPid = (
        await deletion.query('SELECT pg_backend_pid() AS pid')
      ).rows[0].pid;
      await deletion.query('BEGIN');
      await deletion.query(
        `UPDATE "${schema}"."User" SET "deletedAt" = now() WHERE id = $1`,
        [first.user.id],
      );
      const pending = identity.authenticateGoogle(
        claim('first', 'first@example.com'),
      );
      try {
        const deadline = Date.now() + 800;
        let waiting = 0;
        while (Date.now() < deadline) {
          waiting = (
            await pool.query(
              "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname='frame_test' AND wait_event_type='Lock' AND query LIKE '%FOR UPDATE%' AND $1 = ANY(pg_blocking_pids(pid))",
              [deletionPid],
            )
          ).rows[0].n;
          if (waiting > 0) break;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        assert.ok(waiting > 0, 'login waits on deletion');
      } finally {
        await deletion.query('COMMIT');
        deletion.release();
      }
      await assert.rejects(pending, { status: 401 });
      await assert.rejects(auth.current(returning.token), { status: 401 });
    } finally {
      if (db) await db.onApplicationShutdown();
      if (created) await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
      await pool.end();
    }
  },
);
