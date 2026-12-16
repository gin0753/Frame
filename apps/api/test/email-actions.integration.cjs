const { ServiceUnavailableException } = require('@nestjs/common');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');
const { createApp } = require('../dist/main');
const { AuthService } = require('../dist/auth/auth.service');
const { EmailActionService } = require('../dist/auth/email-action.service');
const { EmailDelivery } = require('../dist/auth/email-delivery.service');
const { DatabaseService } = require('../dist/database/database.service');
const { MutationGuard } = require('../dist/auth/mutation.guard');
const digest = (value) => createHash('sha256').update(value).digest('hex');

test(
  'email actions on isolated PostgreSQL: ownership, lifecycle, atomicity and deterministic locking',
  { timeout: 240000 },
  async (t) => {
    localEnvironment();
    const target = testTarget(
      process.env.TEST_DATABASE_URL,
      process.env.TEST_DATABASE_URL,
    );
    const pool = new Pool({ connectionString: target.href });
    const schema = `frame_email_${randomUUID().replaceAll('-', '')}`;
    const url = new URL(target);
    url.searchParams.set('schema', schema);
    url.searchParams.set('application_name', schema);
    const names = [
      'DATABASE_URL',
      'FRAME_EMAIL_DELIVERY',
      'FRAME_WEB_ORIGIN',
      'FRAME_AUTH_COOKIE_MODE',
      'NODE_ENV',
    ];
    const previous = Object.fromEntries(names.map((n) => [n, process.env[n]]));
    let app,
      created = false,
      blocker;
    try {
      assert.equal(
        (await pool.query('select current_database() as db')).rows[0].db,
        'frame_test',
      );
      await pool.query(`CREATE SCHEMA "${schema}"`);
      created = true;
      const env = { ...process.env, DATABASE_URL: url.href };
      const migrated = spawnSync(
        process.execPath,
        [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
        {
          cwd: require('node:path').join(__dirname, '..'),
          env,
          encoding: 'utf8',
          timeout: 30000,
        },
      );
      assert.equal(migrated.status, 0, 'disposable migration deployment');
      Object.assign(process.env, {
        DATABASE_URL: url.href,
        FRAME_EMAIL_DELIVERY: 'mailpit',
        FRAME_WEB_ORIGIN: 'http://localhost:3000',
        FRAME_AUTH_COOKIE_MODE: 'local',
        NODE_ENV: 'test',
      });
      app = await createApp();
      await app.listen(0, '127.0.0.1');
      const origin = await app.getUrl(),
        auth = app.get(AuthService),
        actions = app.get(EmailActionService),
        mail = app.get(EmailDelivery),
        client = app.get(DatabaseService).client;
      const messages = [];
      mail.send = async (email, purpose, token) =>
        messages.push({ email, purpose, token });
      let serial = 0;
      const password = 'synthetic original password',
        next = 'synthetic owner replacement';
      const input = () => ({
        email: `email-${++serial}@example.test`,
        displayName: 'Synthetic Reader',
        password,
      });
      const account = () => auth.register(input());
      const resetLimits = () => {
        for (const guard of app.get(MutationGuard, { each: true }))
          guard.attempts.clear();
      };
      const post = async (path, body, cookie) => {
        const r = await fetch(origin + '/api/v1/' + path, {
          method: 'POST',
          headers: {
            origin: 'http://localhost:3000',
            'content-type': 'application/json',
            'x-frame-client': 'web',
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify(body),
        });
        return {
          status: r.status,
          cookie: r.headers.get('set-cookie'),
          cache: r.headers.get('cache-control'),
          body: r.status === 204 ? undefined : await r.json(),
        };
      };
      const issue = async (a, purpose = 'reset') => {
        await actions.request(a.user.email, purpose);
        const message = messages.at(-1);
        assert.ok(message.token);
        return message.token;
      };
      const observe = (promise) => {
        promise.catch(() => {});
        return promise;
      };
      const waitLocks = async (n) => {
        const end = Date.now() + 3000;
        while (Date.now() < end) {
          const result = await pool.query(
            "SELECT count(*)::int n FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock'",
            [schema],
          );
          if (result.rows[0].n >= n) return;
          await new Promise((r) => setTimeout(r, 5));
        }
        assert.fail('Expected database lock wait was not observed');
      };
      const holdUser = async (id) => {
        blocker = await pool.connect();
        await blocker.query('BEGIN');
        await blocker.query(
          `SELECT id FROM "${schema}"."User" WHERE id=$1 FOR UPDATE`,
          [id],
        );
      };
      const release = async () => {
        if (blocker) {
          await blocker.query('ROLLBACK');
          blocker.release();
          blocker = undefined;
        }
      };
      await t.test(
        'disabled delivery cannot create an account or session',
        async () => {
          mail.mode = 'disabled';
          const { password: ignored, ...data } = input();
          void ignored;
          const r = await post('auth/register', data);
          assert.equal(r.status, 503);
          assert.equal(r.cookie, null);
          assert.equal(
            await client.user.count({ where: { email: data.email } }),
            0,
          );
          mail.mode = 'mailpit';
          resetLimits();
        },
      );
      await t.test(
        'pending registration requires explicit password confirmation and issues one fresh session',
        async () => {
          const { password: ignored, ...data } = input();
          void ignored;
          const r = await post('auth/register', data);
          assert.equal(r.status, 201);
          assert.deepEqual(r.body, { status: 'verification_pending' });
          assert.equal(r.cookie, null);
          const token = messages.at(-1).token;
          const pending = await client.user.findUnique({
            where: { email: data.email },
          });
          assert.equal(pending.emailVerificationRequired, true);
          assert.equal(pending.passwordHash, null);
          assert.equal(
            await client.session.count({ where: { userId: pending.id } }),
            0,
          );
          const login = await post('auth/login', {
            email: data.email,
            password,
          });
          assert.equal(login.status, 401);
          const row = await client.emailActionToken.findUnique({
            where: { tokenHash: digest(token) },
          });
          assert.ok(row);
          assert.ok(Math.abs(row.expiresAt - row.createdAt - 86400000) < 1000);
          assert.ok(!JSON.stringify(row).includes(token));
          const unrelated = await account();
          const verified = await post(
            'auth/email/verify',
            {
              token,
              password: next,
            },
            'frame_session=' + unrelated.token,
          );
          assert.equal(
            (await auth.current(unrelated.token)).id,
            unrelated.user.id,
          );
          assert.equal(verified.status, 200);
          assert.equal(verified.body.status, 'registered');
          assert.equal(verified.body.user.id, pending.id);
          assert.match(verified.cookie, /^frame_session=[A-Za-z0-9_-]{43};/);
          assert.match(verified.cookie, /HttpOnly/);
          assert.match(verified.cookie, /SameSite=Lax/);
          const authenticated = await fetch(origin + '/api/v1/me', {
            headers: { cookie: verified.cookie.split(';')[0] },
          });
          assert.equal(authenticated.status, 200);
          assert.equal((await authenticated.json()).user.id, pending.id);
          assert.equal(verified.cache, 'private, no-store');
          assert.equal(
            await client.session.count({ where: { userId: pending.id } }),
            1,
          );
          await assert.rejects(auth.login({ email: data.email, password }), {
            status: 401,
          });
          assert.equal(
            (await auth.login({ email: data.email, password: next })).user.id,
            pending.id,
          );
          assert.equal(
            (await post('auth/email/verify', { token, password: next })).body
              .error.code,
            'INVALID_EMAIL_ACTION',
          );
          resetLimits();
        },
      );
      await t.test(
        'email-first duplicates preserve identity; verified accounts cannot be overwritten',
        async () => {
          const { password: ignored, ...data } = input();
          void ignored;
          await actions.register(data);
          const pending = await client.user.findUnique({
            where: { email: data.email },
          });
          const original = messages.at(-1).token;
          assert.equal(pending.passwordHash, null);
          await actions.request(data.email, 'reset');
          assert.equal(
            messages.at(-1).token,
            original,
            'passwordless pending accounts cannot recover',
          );
          await actions.register({
            ...data,
            displayName: 'Untrusted replacement',
          });
          const replacement = messages.at(-1).token;
          assert.notEqual(replacement, original);
          assert.deepEqual(
            await client.user.findUnique({ where: { id: pending.id } }),
            pending,
          );
          await assert.rejects(actions.consume(original, 'verify', next), {
            status: 400,
          });
          await actions.consume(replacement, 'verify', next);
          const verified = await client.user.findUnique({
            where: { id: pending.id },
          });
          const count = messages.length;
          resetLimits();
          const conflicts = await Promise.all([
            post('auth/register', {
              ...data,
              displayName: 'Another replacement',
            }),
            post('auth/register', {
              ...data,
              displayName: 'Concurrent replacement',
            }),
          ]);
          for (const conflict of conflicts) {
            assert.equal(conflict.status, 409);
            assert.equal(conflict.body.error.code, 'EMAIL_ALREADY_REGISTERED');
            assert.equal(conflict.cookie, null);
            assert.deepEqual(Object.keys(conflict.body.error).sort(), [
              'code',
              'message',
              'requestId',
            ]);
          }
          await actions.request(data.email, 'verify');
          assert.equal(messages.length, count);
          assert.deepEqual(
            await client.user.findUnique({ where: { id: pending.id } }),
            verified,
          );
          await assert.rejects(
            actions.consume(replacement, 'verify', password),
            { status: 400 },
          );
          assert.equal(
            (await auth.login({ email: data.email, password: next })).user.id,
            pending.id,
          );
          resetLimits();
        },
      );
      await t.test(
        'verified Google-only registration conflicts without sending mail or adding credentials',
        async () => {
          const google = await client.user.create({
            data: {
              email: 'verified-google-registration@example.test',
              displayName: 'Google owner',
              emailVerifiedAt: new Date(),
            },
          });
          await client.oAuthIdentity.create({
            data: {
              userId: google.id,
              provider: 'google',
              subject: 'verified-google-registration',
            },
          });
          const count = messages.length;
          resetLimits();
          const conflict = await post('auth/register', {
            email: google.email,
            displayName: 'Replacement',
          });
          assert.equal(conflict.status, 409);
          assert.equal(conflict.body.error.code, 'EMAIL_ALREADY_REGISTERED');
          assert.equal(conflict.cookie, null);
          assert.equal(messages.length, count);
          assert.deepEqual(
            await client.user.findUnique({ where: { id: google.id } }),
            google,
          );
          assert.equal(
            await client.emailActionToken.count({
              where: { userId: google.id },
            }),
            0,
          );
          resetLimits();
        },
      );
      await t.test(
        'legacy pending registration keeps its existing link but only the mailbox password survives',
        async () => {
          const a = await account();
          await client.user.update({
            where: { id: a.user.id },
            data: { emailVerificationRequired: true },
          });
          const token = await issue(a, 'verify');
          const before = await client.user.findUnique({
            where: { id: a.user.id },
          });
          await actions.register({
            email: a.user.email,
            displayName: 'Ignored duplicate',
          });
          assert.deepEqual(
            await client.user.findUnique({ where: { id: a.user.id } }),
            before,
          );
          const latest = messages.at(-1).token;
          await assert.rejects(auth.login({ email: a.user.email, password }), {
            status: 403,
          });
          await actions.consume(latest, 'verify', next);
          await assert.rejects(auth.current(a.token), { status: 401 });
          await assert.rejects(actions.consume(token, 'verify', password), {
            status: 400,
          });
          await assert.rejects(auth.login({ email: a.user.email, password }), {
            status: 401,
          });
          assert.equal(
            (await auth.login({ email: a.user.email, password: next })).user.id,
            a.user.id,
          );
        },
      );
      await t.test(
        'session issuance failure rolls pending verification, password and revocation back; retry is safe',
        async () => {
          const { password: ignored, ...data } = input();
          void ignored;
          await actions.register(data);
          const token = messages.at(-1).token;
          const user = await client.user.findUnique({
            where: { email: data.email },
          });
          const {
            createSession,
            sessionToken,
          } = require('../dist/auth/session');
          const oldToken = sessionToken();
          await createSession(client, user.id, oldToken);
          await pool.query(
            `CREATE FUNCTION "${schema}".reject_registration_session() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic session failure'; END $$`,
          );
          await pool.query(
            `CREATE TRIGGER reject_registration_session BEFORE INSERT ON "${schema}"."Session" FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_registration_session()`,
          );
          resetLimits();
          try {
            const r = await post('auth/email/verify', {
              token,
              password: next,
            });
            assert.equal(r.status, 500);
            assert.equal(r.cookie, null);
            assert.deepEqual(
              await client.user.findUnique({ where: { id: user.id } }),
              user,
            );
            assert.equal(
              await client.emailActionToken.count({
                where: { userId: user.id },
              }),
              1,
            );
            assert.equal((await auth.current(oldToken)).id, user.id);
          } finally {
            await pool.query(
              `DROP TRIGGER reject_registration_session ON "${schema}"."Session"`,
            );
            await pool.query(
              `DROP FUNCTION "${schema}".reject_registration_session()`,
            );
          }
          const retry = await post('auth/email/verify', {
            token,
            password: next,
          });
          assert.equal(retry.status, 200);
          assert.equal(retry.body.status, 'registered');
          await assert.rejects(auth.current(oldToken), { status: 401 });
          assert.equal(
            await client.session.count({ where: { userId: user.id } }),
            1,
          );
          assert.equal(
            (await auth.current(retry.cookie.split(';')[0].split('=')[1])).id,
            user.id,
          );
          const replay = await post('auth/email/verify', {
            token,
            password: next,
          });
          assert.equal(replay.status, 400);
          assert.equal(replay.cookie, null);
          resetLimits();
        },
      );
      await t.test(
        'concurrent pending registration verification issues exactly one session',
        async () => {
          const { password: ignored, ...data } = input();
          void ignored;
          await actions.register(data);
          const token = messages.at(-1).token;
          const results = await Promise.allSettled([
            actions.consume(token, 'verify', next),
            actions.consume(token, 'verify', next),
          ]);
          assert.equal(
            results.filter((r) => r.status === 'fulfilled').length,
            1,
          );
          assert.equal(
            results.filter((r) => r.status === 'rejected').length,
            1,
          );
          const user = await client.user.findUnique({
            where: { email: data.email },
          });
          assert.equal(
            await client.session.count({ where: { userId: user.id } }),
            1,
          );
        },
      );
      await t.test(
        'verification of an existing legacy account does not auto-authenticate',
        async () => {
          const a = await account();
          const token = await issue(a, 'verify');
          resetLimits();
          const r = await post('auth/email/verify', { token, password: next });
          assert.equal(r.status, 200);
          assert.deepEqual(r.body, { status: 'verified' });
          assert.equal(r.cookie, null);
          assert.equal(
            await client.session.count({ where: { userId: a.user.id } }),
            0,
          );
          resetLimits();
        },
      );
      await t.test(
        'resend replacement, purpose binding, expiry and invalid tokens are enforced',
        async () => {
          const a = await account(),
            first = await issue(a, 'verify'),
            second = await issue(a, 'verify');
          assert.notEqual(first, second);
          await assert.rejects(actions.consume(first, 'verify', next), {
            status: 400,
          });
          await assert.rejects(actions.consume(second, 'reset', next), {
            status: 400,
          });
          await client.emailActionToken.updateMany({
            where: { userId: a.user.id },
            data: { expiresAt: new Date(0) },
          });
          await assert.rejects(actions.consume(second, 'verify', next), {
            status: 400,
          });
          await assert.rejects(actions.consume('A'.repeat(43), 'reset', next), {
            status: 400,
          });
        },
      );
      await t.test(
        'mailbox owner replaces pre-registered/legacy credential and revokes attacker sessions',
        async () => {
          const a = await account();
          const another = await auth.login({ email: a.user.email, password });
          const before = await client.user.findUnique({
            where: { id: a.user.id },
          });
          assert.equal(before.emailVerifiedAt, null);
          const token = await issue(a, 'verify');
          await actions.consume(token, 'verify', next);
          const after = await client.user.findUnique({
            where: { id: a.user.id },
          });
          assert.ok(after.emailVerifiedAt);
          assert.equal(after.emailVerificationRequired, false);
          assert.equal(after.displayName, before.displayName);
          assert.equal(after.email, before.email);
          await assert.rejects(auth.current(a.token), { status: 401 });
          await assert.rejects(auth.current(another.token), { status: 401 });
          await assert.rejects(auth.login({ email: a.user.email, password }), {
            status: 401,
          });
          assert.ok(
            (await auth.login({ email: a.user.email, password: next })).token,
          );
        },
      );
      await t.test(
        'forgot/resend have generic acceptance for eligible, unknown, Google-only and deleted accounts',
        async () => {
          const a = await account(),
            deleted = await account();
          await client.user.update({
            where: { id: deleted.user.id },
            data: { deletedAt: new Date() },
          });
          const google = await client.user.create({
            data: {
              email: 'google-only@example.test',
              displayName: 'Google',
              passwordHash: null,
            },
          });
          await client.oAuthIdentity.create({
            data: {
              userId: google.id,
              provider: 'google',
              subject: 'email-test-google',
            },
          });
          const beforeMessages = messages.length;
          for (const email of [
            a.user.email,
            'unknown@example.test',
            google.email,
            deleted.user.email,
          ])
            for (const path of ['auth/password/forgot', 'auth/email/resend']) {
              resetLimits();
              const r = await post(path, { email });
              assert.equal(r.status, 202);
              assert.deepEqual(r.body, { status: 'accepted' });
              assert.equal(r.cookie, null);
            }
          assert.equal(messages.length - beforeMessages, 2);
          assert.ok(
            messages
              .slice(beforeMessages)
              .every(
                (message) => message.email === a.user.email && message.token,
              ),
          );
          assert.equal(
            (await client.user.findUnique({ where: { id: google.id } }))
              .passwordHash,
            null,
          );
          assert.equal(
            await client.emailActionToken.count({
              where: { userId: google.id },
            }),
            0,
          );
          resetLimits();
        },
      );
      await t.test(
        'provider failures keep generic acknowledgements and preserve the previously delivered token',
        async () => {
          const a = await account(),
            oldToken = await issue(a),
            saved = mail.send;
          mail.send = async () => {
            throw new ServiceUnavailableException(
              'synthetic private provider error',
            );
          };
          try {
            for (const email of [a.user.email, 'unknown@example.test']) {
              const r = await post('auth/password/forgot', { email });
              assert.equal(r.status, 202);
              assert.deepEqual(r.body, { status: 'accepted' });
              assert.doesNotMatch(
                JSON.stringify(r.body),
                /synthetic|tokenHash|passwordHash/,
              );
            }
            assert.equal(
              await client.emailActionToken.count({
                where: { userId: a.user.id, tokenHash: digest(oldToken) },
              }),
              1,
            );
          } finally {
            mail.send = saved;
            resetLimits();
          }
        },
      );
      await t.test(
        'independent resend/reset throttles enforce per-address and per-mailbox budgets',
        async () => {
          const email = 'unknown-limit@example.test';
          for (let n = 0; n < 3; n++)
            assert.equal(
              (await post('auth/email/resend', { email })).status,
              202,
            );
          assert.equal(
            (await post('auth/email/resend', { email })).status,
            429,
          );
          assert.equal(
            (await post('auth/password/forgot', { email })).status,
            202,
          );
          resetLimits();
        },
      );
      await t.test(
        'valid reset invalidates both purposes, every session, and the old password',
        async () => {
          const a = await account();
          await auth.login({ email: a.user.email, password });
          await issue(a, 'verify');
          const token = await issue(a);
          const r = await post('auth/password/reset', {
            token,
            password: next,
          });
          assert.equal(r.status, 204);
          assert.equal(r.cookie, null);
          assert.equal(
            await client.session.count({ where: { userId: a.user.id } }),
            0,
          );
          assert.equal(
            await client.emailActionToken.count({
              where: { userId: a.user.id },
            }),
            0,
          );
          await assert.rejects(auth.login({ email: a.user.email, password }), {
            status: 401,
          });
          assert.ok(
            (await auth.login({ email: a.user.email, password: next })).token,
          );
          resetLimits();
        },
      );
      await t.test(
        'password change makes previously issued email actions ineligible',
        async () => {
          const a = await account(),
            token = await issue(a);
          const session = await auth.currentSession(a.token);
          await auth.changePassword(a.user.id, session.sessionId, {
            currentPassword: password,
            newPassword: next,
          });
          await assert.rejects(
            actions.consume(token, 'reset', 'a different synthetic password'),
            { status: 400 },
          );
        },
      );
      await t.test(
        'two consumers blocked on the same User produce exactly one committed reset',
        async () => {
          const a = await account(),
            token = await issue(a);
          await holdUser(a.user.id);
          const pending = [
            observe(actions.consume(token, 'reset', next)),
            observe(
              actions.consume(token, 'reset', 'another synthetic replacement'),
            ),
          ];
          try {
            await waitLocks(2);
          } finally {
            await release();
          }
          const results = await Promise.allSettled(pending);
          assert.equal(
            results.filter((r) => r.status === 'fulfilled').length,
            1,
          );
          assert.equal(
            results.filter((r) => r.status === 'rejected').length,
            1,
          );
          assert.equal(
            await client.emailActionToken.count({
              where: { userId: a.user.id },
            }),
            0,
          );
          assert.equal(
            await client.session.count({ where: { userId: a.user.id } }),
            0,
          );
        },
      );
      await t.test(
        'reset winning User coordination prevents an old verified login from issuing a session',
        async () => {
          const a = await account(),
            token = await issue(a);
          await holdUser(a.user.id);
          const resetting = observe(actions.consume(token, 'reset', next));
          let login;
          try {
            await waitLocks(1);
            login = observe(auth.login({ email: a.user.email, password }));
            await waitLocks(2);
          } finally {
            await release();
          }
          await resetting;
          await assert.rejects(login, { status: 401 });
          assert.equal(
            await client.session.count({ where: { userId: a.user.id } }),
            0,
          );
        },
      );
      await t.test(
        'email delivery does not retain the User row lock',
        async () => {
          const a = await account(),
            saved = mail.send;
          mail.send = async () => {
            const other = await pool.connect();
            try {
              await other.query('BEGIN');
              await other.query(
                `SELECT id FROM "${schema}"."User" WHERE id=$1 FOR UPDATE NOWAIT`,
                [a.user.id],
              );
            } finally {
              await other.query('ROLLBACK');
              other.release();
            }
          };
          try {
            await actions.request(a.user.email, 'reset');
          } finally {
            mail.send = saved;
          }
        },
      );
      await t.test(
        'a failed delayed delivery cannot invalidate a newer successfully delivered token',
        async () => {
          const a = await account(),
            saved = mail.send;
          let rejectDelivery, started;
          const ready = new Promise((resolve) => {
            started = resolve;
          });
          mail.send = async () => {
            started();
            return new Promise((_, reject) => {
              rejectDelivery = reject;
            });
          };
          const failing = observe(actions.request(a.user.email, 'reset'));
          await ready;
          mail.send = saved;
          const token = await issue(a);
          rejectDelivery(new ServiceUnavailableException());
          assert.deepEqual(await failing, { status: 'accepted' });
          assert.ok(
            await client.emailActionToken.findUnique({
              where: { tokenHash: digest(token) },
            }),
          );
          await actions.consume(token, 'reset', next);
        },
      );
      await t.test(
        'expired action cleanup is limited to 100 rows per issuance',
        async () => {
          const users = Array.from({ length: 105 }, (_, n) => ({
            id: randomUUID(),
            email: `cleanup-${n}@example.test`,
            displayName: 'Cleanup',
          }));
          await client.user.createMany({ data: users });
          await client.emailActionToken.createMany({
            data: users.map((user) => ({
              userId: user.id,
              purpose: 'reset',
              tokenHash: digest(user.id),
              credentialDigest: digest(''),
              expiresAt: new Date(0),
            })),
          });
          const a = await account();
          const before = await client.emailActionToken.count({
            where: { expiresAt: { lt: new Date() } },
          });
          await actions.request(a.user.email, 'reset');
          assert.equal(
            await client.emailActionToken.count({
              where: { expiresAt: { lt: new Date() } },
            }),
            before - 100,
          );
          await actions.request(a.user.email, 'reset');
          assert.equal(
            await client.emailActionToken.count({
              where: { expiresAt: { lt: new Date() } },
            }),
            0,
          );
        },
      );
      await t.test(
        'expiry while waiting for User is checked against the post-wait database clock',
        async () => {
          const a = await account(),
            token = await issue(a);
          await pool.query(
            `UPDATE "${schema}"."EmailActionToken" SET "expiresAt"=clock_timestamp()+interval '500 milliseconds' WHERE "userId"=$1`,
            [a.user.id],
          );
          await holdUser(a.user.id);
          const pending = observe(actions.consume(token, 'reset', next));
          try {
            await waitLocks(1);
            for (let n = 0; n < 100; n++) {
              const expired = await pool.query(
                `SELECT "expiresAt"<=clock_timestamp() expired FROM "${schema}"."EmailActionToken" WHERE "userId"=$1`,
                [a.user.id],
              );
              if (expired.rows[0].expired) break;
              await new Promise((resolve) => setTimeout(resolve, 5));
            }
          } finally {
            await release();
          }
          await assert.rejects(pending, { status: 400 });
          assert.equal((await auth.current(a.token)).id, a.user.id);
        },
      );
      await t.test(
        'independently valid Google issuance after reset coordinates on User and remains valid',
        async () => {
          const { IdentityService } = require('../dist/auth/identity.service');
          const identity = app.get(IdentityService),
            a = await account(),
            token = await issue(a);
          await client.oAuthIdentity.create({
            data: {
              userId: a.user.id,
              provider: 'google',
              subject: 'reset-coordination',
            },
          });
          await holdUser(a.user.id);
          const resetting = observe(actions.consume(token, 'reset', next));
          let google;
          try {
            await waitLocks(1);
            google = observe(
              identity.authenticateGoogle({
                subject: 'reset-coordination',
                email: a.user.email,
                emailVerified: true,
              }),
            );
            await waitLocks(2);
          } finally {
            await release();
          }
          await resetting;
          const issued = await google;
          await assert.rejects(auth.current(a.token), { status: 401 });
          assert.equal((await auth.current(issued.token)).id, a.user.id);
          assert.equal(
            await client.session.count({ where: { userId: a.user.id } }),
            1,
          );
        },
      );
      await t.test(
        'revocation failure rolls password, ownership and token consumption back atomically',
        async () => {
          const a = await account(),
            token = await issue(a),
            before = await client.user.findUnique({ where: { id: a.user.id } });
          await pool.query(
            `CREATE FUNCTION "${schema}".reject_reset() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD."userId"='${a.user.id}'::uuid THEN RAISE EXCEPTION 'synthetic fault'; END IF; RETURN OLD; END $$`,
          );
          await pool.query(
            `CREATE TRIGGER reject_reset BEFORE DELETE ON "${schema}"."Session" FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_reset()`,
          );
          try {
            const r = await post('auth/password/reset', {
              token,
              password: next,
            });
            assert.equal(r.status, 500);
            const after = await client.user.findUnique({
              where: { id: a.user.id },
            });
            assert.equal(after.passwordHash, before.passwordHash);
            assert.equal(after.emailVerifiedAt, null);
            assert.ok(
              await client.emailActionToken.findUnique({
                where: { tokenHash: digest(token) },
              }),
            );
            assert.equal((await auth.current(a.token)).id, a.user.id);
          } finally {
            await pool.query(
              `DROP TRIGGER reject_reset ON "${schema}"."Session"`,
            );
            await pool.query(`DROP FUNCTION "${schema}".reject_reset()`);
          }
          await actions.consume(token, 'reset', next);
        },
      );
      await t.test(
        'no GET action endpoint mutates security state and wrong-origin POST is rejected',
        async () => {
          const a = await account(),
            token = await issue(a);
          const r = await fetch(origin + '/api/v1/auth/password/reset');
          assert.equal(r.status, 404);
          assert.ok(
            await client.emailActionToken.findUnique({
              where: { tokenHash: digest(token) },
            }),
          );
          const bad = await fetch(origin + '/api/v1/auth/password/reset', {
            method: 'POST',
            headers: {
              origin: 'https://untrusted.test',
              'content-type': 'application/json',
              'x-frame-client': 'web',
            },
            body: JSON.stringify({ token, password: next }),
          });
          assert.equal(bad.status, 403);
        },
      );
    } finally {
      if (blocker) {
        await blocker.query('ROLLBACK').catch(() => {});
        blocker.release();
      }
      try {
        await app?.close();
      } finally {
        try {
          if (created) await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
        } finally {
          await pool.end();
          for (const name of names)
            if (previous[name] === undefined) delete process.env[name];
            else process.env[name] = previous[name];
        }
      }
    }
  },
);
