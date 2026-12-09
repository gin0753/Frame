const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const argon2 = require('argon2');
const { NestFactory } = require('@nestjs/core');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');
const { createApp } = require('../dist/main');
const { DatabaseService } = require('../dist/database/database.service');
const { AuthService } = require('../dist/auth/auth.service');
const { IdentityService } = require('../dist/auth/identity.service');
const { MutationGuard } = require('../dist/auth/mutation.guard');

test(
  'password change HTTP, atomicity and deterministic coordination on isolated PostgreSQL',
  { timeout: 180000 },
  async (t) => {
    localEnvironment();
    const target = testTarget(
      process.env.TEST_DATABASE_URL,
      process.env.TEST_DATABASE_URL,
    );
    const schema = `frame_password_${randomUUID().replaceAll('-', '')}`;
    const url = new URL(target);
    url.searchParams.set('schema', schema);
    url.searchParams.set('application_name', schema);
    const pool = new Pool({ connectionString: target.href });
    const previous = process.env.DATABASE_URL;
    let app,
      created = false,
      number = 0;
    const old = 'old password value',
      next = 'new password value';
    const observe = (promise) => {
      promise.catch(() => {});
      return promise;
    };
    try {
      const info = (
        await pool.query(
          "SELECT current_database() AS db, current_setting('server_version') AS version",
        )
      ).rows[0];
      assert.equal(info.db, 'frame_test');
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
      const origin = await app.getUrl(),
        db = app.get(DatabaseService),
        client = db.client,
        auth = app.get(AuthService),
        identity = app.get(IdentityService);
      const account = async () => {
        const result = await auth.register({
          email: `password-${++number}@example.com`,
          displayName: 'Password',
          password: old,
        });
        const second = await auth.login({
          email: result.user.email,
          password: old,
        });
        return {
          ...result,
          second,
          sessionId: (await auth.currentSession(result.token)).sessionId,
        };
      };
      const input = (newPassword = next) => ({
        currentPassword: old,
        newPassword,
      });
      const change = (a, password = next, service = auth) =>
        service.changePassword(a.user.id, a.sessionId, input(password));
      const count = (a) =>
        client.session.count({ where: { userId: a.user.id } });
      const hash = async (a) =>
        (
          await client.user.findUnique({
            where: { id: a.user.id },
            select: { passwordHash: true },
          })
        ).passwordHash;
      const post = (token, body, headers = {}) =>
        fetch(origin + '/api/v1/me/password', {
          method: 'POST',
          headers: {
            origin: 'http://localhost:3000',
            'content-type': 'application/json',
            'x-frame-client': 'web',
            ...(token ? { cookie: `frame_session=${token}` } : {}),
            ...headers,
          },
          body: JSON.stringify(body),
        });
      const expectError = async (response, status, code) => {
        assert.equal(response.status, status);
        assert.equal(
          response.headers.get('cache-control'),
          'private, no-store',
        );
        assert.equal(response.headers.get('set-cookie'), null);
        const body = await response.json();
        assert.equal(body.error.code, code);
        assert.equal(
          body.error.requestId,
          response.headers.get('x-request-id'),
        );
        assert.doesNotMatch(
          JSON.stringify(body),
          /passwordHash|tokenHash|Prisma|injected|old password value|new password value/,
        );
      };
      const waitFor = async (predicate, message) => {
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
          if (await predicate()) return;
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
        assert.fail(message);
      };
      const waiting = (pattern, n = 1) =>
        waitFor(
          async () =>
            (
              await pool.query(
                "SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock' AND query LIKE $2",
                [schema, pattern],
              )
            ).rows[0].n >= n,
          `lock wait not observed for ${pattern}`,
        );
      const triggerGate = async (table, event, condition) => {
        const key = 673000 + ++number,
          name = `gate_${number}`;
        await pool.query(
          `CREATE FUNCTION "${schema}"."${name}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF ${condition} THEN PERFORM pg_advisory_xact_lock_shared(${key}); END IF; RETURN ${event === 'DELETE' ? 'OLD' : 'NEW'}; END $$`,
        );
        await pool.query(
          `CREATE TRIGGER "${name}" BEFORE ${event} ON "${schema}"."${table}" FOR EACH ROW EXECUTE FUNCTION "${schema}"."${name}"()`,
        );
        const gate = await pool.connect();
        await gate.query('SELECT pg_advisory_lock($1)', [key]);
        let released = false;
        return {
          async release() {
            if (!released) {
              released = true;
              await gate.query('SELECT pg_advisory_unlock($1)', [key]);
              gate.release();
            }
          },
          async drop() {
            await pool.query(
              `DROP TRIGGER "${name}" ON "${schema}"."${table}"`,
            );
            await pool.query(`DROP FUNCTION "${schema}"."${name}"()`);
          },
        };
      };
      await t.test(
        'HTTP success revokes all sessions, clears cookie after commit, and accepts only the new password',
        async () => {
          const a = await account();
          const response = await post(a.token, input());
          assert.equal(response.status, 204);
          assert.equal(await response.text(), '');
          assert.equal(
            response.headers.get('cache-control'),
            'private, no-store',
          );
          assert.match(response.headers.get('set-cookie'), /^frame_session=;/);
          assert.match(response.headers.get('set-cookie'), /HttpOnly/);
          assert.match(response.headers.get('set-cookie'), /SameSite=Lax/);
          assert.match(response.headers.get('set-cookie'), /Path=\//);
          assert.equal(await count(a), 0);
          for (const token of [a.token, a.second.token])
            await assert.rejects(auth.current(token), { status: 401 });
          await assert.rejects(
            auth.login({ email: a.user.email, password: old }),
            { status: 401 },
          );
          const fresh = await auth.login({
            email: a.user.email,
            password: next,
          });
          assert.equal(fresh.user.id, a.user.id);
        },
      );
      await t.test(
        'HTTP distinguishes recoverable form errors, session invalidation, Google-only and mutation failures',
        async () => {
          const a = await account();
          const before = await hash(a);
          await expectError(
            await post(a.token, { ...input(), currentPassword: 'wrong' }),
            400,
            'INVALID_CURRENT_PASSWORD',
          );
          await expectError(
            await post(a.token, input(old)),
            400,
            'PASSWORD_UNCHANGED',
          );
          await expectError(
            await post(a.token, { ...input(), confirmation: next }),
            400,
            'VALIDATION_ERROR',
          );
          for (const headers of [
            { origin: 'https://evil.invalid' },
            { 'x-frame-client': '' },
            { 'content-type': 'text/plain' },
          ])
            await expectError(
              await post(a.token, input(), headers),
              403,
              'FORBIDDEN',
            );
          await expectError(
            await post(undefined, input()),
            401,
            'UNAUTHENTICATED',
          );
          await expectError(
            await post('invalid', input()),
            401,
            'UNAUTHENTICATED',
          );
          const google = await identity.authenticateGoogle({
            subject: 'google-only-password',
            email: 'google-only@example.com',
            emailVerified: true,
          });
          await expectError(
            await post(google.token, input()),
            403,
            'FORBIDDEN',
          );
          await client.session.update({
            where: { id: a.sessionId },
            data: { expiresAt: new Date(0) },
          });
          await expectError(
            await post(a.token, input()),
            401,
            'UNAUTHENTICATED',
          );
          assert.equal(await hash(a), before);
          assert.equal(await count(a), 2);
          app.get(MutationGuard).attempts.clear();
          for (let i = 0; i < 5; i++)
            await expectError(
              await post(a.second.token, {
                ...input(),
                currentPassword: 'wrong',
              }),
              400,
              'INVALID_CURRENT_PASSWORD',
            );
          await expectError(
            await post(a.second.token, input()),
            429,
            'RATE_LIMITED',
          );
          assert.equal(await hash(a), before);
        },
      );
      await t.test(
        'password login holding User precedes change; its newly issued session is revoked',
        async () => {
          const a = await account();
          const gate = await triggerGate(
            'Session',
            'INSERT',
            `NEW."userId" = '${a.user.id}'::uuid`,
          );
          const pending = [];
          try {
            const login = observe(
              auth.login({ email: a.user.email, password: old }),
            );
            pending.push(login);
            await waiting('%INSERT%Session%');
            const changing = observe(change(a));
            pending.push(changing);
            await waiting('%FROM "User"%FOR UPDATE%');
            await gate.release();
            const [logged] = await Promise.all(pending);
            assert.equal(await count(a), 0);
            await assert.rejects(auth.current(logged.token), { status: 401 });
          } finally {
            await gate.release();
            await Promise.allSettled(pending);
            await gate.drop();
          }
        },
      );
      await t.test(
        'change commits before stale verified login; superseded credential creates no session',
        async () => {
          const a = await account();
          let ready, release;
          const prepared = new Promise((resolve) => {
              ready = resolve;
            }),
            resume = new Promise((resolve) => {
              release = resolve;
            });
          const stale = new AuthService({
            schema,
            client: {
              user: client.user,
              $transaction: async (work) => {
                ready();
                await resume;
                return client.$transaction(work);
              },
            },
          });
          const login = observe(
            stale.login({ email: a.user.email, password: old }),
          );
          await prepared;
          const gate = await triggerGate(
            'User',
            'UPDATE',
            `NEW.id = '${a.user.id}'::uuid AND NEW."passwordHash" IS DISTINCT FROM OLD."passwordHash"`,
          );
          const pending = [login];
          try {
            const changing = observe(change(a));
            pending.push(changing);
            await waiting('%UPDATE%User%');
            release();
            await waiting('%FROM "User"%FOR UPDATE%');
            await gate.release();
            await changing;
            await assert.rejects(login, { status: 401 });
            assert.equal(await count(a), 0);
          } finally {
            release();
            await gate.release();
            await Promise.allSettled(pending);
            await gate.drop();
          }
        },
      );
      await t.test(
        'two changes verified against one credential cannot both succeed',
        async () => {
          const a = await account();
          let prepared = 0,
            ready,
            release;
          const allReady = new Promise((resolve) => {
              ready = resolve;
            }),
            resume = new Promise((resolve) => {
              release = resolve;
            });
          const service = () =>
            new AuthService({
              schema,
              client: {
                user: client.user,
                $transaction: async (work, options) => {
                  if (++prepared === 2) ready();
                  await resume;
                  return client.$transaction(work, options);
                },
              },
            });
          const one = observe(
              change(a, 'first replacement password', service()),
            ),
            two = observe(change(a, 'second replacement password', service()));
          const lock = await pool.connect();
          try {
            await allReady;
            await lock.query('BEGIN');
            await lock.query(
              `SELECT id FROM "${schema}"."User" WHERE id=$1 FOR UPDATE`,
              [a.user.id],
            );
            release();
            await waiting('%FROM "User"%FOR UPDATE%', 2);
            await lock.query('COMMIT');
            const results = await Promise.allSettled([one, two]);
            assert.equal(
              results.filter((r) => r.status === 'fulfilled').length,
              1,
            );
            assert.equal(
              results.filter(
                (r) => r.status === 'rejected' && r.reason.status === 401,
              ).length,
              1,
            );
            assert.equal(await count(a), 0);
          } finally {
            release();
            await lock.query('ROLLBACK');
            lock.release();
            await Promise.allSettled([one, two]);
          }
        },
      );
      await t.test(
        'logout holding Session precedes change, which rejects without altering credential',
        async () => {
          const a = await account(),
            before = await hash(a);
          const gate = await triggerGate(
            'Session',
            'DELETE',
            `OLD.id = '${a.sessionId}'::uuid`,
          );
          const pending = [];
          try {
            const logout = observe(auth.logout(a.token));
            pending.push(logout);
            await waiting('%DELETE%Session%');
            const changing = observe(change(a));
            pending.push(changing);
            await waiting('%FROM "Session"%FOR UPDATE%');
            await gate.release();
            await logout;
            await assert.rejects(changing, { status: 401 });
            assert.equal(await hash(a), before);
            assert.equal(await count(a), 1);
          } finally {
            await gate.release();
            await Promise.allSettled(pending);
            await gate.drop();
          }
        },
      );
      await t.test(
        'change holding authorizing Session precedes logout; both complete after atomic revocation',
        async () => {
          const a = await account();
          const gate = await triggerGate(
            'User',
            'UPDATE',
            `NEW.id = '${a.user.id}'::uuid AND NEW."passwordHash" IS DISTINCT FROM OLD."passwordHash"`,
          );
          const pending = [];
          try {
            const changing = observe(change(a));
            pending.push(changing);
            await waiting('%UPDATE%User%');
            const logout = observe(auth.logout(a.token));
            pending.push(logout);
            await waiting('%DELETE%Session%');
            await gate.release();
            await Promise.all(pending);
            assert.equal(await count(a), 0);
            assert.equal(await argon2.verify(await hash(a), next), true);
          } finally {
            await gate.release();
            await Promise.allSettled(pending);
            await gate.drop();
          }
        },
      );
      await t.test(
        'session expires while its row lock is held; post-wait database clock rejects change',
        async () => {
          const a = await account(),
            before = await hash(a);
          const lock = await pool.connect();
          let changing;
          try {
            await lock.query(
              `UPDATE "${schema}"."Session" SET "expiresAt"=clock_timestamp()+interval '400 milliseconds' WHERE id=$1`,
              [a.sessionId],
            );
            await lock.query('BEGIN');
            await lock.query(
              `SELECT id FROM "${schema}"."Session" WHERE id=$1 FOR UPDATE`,
              [a.sessionId],
            );
            changing = observe(change(a));
            await waiting('%FROM "Session"%FOR UPDATE%');
            await waitFor(
              async () =>
                (
                  await pool.query(
                    `SELECT "expiresAt" < clock_timestamp() AS expired FROM "${schema}"."Session" WHERE id=$1`,
                    [a.sessionId],
                  )
                ).rows[0].expired,
              'session expiry not reached',
            );
            await lock.query('COMMIT');
            await assert.rejects(changing, { status: 401 });
            assert.equal(await hash(a), before);
            assert.equal(await count(a), 2);
          } finally {
            await lock.query('ROLLBACK');
            lock.release();
            if (changing) await Promise.allSettled([changing]);
          }
        },
      );
      await t.test(
        'Google issuance after change creates an independently valid new session',
        async () => {
          const a = await account();
          await client.oAuthIdentity.create({
            data: {
              userId: a.user.id,
              provider: 'google',
              subject: 'google-after',
            },
          });
          const gate = await triggerGate(
            'User',
            'UPDATE',
            `NEW.id = '${a.user.id}'::uuid AND NEW."passwordHash" IS DISTINCT FROM OLD."passwordHash"`,
          );
          const pending = [];
          try {
            const changing = observe(change(a));
            pending.push(changing);
            await waiting('%UPDATE%User%');
            const google = observe(
              identity.authenticateGoogle({
                subject: 'google-after',
                email: a.user.email,
                emailVerified: true,
              }),
            );
            pending.push(google);
            await waiting('%FROM "User"%FOR UPDATE%');
            await gate.release();
            const [, result] = await Promise.all(pending);
            assert.equal(await count(a), 1);
            assert.equal((await auth.current(result.token)).id, a.user.id);
            await assert.rejects(auth.current(a.token), { status: 401 });
          } finally {
            await gate.release();
            await Promise.allSettled(pending);
            await gate.drop();
          }
        },
      );
      await t.test(
        'Google issuance before change is included in all-session revocation',
        async () => {
          const a = await account();
          await client.oAuthIdentity.create({
            data: {
              userId: a.user.id,
              provider: 'google',
              subject: 'google-before',
            },
          });
          const gate = await triggerGate(
            'Session',
            'INSERT',
            `NEW."userId" = '${a.user.id}'::uuid`,
          );
          const pending = [];
          try {
            const google = observe(
              identity.authenticateGoogle({
                subject: 'google-before',
                email: a.user.email,
                emailVerified: true,
              }),
            );
            pending.push(google);
            await waiting('%INSERT%Session%');
            const changing = observe(change(a));
            pending.push(changing);
            await waiting('%FROM "User"%FOR UPDATE%');
            await gate.release();
            const [result] = await Promise.all(pending);
            assert.equal(await count(a), 0);
            await assert.rejects(auth.current(result.token), { status: 401 });
          } finally {
            await gate.release();
            await Promise.allSettled(pending);
            await gate.drop();
          }
        },
      );
      await t.test(
        'revocation failure rolls credential and sessions back; failed HTTP does not clear cookie',
        async () => {
          const a = await account(),
            before = await hash(a);
          await pool.query(
            `CREATE FUNCTION "${schema}".reject_revocation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD."userId"='${a.user.id}'::uuid THEN RAISE EXCEPTION 'injected revocation failure'; END IF; RETURN OLD; END $$`,
          );
          await pool.query(
            `CREATE TRIGGER reject_revocation BEFORE DELETE ON "${schema}"."Session" FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_revocation()`,
          );
          try {
            app.get(MutationGuard).attempts.clear();
            await expectError(
              await post(a.token, input()),
              500,
              'INTERNAL_ERROR',
            );
            assert.equal(await hash(a), before);
            assert.equal(await count(a), 2);
            assert.equal((await auth.current(a.token)).id, a.user.id);
          } finally {
            await pool.query(
              `DROP TRIGGER reject_revocation ON "${schema}"."Session"`,
            );
            await pool.query(`DROP FUNCTION "${schema}".reject_revocation()`);
          }
        },
      );
    } finally {
      try {
        await app?.close();
      } finally {
        try {
          if (created) await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
        } finally {
          await pool.end();
          if (previous === undefined) delete process.env.DATABASE_URL;
          else process.env.DATABASE_URL = previous;
        }
      }
    }
  },
);
