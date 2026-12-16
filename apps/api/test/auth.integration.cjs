const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const argon2 = require('argon2');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');
const { createApp } = require('../dist/main');
const { DatabaseService } = require('../dist/database/database.service');
const { AuthService } = require('../dist/auth/auth.service');

test(
  'authentication over HTTP against isolated PostgreSQL',
  { timeout: 120000 },
  async (t) => {
    localEnvironment();
    const target = testTarget(
      process.env.TEST_DATABASE_URL,
      process.env.TEST_DATABASE_URL,
    );
    const schema = `frame_auth_${randomUUID().replaceAll('-', '')}`;
    const pool = new Pool({ connectionString: target.href, max: 1 });
    const url = new URL(target);
    url.searchParams.set('schema', schema);
    let app;
    try {
      assert.equal(
        (await pool.query('select current_database() as db')).rows[0].db,
        'frame_test',
      );
      await pool.query(`CREATE SCHEMA "${schema}"`);
      const result = spawnSync(
        process.execPath,
        [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
        {
          env: { ...process.env, DATABASE_URL: url.href },
          cwd: require('node:path').resolve(__dirname, '..'),
          encoding: 'utf8',
          timeout: 30000,
        },
      );
      assert.equal(result.status, 0, 'isolated migration failed');
      process.env.DATABASE_URL = url.href;
      app = await createApp();
      await app.listen(0, '127.0.0.1');
      const origin = await app.getUrl();
      const headers = {
        origin: 'http://localhost:3000',
        'content-type': 'application/json',
        'x-frame-client': 'web',
      };
      const send = (path, body, cookie, extra = {}) =>
        fetch(origin + '/api/v1/' + path, {
          method: body === undefined ? 'GET' : 'POST',
          headers: { ...headers, ...(cookie ? { cookie } : {}), ...extra },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
      const credentials = {
        email: ' PERSON@EXAMPLE.COM ',
        password: ' correct horse battery ',
        displayName: ' Person ',
      };
      const fixture = await app.get(AuthService).register({
        ...credentials,
        email: 'person@example.com',
        displayName: 'Person',
      });
      await app.get(AuthService).logout(fixture.token);
      const registered = await send('auth/login', {
        email: credentials.email,
        password: credentials.password,
      });
      assert.equal(registered.status, 200);
      for (const guard of app.get(
        require('../dist/auth/mutation.guard').MutationGuard,
        { each: true },
      ))
        guard.attempts.clear();
      assert.equal(
        registered.headers.get('cache-control'),
        'private, no-store',
      );
      const publicData = await registered.json();
      assert.deepEqual(Object.keys(publicData.user).sort(), [
        'authentication',
        'avatarUrl',
        'displayName',
        'email',
        'id',
      ]);
      assert.equal(publicData.user.email, 'person@example.com');
      assert.deepEqual(publicData.user.authentication, {
        providers: ['password'],
        canChangePassword: true,
      });
      let cookie = registered.headers.get('set-cookie');
      assert.match(cookie, /^frame_session=[A-Za-z0-9_-]{43};/);
      assert.match(cookie, /HttpOnly/);
      assert.match(cookie, /SameSite=Lax/);
      assert.match(cookie, /Path=\//);
      assert.doesNotMatch(cookie, /Domain=/);
      cookie = cookie.split(';')[0];
      const token = cookie.split('=')[1];
      const hash = createHash('sha256').update(token).digest('hex');
      const stored = await pool.query(
        `SELECT s."tokenHash",u."passwordHash" FROM "${schema}"."Session" s JOIN "${schema}"."User" u ON u.id=s."userId"`,
      );
      assert.equal(stored.rows[0].tokenHash, hash);
      assert.notEqual(hash, token);
      assert.match(stored.rows[0].passwordHash, /^\$argon2id\$/);
      assert.equal(
        await argon2.verify(stored.rows[0].passwordHash, credentials.password),
        true,
      );
      const raceFixture = await app.get(AuthService).register({
        email: 'race@example.com',
        displayName: 'Race',
        password: credentials.password,
      });
      await app.get(AuthService).logout(raceFixture.token);
      const currentIdentity = await send('me', undefined, cookie);
      assert.equal(currentIdentity.status, 200);
      assert.deepEqual(await currentIdentity.json(), publicData);
      for (const path of ['me/', 'ME', 'ME/']) {
        const response = await send(path, undefined, cookie);
        assert.equal(response.status, 200);
        assert.equal(
          response.headers.get('cache-control'),
          'private, no-store',
        );
      }
      assert.equal(
        (await send('me', undefined, 'frame_session=invalid')).status,
        401,
      );
      assert.equal(
        (
          await send('auth/login', {
            email: 'absent@example.com',
            password: 'wrong',
          })
        ).status,
        401,
      );
      assert.equal(
        (
          await send('auth/login', {
            email: 'person@example.com',
            password: 'wrong',
          })
        ).status,
        401,
      );
      const login = await send(
        'auth/login',
        { email: 'person@example.com', password: credentials.password },
        cookie,
      );
      assert.equal(login.status, 200);
      const nextCookie = login.headers.get('set-cookie').split(';')[0];
      assert.notEqual(cookie, nextCookie);
      assert.equal((await send('me', undefined, cookie)).status, 200);
      await pool.query(
        `UPDATE "${schema}"."Session" SET "expiresAt"=now()-interval '1 second'`,
      );
      assert.equal((await send('me', undefined, nextCookie)).status, 401);
      const login2 = await send(
        'auth/login',
        {
          email: 'person@example.com',
          password: credentials.password,
        },
        nextCookie,
      );
      assert.equal(login2.status, 200);
      const active = login2.headers.get('set-cookie').split(';')[0];
      const service = app.get(AuthService);
      const loginInput = {
        email: 'person@example.com',
        password: credentials.password,
      };
      const activeToken = active.split('=')[1];
      await assert.rejects(
        service.login({ ...loginInput, password: 'wrong' }),
        (error) => error.getStatus() === 401,
      );
      assert.equal(
        (await service.current(activeToken)).email,
        loginInput.email,
      );
      const otherDevice = await service.login(loginInput);
      const switching = await service.login(loginInput);
      const switched = await service.login({
        ...loginInput,
        email: 'race@example.com',
      });
      assert.equal(
        (await service.current(switched.token)).email,
        'race@example.com',
      );
      assert.equal(
        (await service.current(switching.token)).email,
        loginInput.email,
      );
      assert.equal(
        (await service.current(otherDevice.token)).email,
        loginInput.email,
      );
      const beforeRace = await service.login(loginInput);
      const replacements = await Promise.all([
        service.login(loginInput),
        service.login(loginInput),
      ]);
      assert.notEqual(replacements[0].token, replacements[1].token);
      for (const result of replacements)
        assert.equal(
          (await service.current(result.token)).email,
          loginInput.email,
        );
      assert.equal(
        (await service.current(beforeRace.token)).email,
        loginInput.email,
      );
      const logoutRace = await service.login(loginInput);
      const [loginOutcome] = await Promise.all([
        service.login(loginInput),
        service.logout(logoutRace.token),
      ]);
      assert.equal(
        (await service.current(loginOutcome.token)).email,
        loginInput.email,
      );
      await assert.rejects(
        service.current(logoutRace.token),
        (error) => error.getStatus() === 401,
      );
      assert.equal(
        (await service.current(otherDevice.token)).email,
        loginInput.email,
      );

      const rollback = await service.login(loginInput);
      await pool.query(
        `CREATE FUNCTION "${schema}".fail_session_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected failure'; END $$`,
      );
      await pool.query(
        `CREATE TRIGGER fail_session_insert BEFORE INSERT ON "${schema}"."Session" FOR EACH ROW EXECUTE FUNCTION "${schema}".fail_session_insert()`,
      );
      try {
        await assert.rejects(
          service.login(loginInput),
          (error) => error.getStatus() === 503,
        );
        assert.equal(
          (await service.current(rollback.token)).email,
          loginInput.email,
        );
      } finally {
        await pool.query(
          `DROP TRIGGER fail_session_insert ON "${schema}"."Session"`,
        );
      }
      await pool.query(`UPDATE "${schema}"."User" SET "deletedAt"=now()`);
      assert.equal((await send('me', undefined, active)).status, 401);
      assert.equal(
        (
          await send('auth/login', {
            email: 'person@example.com',
            password: credentials.password,
          })
        ).status,
        401,
      );
      await pool.query(`UPDATE "${schema}"."User" SET "deletedAt"=NULL`);
      const out = await send('auth/logout', {}, active);
      assert.equal(out.status, 204);
      assert.match(out.headers.get('set-cookie'), /Expires=Thu, 01 Jan 1970/);
      assert.equal((await send('auth/logout', {}, active)).status, 204);
      assert.equal(
        (
          await send('auth/logout', {}, undefined, {
            origin: 'https://evil.example',
          })
        ).status,
        403,
      );
      assert.equal(
        (await send('auth/logout', {}, undefined, { origin: 'null' })).status,
        403,
      );
      const missingOrigin = await fetch(origin + '/api/v1/auth/logout', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-frame-client': 'web',
        },
        body: '{}',
      });
      assert.equal(missingOrigin.status, 403);
      assert.equal(
        missingOrigin.headers.get('cache-control'),
        'private, no-store',
      );
      assert.equal(
        (
          await send('auth/logout', {}, undefined, {
            'x-frame-client': 'invalid',
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await send('auth/logout', {}, undefined, {
            'content-type': 'text/plain',
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await send('auth/login', {
            email: 'person@example.com',
            password: credentials.password,
          })
        ).status,
        429,
      );
      const db = app.get(DatabaseService);
      const saved = db.client;
      db.client = undefined;
      assert.equal((await send('auth/logout', {}, active)).status, 503);
      assert.equal((await send('me', undefined, active)).status, 503);
      db.client = saved;
      await app.close();
      app = await createApp();
      await app.listen(0, '127.0.0.1');
      const coverageOrigin = await app.getUrl();
      const coverageSend = (path, body, oldCookie) =>
        fetch(coverageOrigin + '/api/v1/' + path, {
          method: body === undefined ? 'GET' : 'POST',
          headers: { ...headers, ...(oldCookie ? { cookie: oldCookie } : {}) },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
      const coverageService = app.get(AuthService);
      const hashToken = (value) =>
        createHash('sha256').update(value).digest('hex');
      const sessionRows = async (value) =>
        (
          await pool.query(
            'SELECT "userId", "expiresAt" > now() AS active FROM "' +
              schema +
              '"."Session" WHERE "tokenHash"=$1',
            [hashToken(value)],
          )
        ).rows;
      const expiredOld = await coverageService.login(loginInput);
      const revokedOld = await coverageService.login(loginInput);
      const validOld = await coverageService.login(loginInput);
      await pool.query(
        'UPDATE "' +
          schema +
          '"."Session" SET "expiresAt"=now()-make_interval(secs => 1) WHERE "tokenHash"=$1',
        [hashToken(expiredOld.token)],
      );
      await coverageService.logout(revokedOld.token);
      const unknownOld = randomBytes(32).toString('base64url');
      for (const [label, oldToken, oldState] of [
        ['revoked', revokedOld.token, 'absent'],
        ['unknown', unknownOld, 'absent'],
        ['malformed', 'not-a-token', 'absent'],
        ['expired', expiredOld.token, 'expired'],
        ['valid', validOld.token, 'active'],
      ]) {
        const before = await sessionRows(oldToken);
        assert.equal(before.length, oldState === 'absent' ? 0 : 1, label);
        if (before.length)
          assert.equal(before[0].active, oldState === 'active', label);
        const response = await coverageSend(
          'auth/login',
          loginInput,
          'frame_session=' + oldToken,
        );
        assert.equal(response.status, 200, label);
        const setCookie = response.headers.get('set-cookie');
        assert.match(setCookie, /^frame_session=[A-Za-z0-9_-]{43};/);
        const freshCookie = setCookie.split(';')[0];
        const freshToken = freshCookie.split('=')[1];
        assert.notEqual(freshToken, oldToken, label);
        assert.equal(
          (await coverageSend('me', undefined, freshCookie)).status,
          200,
          label,
        );
        const fresh = await sessionRows(freshToken);
        assert.equal(fresh.length, 1, label);
        assert.equal(fresh[0].userId, publicData.user.id, label);
        assert.equal(fresh[0].active, true, label);
        assert.deepEqual(await sessionRows(oldToken), before, label);
      }
      const failedEmail = 'rollback@example.com';
      const registrationInput = {
        ...credentials,
        email: ' ROLLBACK@EXAMPLE.COM ',
      };
      const sessionsBeforeFailure = Number(
        (
          await pool.query(
            'SELECT count(*) AS n FROM "' + schema + '"."Session"',
          )
        ).rows[0].n,
      );
      try {
        await pool.query(
          'CREATE FUNCTION "' +
            schema +
            '".fail_registration_session() RETURNS trigger LANGUAGE plpgsql AS ' +
            String.fromCharCode(36, 36) +
            " BEGIN RAISE EXCEPTION 'injected registration failure'; END " +
            String.fromCharCode(36, 36),
        );
        await pool.query(
          'CREATE TRIGGER fail_registration_session BEFORE INSERT ON "' +
            schema +
            '"."Session" FOR EACH ROW EXECUTE FUNCTION "' +
            schema +
            '".fail_registration_session()',
        );
        await assert.rejects(
          app.get(AuthService).register({
            ...registrationInput,
            email: failedEmail,
            displayName: 'Person',
          }),
          { status: 503 },
        );
        assert.equal(
          Number(
            (
              await pool.query(
                'SELECT count(*) AS n FROM "' +
                  schema +
                  '"."User" WHERE email=$1',
                [failedEmail],
              )
            ).rows[0].n,
          ),
          0,
        );
        assert.equal(
          Number(
            (
              await pool.query(
                'SELECT count(*) AS n FROM "' + schema + '"."Session"',
              )
            ).rows[0].n,
          ),
          sessionsBeforeFailure,
        );
      } finally {
        await pool.query(
          'DROP TRIGGER IF EXISTS fail_registration_session ON "' +
            schema +
            '"."Session"',
        );
        await pool.query(
          'DROP FUNCTION IF EXISTS "' +
            schema +
            '".fail_registration_session()',
        );
      }
      const retryFixture = await app.get(AuthService).register({
        ...registrationInput,
        email: failedEmail,
        displayName: 'Person',
      });
      await app.get(AuthService).logout(retryFixture.token);
      for (const guard of app.get(
        require('../dist/auth/mutation.guard').MutationGuard,
        { each: true },
      ))
        guard.attempts.clear();
      const retried = await coverageSend('auth/login', {
        email: failedEmail,
        password: registrationInput.password,
      });
      assert.equal(retried.status, 200);
      const retriedBody = await retried.json();
      assert.equal(retriedBody.user.email, failedEmail);
      assert.equal(
        (
          await coverageSend(
            'me',
            undefined,
            retried.headers.get('set-cookie').split(';')[0],
          )
        ).status,
        200,
      );
      assert.equal(
        Number(
          (
            await pool.query(
              'SELECT count(*) AS n FROM "' +
                schema +
                '"."Session" s JOIN "' +
                schema +
                '"."User" u ON u.id=s."userId" WHERE u.email=$1',
              [failedEmail],
            )
          ).rows[0].n,
        ),
        1,
      );
      await app.close();
      app = undefined;
      process.env.NODE_ENV = 'production';
      process.env.FRAME_WEB_ORIGIN = 'https://frame.example';
      process.env.FRAME_AUTH_COOKIE_MODE = 'secure';
      app = await createApp();
      await app.listen(0, '127.0.0.1');
      const productionLogin = await fetch(
        (await app.getUrl()) + '/api/v1/auth/login',
        {
          method: 'POST',
          headers: {
            origin: 'https://frame.example',
            'content-type': 'application/json',
            'x-frame-client': 'web',
          },
          body: JSON.stringify({
            email: 'person@example.com',
            password: credentials.password,
          }),
        },
      );
      assert.equal(productionLogin.status, 200);
      const secureCookie = productionLogin.headers.get('set-cookie');
      assert.match(secureCookie, /^__Host-frame_session=/);
      assert.match(secureCookie, /Secure/);
      assert.match(secureCookie, /HttpOnly/);
      assert.match(secureCookie, /SameSite=Lax/);
      assert.match(secureCookie, /Path=\//);
      assert.doesNotMatch(secureCookie, /Domain=/);
      await pool.query(
        `UPDATE "${schema}"."User" SET "passwordHash"='invalid-hash' WHERE email='person@example.com'`,
      );
      const invalidHashLogin = await fetch(
        (await app.getUrl()) + '/api/v1/auth/login',
        {
          method: 'POST',
          headers: {
            origin: 'https://frame.example',
            'content-type': 'application/json',
            'x-frame-client': 'web',
          },
          body: JSON.stringify({
            email: 'person@example.com',
            password: credentials.password,
          }),
        },
      );
      assert.equal(invalidHashLogin.status, 401);
    } finally {
      await app?.close();
      await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await pool.end();
    }
  },
);
