const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');
const { createApp } = require('../dist/main');
const { GoogleOidcService } = require('../dist/auth/google-oidc.service');
const {
  GoogleOAuthController,
} = require('../dist/auth/google-oauth.controller');
const { UnauthorizedException } = require('@nestjs/common');

test(
  'Google HTTP verifies selected identities despite existing sessions and protects transactions',
  { timeout: 120000 },
  async () => {
    localEnvironment();
    const target = testTarget(
      process.env.TEST_DATABASE_URL,
      process.env.TEST_DATABASE_URL,
    );
    const schema = `frame_google_http_${randomUUID().replaceAll('-', '')}`;
    const pool = new Pool({ connectionString: target.href });
    const url = new URL(target);
    url.searchParams.set('schema', schema);
    let app;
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
      assert.equal(migration.status, 0);
      process.env.DATABASE_URL = url.href;
      process.env.FRAME_WEB_ORIGIN = 'http://localhost:3000';
      process.env.GOOGLE_CLIENT_ID = 'test-client';
      process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
      app = await createApp();
      await app.listen(0, '127.0.0.1');
      const provider = app.get(GoogleOidcService);
      let exchanges = 0;
      let fail = false;
      let selectedB = false;
      provider.authorizationUrl = async ({ state }) =>
        new URL(`https://accounts.google.com/authorize?state=${state}`);
      provider.exchange = async () => {
        exchanges++;
        if (fail) throw new Error('private provider detail');
        return {
          subject: selectedB ? 'google-user-B' : 'google-user',
          email: selectedB ? 'google-b@example.com' : 'google@example.com',
          emailVerified: true,
          displayName: 'Google User',
        };
      };
      const origin = await app.getUrl();
      const get = (path, cookie) =>
        fetch(origin + '/api/v1/' + path, {
          redirect: 'manual',
          headers: {
            'x-forwarded-host': 'localhost:3000',
            'x-forwarded-proto': 'http',
            ...(cookie ? { cookie } : {}),
          },
        });
      const available = await get('auth/google/availability');
      assert.deepEqual(await available.json(), { available: true });
      assert.equal(available.headers.get('cache-control'), 'private, no-store');
      const start = async (source = 'login', cookie) => {
        const result = await get(`auth/google?source=${source}`, cookie);
        assert.equal(result.status, 303);
        assert.equal(result.headers.get('cache-control'), 'private, no-store');
        assert.equal(result.headers.get('referrer-policy'), 'no-referrer');
        const location = new URL(result.headers.get('location'));
        assert.equal(location.origin, 'https://accounts.google.com');
        const set = result.headers.get('set-cookie');
        assert.match(set, /HttpOnly/);
        assert.match(set, /SameSite=Lax/);
        assert.match(set, /Path=\//);
        assert.doesNotMatch(set, /Domain=/);
        return {
          state: location.searchParams.get('state'),
          cookie: set.split(';')[0],
        };
      };
      const attempt = await start('register');
      const malformed = await get(
        `auth/google/callback?state=${attempt.state}&state=${attempt.state}&code=secret`,
        attempt.cookie,
      );
      assert.equal(
        malformed.headers.get('location'),
        '/login?error=oauth_failed',
      );
      assert.equal(exchanges, 0);
      const badBinding = await get(
        `auth/google/callback?state=${attempt.state}&code=secret`,
        'frame_oauth=bad',
      );
      assert.equal(
        badBinding.headers.get('location'),
        '/login?error=oauth_expired',
      );
      assert.equal(exchanges, 0);
      const success = await get(
        `auth/google/callback?state=${attempt.state}&code=secret`,
        attempt.cookie,
      );
      assert.equal(success.headers.get('location'), '/');
      assert.equal(exchanges, 1);
      const session = success.headers.get('set-cookie').split(';')[0];
      assert.match(session, /^frame_session=/);
      assert.equal((await get('me', session)).status, 200);
      const replay = await get(
        `auth/google/callback?state=${attempt.state}&code=secret`,
        attempt.cookie,
      );
      assert.equal(
        replay.headers.get('location'),
        '/login?error=oauth_expired',
      );
      assert.equal(exchanges, 1);
      assert.equal(replay.headers.get('set-cookie'), null);
      await start('login', session);
      const independent = await start('login');
      selectedB = true;
      const alreadySignedIn = await get(
        `auth/google/callback?state=${independent.state}&code=secret`,
        `${independent.cookie}; ${session}`,
      );
      assert.equal(alreadySignedIn.headers.get('location'), '/');
      const bSession = alreadySignedIn.headers.get('set-cookie').split(';')[0];
      assert.equal(
        (await (await get('me', bSession)).json()).user.email,
        'google-b@example.com',
      );
      assert.equal(
        (await (await get('me', session)).json()).user.email,
        'google@example.com',
      );
      assert.equal(exchanges, 2);
      selectedB = false;
      const logout = await fetch(origin + '/api/v1/auth/logout', {
        method: 'POST',
        headers: {
          cookie: session,
          origin: 'http://localhost:3000',
          'content-type': 'application/json',
          'x-frame-client': 'web',
        },
        body: '{}',
      });
      assert.equal(logout.status, 204);
      assert.equal((await get('me', session)).status, 401);
      const cancel = await start('register', attempt.cookie);
      const cancelled = await get(
        `auth/google/callback?state=${cancel.state}&error=access_denied&error_description=private`,
        cancel.cookie,
      );
      assert.equal(
        cancelled.headers.get('location'),
        '/register?error=oauth_cancelled',
      );
      assert.equal(cancelled.headers.get('set-cookie'), null);
      const failed = await start('login', cancel.cookie);
      fail = true;
      const failure = await get(
        `auth/google/callback?state=${failed.state}&code=private-code`,
        failed.cookie,
      );
      assert.equal(
        failure.headers.get('location'),
        '/login?error=oauth_unavailable',
      );
      assert.equal(failure.headers.get('set-cookie'), null);
      assert.equal(
        (
          await get(
            `auth/google/callback?state=${failed.state}&code=private-code`,
            failed.cookie,
          )
        ).headers.get('location'),
        '/login?error=oauth_expired',
      );
      const old = await start('login', failed.cookie);
      const newer = await start('login', old.cookie);
      const delayed = await get(
        `auth/google/callback?state=${old.state}&code=x`,
        old.cookie,
      );
      assert.equal(delayed.headers.get('set-cookie'), null);
      assert.equal(
        delayed.headers.get('location'),
        '/login?error=oauth_expired',
      );
      assert.ok(newer.cookie);
      fail = false;
      const concurrent = await start('login', newer.cookie);
      const exchangeCount = exchanges;
      const sessionCount = (
        await pool.query(`SELECT count(*)::int AS n FROM "${schema}"."Session"`)
      ).rows[0].n;
      const gate = await pool.connect();
      await gate.query('BEGIN');
      await gate.query(
        `SELECT id FROM "${schema}"."OAuthTransaction" WHERE "stateHash" = $1 FOR UPDATE`,
        [createHash('sha256').update(concurrent.state).digest('hex')],
      );
      const pendingCallbacks = Promise.all([
        get(
          `auth/google/callback?state=${concurrent.state}&code=x`,
          concurrent.cookie,
        ),
        get(
          `auth/google/callback?state=${concurrent.state}&code=x`,
          concurrent.cookie,
        ),
      ]);
      try {
        const deadline = Date.now() + 800;
        let waiting = 0;
        while (Date.now() < deadline) {
          waiting = (
            await pool.query(
              "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname='frame_test' AND wait_event_type='Lock' AND query LIKE $1 AND query LIKE '%OAuthTransaction%'",
              [`%${schema}%`],
            )
          ).rows[0].n;
          if (waiting >= 2) break;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        assert.equal(
          waiting,
          2,
          'both callbacks reached the locked transaction',
        );
      } finally {
        await gate.query('COMMIT');
        gate.release();
      }
      const results = await pendingCallbacks;
      assert.equal(
        results.filter((r) => r.headers.get('location') === '/').length,
        1,
      );
      assert.equal(
        results.filter((r) =>
          r.headers.get('set-cookie')?.startsWith('frame_session='),
        ).length,
        1,
      );
      assert.equal(exchanges, exchangeCount + 1);
      assert.equal(
        (
          await pool.query(
            `SELECT count(*)::int AS n FROM "${schema}"."Session"`,
          )
        ).rows[0].n,
        sessionCount + 1,
      );
      await app.get(require('../dist/auth/auth.service').AuthService).register({
        email: 'password@example.com',
        displayName: 'Fixture',
        password: 'long enough password',
      });
      provider.exchange = async () => ({
        subject: 'different-subject',
        email: 'password@example.com',
        emailVerified: true,
      });
      const conflict = await start('login', concurrent.cookie);
      const conflictResponse = await get(
        `auth/google/callback?state=${conflict.state}&code=x`,
        conflict.cookie,
      );
      assert.equal(
        conflictResponse.headers.get('location'),
        '/login?error=oauth_conflict',
      );
      assert.equal(conflictResponse.headers.get('set-cookie'), null);
      await pool.query(
        `UPDATE "${schema}"."User" SET "deletedAt" = now() WHERE email = 'google@example.com'`,
      );
      provider.exchange = async () => ({
        subject: 'google-user',
        email: 'google@example.com',
        emailVerified: true,
      });
      const deleted = await start('register', conflict.cookie);
      const deletedResponse = await get(
        `auth/google/callback?state=${deleted.state}&code=x`,
        deleted.cookie,
      );
      assert.equal(
        deletedResponse.headers.get('location'),
        '/register?error=oauth_failed',
      );
      assert.equal(deletedResponse.headers.get('set-cookie'), null);
      // Reset the process-local limiter to exercise further independent scenarios.
      app.get(GoogleOAuthController).attempts.clear();
      const expired = await start('login');
      await pool.query(
        `UPDATE "${schema}"."OAuthTransaction" SET "expiresAt" = now() - interval '1 second' WHERE "stateHash" = $1`,
        [createHash('sha256').update(expired.state).digest('hex')],
      );
      assert.equal(
        (
          await get(
            `auth/google/callback?state=${expired.state}&code=x`,
            expired.cookie,
          )
        ).headers.get('location'),
        '/login?error=oauth_expired',
      );
      await pool.query(
        `CREATE FUNCTION "${schema}".reject_http_session() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF EXISTS (SELECT 1 FROM "${schema}"."User" WHERE id=NEW."userId" AND email='fail-session@example.com') THEN RAISE EXCEPTION 'private failure'; END IF; RETURN NEW; END $$`,
      );
      await pool.query(
        `CREATE TRIGGER reject_http_session BEFORE INSERT ON "${schema}"."Session" FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_http_session()`,
      );
      provider.exchange = async () => ({
        subject: 'session-failure',
        email: 'fail-session@example.com',
        emailVerified: true,
      });
      const rollback = await start('login', expired.cookie);
      const rollbackResponse = await get(
        `auth/google/callback?state=${rollback.state}&code=x`,
        rollback.cookie,
      );
      assert.equal(
        rollbackResponse.headers.get('location'),
        '/login?error=oauth_unavailable',
      );
      assert.equal(rollbackResponse.headers.get('set-cookie'), null);
      assert.equal(
        (
          await pool.query(
            `SELECT count(*)::int AS n FROM "${schema}"."User" WHERE email='fail-session@example.com'`,
          )
        ).rows[0].n,
        0,
      );
      const providerFailureCount = (
        await pool.query(
          `SELECT count(*)::int AS n FROM "${schema}"."OAuthTransaction"`,
        )
      ).rows[0].n;
      provider.authorizationUrl = async () => {
        throw new Error('private provider detail');
      };
      assert.equal(
        (await get('auth/google?source=login', rollback.cookie)).headers.get(
          'location',
        ),
        '/login?error=oauth_unavailable',
      );
      assert.equal(
        (
          await pool.query(
            `SELECT count(*)::int AS n FROM "${schema}"."OAuthTransaction"`,
          )
        ).rows[0].n,
        providerFailureCount,
      );
      const crossSite = await fetch(
        origin + '/api/v1/auth/google?source=login',
        {
          redirect: 'manual',
          headers: {
            'x-forwarded-host': 'localhost:3000',
            'x-forwarded-proto': 'http',
            'sec-fetch-site': 'cross-site',
          },
        },
      );
      assert.equal(
        crossSite.headers.get('location'),
        '/login?error=oauth_failed',
      );
      app.get(GoogleOAuthController).attempts.clear();
      for (let i = 0; i < 10; i++) await get('auth/google?source=bad');
      assert.equal(
        (await get('auth/google?source=login')).headers.get('location'),
        '/login?error=oauth_failed',
      );
      app.get(GoogleOAuthController).attempts.clear();
      provider.authorizationUrl = async ({ state }) =>
        new URL(`https://accounts.google.com/authorize?state=${state}`);
      const limited = await start('login');
      assert.equal(
        (await get('auth/google/callback?code=x', limited.cookie)).headers.get(
          'location',
        ),
        '/login?error=oauth_failed',
      );
      assert.equal(
        (
          await get(
            `auth/google/callback?state=${limited.state}&code=x&error=access_denied`,
            limited.cookie,
          )
        ).headers.get('location'),
        '/login?error=oauth_failed',
      );
      for (let i = 0; i < 18; i++)
        await get('auth/google/callback?code=x', limited.cookie);
      const beforeLimitedExchange = exchanges;
      assert.equal(
        (
          await get(
            `auth/google/callback?state=${limited.state}&code=x`,
            limited.cookie,
          )
        ).headers.get('location'),
        '/login?error=oauth_failed',
      );
      assert.equal(exchanges, beforeLimitedExchange);
      assert.equal(
        (
          await pool.query(
            `SELECT count(*)::int AS n FROM "${schema}"."OAuthTransaction" WHERE "stateHash" = $1`,
            [createHash('sha256').update(limited.state).digest('hex')],
          )
        ).rows[0].n,
        1,
      );
      app.get(GoogleOAuthController).attempts.clear();
      provider.exchange = async () => {
        throw new UnauthorizedException();
      };
      const invalidIdentity = await start('register');
      const invalidResponse = await get(
        `auth/google/callback?state=${invalidIdentity.state}&code=x`,
        invalidIdentity.cookie,
      );
      assert.equal(
        invalidResponse.headers.get('location'),
        '/register?error=oauth_failed',
      );
      assert.equal(invalidResponse.headers.get('set-cookie'), null);
      // Existing sessions cannot convert cancellation or a failed proof into success.
      app.get(GoogleOAuthController).attempts.clear();
      const invalidWithSession = await start('login', bSession);
      const rejectedWithSession = await get(
        `auth/google/callback?state=${invalidWithSession.state}&code=x`,
        `${invalidWithSession.cookie}; ${bSession}`,
      );
      assert.equal(
        rejectedWithSession.headers.get('location'),
        '/login?error=oauth_failed',
      );
      assert.equal(rejectedWithSession.headers.get('set-cookie'), null);
      const deniedWithSession = await start('login', bSession);
      const denied = await get(
        `auth/google/callback?state=${deniedWithSession.state}&error=access_denied`,
        `${deniedWithSession.cookie}; ${bSession}`,
      );
      assert.equal(
        denied.headers.get('location'),
        '/login?error=oauth_cancelled',
      );
      assert.equal(denied.headers.get('set-cookie'), null);

      const beforeUnsafe = (
        await pool.query(
          `SELECT count(*)::int AS n FROM "${schema}"."OAuthTransaction"`,
        )
      ).rows[0].n;
      for (const value of [
        'https://evil.example',
        '//evil.example',
        '/\\evil.example',
        '/login',
        '/for-you#token=secret',
        '/library?collection=other',
        '/search?q=a&q=b',
      ]) {
        app.get(GoogleOAuthController).attempts.clear();
        const rejected = await get(
          'auth/google?source=login&next=' + encodeURIComponent(value),
        );
        assert.equal(
          rejected.headers.get('location'),
          '/login?error=oauth_failed',
        );
        assert.equal(rejected.headers.get('set-cookie'), null);
      }
      assert.equal(
        (
          await get('auth/google?source=login&next=/for-you&next=/search')
        ).headers.get('location'),
        '/login?error=oauth_failed',
      );
      assert.equal(
        (
          await pool.query(
            `SELECT count(*)::int AS n FROM "${schema}"."OAuthTransaction"`,
          )
        ).rows[0].n,
        beforeUnsafe,
      );

      const destination = '/library?collection=favorites';
      const foreign = await fetch(
        origin +
          '/api/v1/auth/google?source=login&next=' +
          encodeURIComponent(destination),
        {
          redirect: 'manual',
          headers: {
            'x-forwarded-host': 'evil.example',
            'x-forwarded-proto': 'http',
          },
        },
      );
      assert.equal(
        foreign.headers.get('location'),
        'http://localhost:3000/login?next=' + encodeURIComponent(destination),
      );
      assert.equal(foreign.headers.get('set-cookie'), null);
      assert.equal(
        (
          await pool.query(
            `SELECT count(*)::int AS n FROM "${schema}"."OAuthTransaction"`,
          )
        ).rows[0].n,
        beforeUnsafe,
      );

      app.get(GoogleOAuthController).attempts.clear();
      const returnStart = await get(
        'auth/google?source=login&next=' + encodeURIComponent(destination),
        bSession,
      );
      const returnState = new URL(
        returnStart.headers.get('location'),
      ).searchParams.get('state');
      const returnCookie = returnStart.headers.get('set-cookie').split(';')[0];
      const boundDestination = (
        await pool.query(
          `SELECT destination FROM "${schema}"."OAuthTransaction" WHERE "stateHash"=$1`,
          [createHash('sha256').update(returnState).digest('hex')],
        )
      ).rows[0].destination;
      assert.equal(boundDestination, destination);
      provider.exchange = async () => ({
        subject: 'google-user-B',
        email: 'google-b@example.com',
        emailVerified: true,
      });
      const callbackPath = `auth/google/callback?state=${returnState}&code=x&next=https://evil.example`;
      const foreignCallback = await fetch(origin + '/api/v1/' + callbackPath, {
        redirect: 'manual',
        headers: {
          'x-forwarded-host': 'evil.example',
          'x-forwarded-proto': 'http',
          cookie: returnCookie,
        },
      });
      assert.equal(
        new URL(foreignCallback.headers.get('location')).origin,
        'http://localhost:3000',
      );
      assert.equal(foreignCallback.headers.get('set-cookie'), null);
      const returned = await get(callbackPath, `${returnCookie}; ${bSession}`);
      assert.equal(returned.headers.get('location'), destination);
      assert.equal(
        (
          await (
            await get('me', returned.headers.get('set-cookie').split(';')[0])
          ).json()
        ).user.email,
        'google-b@example.com',
      );
      const returnReplay = await get(
        callbackPath,
        `${returnCookie}; ${bSession}`,
      );
      assert.equal(
        returnReplay.headers.get('location'),
        '/login?error=oauth_expired',
      );
      assert.equal(returnReplay.headers.get('set-cookie'), null);
    } finally {
      if (app) await app.close();
      if (created) await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
      await pool.end();
      delete process.env.GOOGLE_CLIENT_ID;
      delete process.env.GOOGLE_CLIENT_SECRET;
    }
  },
);

test(
  'disabled and partial provider do not expose the OAuth flow',
  { timeout: 30000 },
  async () => {
    const saved = Object.fromEntries(
      ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'DATABASE_URL'].map(
        (name) => [name, process.env[name]],
      ),
    );
    delete process.env.DATABASE_URL;
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    let app;
    try {
      app = await createApp();
      await app.listen(0, '127.0.0.1');
      const availability = await fetch(
        (await app.getUrl()) + '/api/v1/auth/google/availability',
      );
      assert.deepEqual(await availability.json(), { available: false });
      let result = await fetch(
        (await app.getUrl()) + '/api/v1/auth/google?source=login',
        {
          redirect: 'manual',
          headers: {
            'x-forwarded-host': 'localhost:3000',
            'x-forwarded-proto': 'http',
          },
        },
      );
      assert.equal(
        result.headers.get('location'),
        '/login?error=oauth_unavailable',
      );
      assert.equal(result.headers.get('cache-control'), 'private, no-store');
      await app.close();
      app = undefined;
      process.env.GOOGLE_CLIENT_ID = 'partial';
      app = await createApp();
      await app.listen(0, '127.0.0.1');
      result = await fetch(
        (await app.getUrl()) + '/api/v1/auth/google?source=register',
        {
          redirect: 'manual',
          headers: {
            'x-forwarded-host': 'localhost:3000',
            'x-forwarded-proto': 'http',
          },
        },
      );
      assert.equal(
        result.headers.get('location'),
        '/register?error=oauth_unavailable',
      );
    } finally {
      if (app) await app.close();
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  },
);
