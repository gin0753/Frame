const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');
const { createApp } = require('../dist/main');
const { NestFactory } = require('@nestjs/core');
const { AuthService } = require('../dist/auth/auth.service');
const { IdentityService } = require('../dist/auth/identity.service');
const { UsersService } = require('../dist/users/users.service');
const { DatabaseService } = require('../dist/database/database.service');
const { authResponseSchema } = require('@frame/contracts');

test(
  'profile mutation against isolated PostgreSQL preserves identity, isolation and ordinary concurrency',
  { timeout: 120000 },
  async (t) => {
    localEnvironment();
    const target = testTarget(
      process.env.TEST_DATABASE_URL,
      process.env.TEST_DATABASE_URL,
    );
    const schema = `frame_users_${randomUUID().replaceAll('-', '')}`;
    const pool = new Pool({ connectionString: target.href });
    const url = new URL(target);
    url.searchParams.set('schema', schema);
    const previous = process.env.DATABASE_URL;
    let app,
      created = false;
    try {
      assert.equal(
        (await pool.query('SELECT current_database() AS db')).rows[0].db,
        'frame_test',
      );
      await pool.query(`CREATE SCHEMA "${schema}"`);
      created = true;
      const migration = spawnSync(
        process.execPath,
        [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
        {
          cwd: require('node:path').resolve(__dirname, '..'),
          env: { ...process.env, DATABASE_URL: url.href },
          timeout: 30000,
        },
      );
      assert.equal(migration.status, 0, 'isolated migration failed');
      process.env.DATABASE_URL = url.href;
      // Test-only: DI failures must throw so disposable resources reach finally cleanup.
      const create = NestFactory.create;
      NestFactory.create = function (root, options) {
        return create.call(this, root, { ...options, abortOnError: false });
      };
      try {
        app = await createApp();
      } finally {
        NestFactory.create = create;
      }
      await app.listen(0, '127.0.0.1');
      const auth = app.get(AuthService),
        identities = app.get(IdentityService),
        users = app.get(UsersService),
        db = app.get(DatabaseService);
      const password = await auth.register({
        email: 'password@example.com',
        displayName: 'Password',
        password: 'correct horse battery',
      });
      const google = await identities.authenticateGoogle({
        subject: 'google-profile',
        email: 'google@example.com',
        emailVerified: true,
        displayName: 'Google',
      });
      const originalCredential = await db.client.user.findUnique({
        where: { id: password.user.id },
        select: { passwordHash: true, email: true },
      });
      const origin = await app.getUrl();
      const patch = (token, body) =>
        fetch(origin + '/api/v1/me', {
          method: 'PATCH',
          headers: {
            cookie: `frame_session=${token}`,
            origin: 'http://localhost:3000',
            'content-type': 'application/json',
            'x-frame-client': 'web',
          },
          body: JSON.stringify(body),
        });
      const me = (token) =>
        fetch(origin + '/api/v1/me', {
          headers: { cookie: `frame_session=${token}` },
        });
      await t.test(
        'password and Google updates persist through GET with canonical capabilities',
        async () => {
          for (const account of [password, google]) {
            const response = await patch(account.token, {
              displayName: `  ${account.user.displayName} Updated  `,
            });
            assert.equal(response.status, 200);
            assert.equal(
              response.headers.get('cache-control'),
              'private, no-store',
            );
            assert.equal(response.headers.get('set-cookie'), null);
            const body = authResponseSchema.parse(await response.json());
            assert.equal(body.user.id, account.user.id);
            assert.deepEqual(
              body.user.authentication,
              account.user.authentication,
            );
            assert.equal(
              body.user.displayName,
              account.user.displayName + ' Updated',
            );
            assert.deepEqual(await (await me(account.token)).json(), body);
          }
        },
      );
      await t.test(
        'strict bodies cannot target another user or mutate security fields',
        async () => {
          for (const key of [
            'userId',
            'id',
            'email',
            'password',
            'passwordHash',
            'providers',
            'authentication',
            'role',
            'deletedAt',
          ]) {
            const response = await patch(password.token, {
              displayName: 'Injected',
              [key]: google.user.id,
            });
            assert.equal(response.status, 400);
            assert.equal(
              response.headers.get('cache-control'),
              'private, no-store',
            );
          }
          assert.equal(
            (await auth.current(google.token)).displayName,
            'Google Updated',
          );
          assert.deepEqual(
            await db.client.user.findUnique({
              where: { id: password.user.id },
              select: { passwordHash: true, email: true },
            }),
            originalCredential,
          );
          assert.equal(
            await db.client.oAuthIdentity.count({
              where: { userId: password.user.id },
            }),
            0,
          );
        },
      );
      await t.test(
        'unchanged names do not write; stale guard identity cannot suppress an update',
        async () => {
          const before = await db.client.user.findUnique({
            where: { id: password.user.id },
          });
          assert.equal(
            (
              await users.updateProfile(password.user.id, {
                displayName: before.displayName,
              })
            ).displayName,
            before.displayName,
          );
          const after = await db.client.user.findUnique({
            where: { id: password.user.id },
          });
          assert.equal(after.updatedAt.getTime(), before.updatedAt.getTime());
          await users.updateProfile(password.user.id, {
            displayName: 'Changed since authentication',
          });
          assert.equal(
            (
              await users.updateProfile(password.user.id, {
                displayName: password.user.displayName,
              })
            ).displayName,
            password.user.displayName,
          );
        },
      );
      await t.test(
        'active-user write predicate rejects deletion after authorization',
        async () => {
          await db.client.user.update({
            where: { id: google.user.id },
            data: { deletedAt: new Date() },
          });
          await assert.rejects(
            users.updateProfile(google.user.id, { displayName: 'Forbidden' }),
            { status: 401 },
          );
          assert.equal(
            (await db.client.user.findUnique({ where: { id: google.user.id } }))
              .displayName,
            'Google Updated',
          );
          assert.equal(
            (await patch(google.token, { displayName: 'Forbidden' })).status,
            401,
          );
          await db.client.user.update({
            where: { id: google.user.id },
            data: { deletedAt: null },
          });
        },
      );
      await t.test(
        'queued ordinary updates preserve last-committed-write semantics',
        async () => {
          // Test-only trigger/barrier: first update owns its normal row lock before
          // second update starts. Observe the real wait before releasing the barrier.
          await pool.query(
            `CREATE FUNCTION "${schema}".profile_gate() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."displayName" = 'First concurrent' THEN PERFORM pg_advisory_xact_lock_shared(670002); END IF; RETURN NEW; END $$`,
          );
          await pool.query(
            `CREATE TRIGGER profile_gate BEFORE UPDATE ON "${schema}"."User" FOR EACH ROW EXECUTE FUNCTION "${schema}".profile_gate()`,
          );
          const gate = await pool.connect();
          const pending = [];
          const waitFor = async (sql, params) => {
            const deadline = Date.now() + 5000;
            while (Date.now() < deadline) {
              if ((await pool.query(sql, params)).rows[0].n > 0) return;
              await new Promise((resolve) => setTimeout(resolve, 10));
            }
            assert.fail('expected database lock wait was not observed');
          };
          try {
            await gate.query('SELECT pg_advisory_lock(670002)');
            const first = users.updateProfile(password.user.id, {
              displayName: 'First concurrent',
            });
            pending.push(first);
            await waitFor(
              "SELECT count(*)::int AS n FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE l.locktype='advisory' AND l.objid=670002 AND NOT l.granted AND a.query LIKE $1",
              [`%${schema}%`],
            );
            const second = users.updateProfile(password.user.id, {
              displayName: 'Second concurrent',
            });
            pending.push(second);
            await waitFor(
              "SELECT count(*)::int AS n FROM pg_stat_activity WHERE query LIKE $1 AND wait_event_type='Lock' AND wait_event IN ('transactionid','tuple')",
              [`%UPDATE%${schema}%`],
            );
            await gate.query('SELECT pg_advisory_unlock(670002)');
            const results = await Promise.all(pending);
            assert.ok(
              results.every((result) =>
                ['First concurrent', 'Second concurrent'].includes(
                  result.displayName,
                ),
              ),
            );
            assert.equal(
              (await auth.current(password.token)).displayName,
              'Second concurrent',
            );
          } finally {
            await gate.query('SELECT pg_advisory_unlock(670002)');
            gate.release();
            await Promise.allSettled(pending);
          }
        },
      );
    } finally {
      await app?.close();
      try {
        if (created) await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
      } finally {
        await pool.end();
        if (previous === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = previous;
      }
    }
  },
);
