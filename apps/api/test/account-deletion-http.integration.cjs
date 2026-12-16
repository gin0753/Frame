const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const { Pool } = require('pg');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');

test(
  'isolated HTTP deletion and production-like Library gating',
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
    let app;
    try {
      await admin.query(`CREATE SCHEMA "${schema}"`);
      const migration = spawnSync(
        process.execPath,
        [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
        {
          cwd: resolve(__dirname, '..'),
          env: { ...process.env, DATABASE_URL: url.href },
          encoding: 'utf8',
          timeout: 30000,
        },
      );
      assert.equal(
        migration.status,
        0,
        'Isolated migration failed; diagnostics withheld',
      );
      Object.assign(process.env, {
        DATABASE_URL: url.href,
        NODE_ENV: 'test',
        FRAME_WEB_ORIGIN: 'http://localhost:3000',
        FRAME_AUTH_COOKIE_MODE: 'local',
        FRAME_EMAIL_DELIVERY: 'disabled',
        TMDB_ENABLED: 'false',
      });
      delete process.env.FRAME_LIBRARY_DEV_ENABLED;
      delete process.env.FRAME_LIBRARY_DEV_ATTESTATION;
      delete process.env.FRAME_LIBRARY_ISOLATED_TEST_MODE;
      const { createApp } = require('../dist/main');
      app = await createApp();
      await app.listen(0, '127.0.0.1');
      const origin = await app.getUrl();
      const headers = {
        origin: 'http://localhost:3000',
        'x-frame-client': 'web',
        'content-type': 'application/json',
      };
      const credentials = {
        email: randomUUID() + '@example.invalid',
        displayName: 'Temporary',
        password: 'safe-test-password-123',
      };
      const fixture = await app
        .get(require('../dist/auth/auth.service').AuthService)
        .register(credentials);
      const id = fixture.user.id;
      const cookie = 'frame_session=' + fixture.token;
      const own = {
        ...headers,
        cookie,
        'x-frame-user': id,
        'x-frame-expected-user-id': id,
      };
      const deletion = (extra, password) =>
        fetch(`${origin}/api/v1/me`, {
          method: 'DELETE',
          headers: { ...own, ...extra },
          body: JSON.stringify({ method: 'password', password }),
        });
      assert.equal(
        (
          await deletion(
            { 'x-frame-user': randomUUID() },
            'safe-test-password-123',
          )
        ).status,
        401,
      );
      assert.equal((await deletion({}, 'wrong-password')).status, 400);
      assert.equal(
        (await fetch(`${origin}/api/v1/me`, { headers: { cookie } })).status,
        200,
      );
      // The Nest app remains connected to the disposable test schema. Only the
      // guard's process configuration is switched to simulate production policy.
      const simulated = new URL(url);
      simulated.username = 'release_user';
      process.env.DATABASE_URL = simulated.href;
      process.env.NODE_ENV = 'production';
      const library = () =>
        fetch(`${origin}/api/v1/me/library/550`, {
          method: 'PATCH',
          headers: own,
          body: JSON.stringify({ inWatchlist: true, isFavorite: true }),
        });
      assert.equal((await library()).status, 503);
      process.env.FRAME_LIBRARY_PRODUCTION_ENABLED = 'true';
      process.env.FRAME_LIBRARY_PRODUCTION_DATASET = 'fresh';
      assert.equal((await library()).status, 200);
      const watched = await fetch(`${origin}/api/v1/me/library/550`, {
        method: 'PATCH',
        headers: own,
        body: JSON.stringify({ isWatched: true, viewedOn: '2020-02-29' }),
      });
      assert.equal(watched.status, 200);
      const membership = await watched.json();
      assert.equal(membership.inWatchlist, true);
      assert.equal(membership.isFavorite, true);
      assert.equal(membership.isWatched, true);
      assert.equal(membership.viewedOn, '2020-02-29');
      const other = await fetch(
        `${origin}/api/v1/me/library?collection=watchlist`,
        { headers: { cookie, 'x-frame-expected-user-id': randomUUID() } },
      );
      assert.equal(other.status, 401);
      assert.equal((await deletion({}, 'safe-test-password-123')).status, 204);
      assert.equal(
        (await fetch(`${origin}/api/v1/me`, { headers: { cookie } })).status,
        401,
      );
      process.env.NODE_ENV = 'test';
      const { DatabaseService } = require('../dist/database/database.service');
      const { EmailDelivery } = require('../dist/auth/email-delivery.service');
      const { sessionToken, createSession } = require('../dist/auth/session');
      const db = app.get(DatabaseService);
      const googleUser = await db.client.user.create({
        data: {
          email: randomUUID() + '@example.invalid',
          displayName: 'Google test',
          emailVerifiedAt: new Date(),
          identities: { create: { provider: 'google', subject: randomUUID() } },
        },
      });
      const token = sessionToken();
      await createSession(db.client, googleUser.id, token);
      const googleCookie = 'frame_session=' + token;
      let code;
      const delivery = app.get(EmailDelivery);
      delivery.mode = 'mailpit';
      delivery.send = async (to, purpose, value) => {
        assert.equal(to, googleUser.email);
        assert.equal(purpose, 'delete');
        code = value;
      };
      const ownGoogle = {
        ...headers,
        cookie: googleCookie,
        'x-frame-user': googleUser.id,
      };
      assert.equal(
        (
          await fetch(origin + '/api/v1/me/deletion-challenge', {
            method: 'POST',
            headers: ownGoogle,
            body: JSON.stringify({ email: 'other@example.invalid' }),
          })
        ).status,
        400,
      );
      const { MutationGuard } = require('../dist/auth/mutation.guard');
      app.get(MutationGuard).attempts.clear();
      const start = await fetch(origin + '/api/v1/me/deletion-challenge', {
        method: 'POST',
        headers: ownGoogle,
        body: '{}',
      });
      assert.equal(start.status, 204);
      const invalid = await fetch(origin + '/api/v1/me', {
        method: 'DELETE',
        headers: ownGoogle,
        body: JSON.stringify({ method: 'email', code: 'xxxxxxxxxxxx' }),
      });
      assert.equal(invalid.status, 403);
      for (let i = 0; i < 3; i++)
        assert.equal(
          (
            await fetch(origin + '/api/v1/me/deletion-challenge', {
              method: 'POST',
              headers: ownGoogle,
              body: '{}',
            })
          ).status,
          204,
        );
      assert.equal(
        (
          await fetch(origin + '/api/v1/me/deletion-challenge', {
            method: 'POST',
            headers: ownGoogle,
            body: '{}',
          })
        ).status,
        429,
      );
      app.get(MutationGuard).attempts.clear(); // Test-only reset between limit and completion checks.
      const result = await fetch(origin + '/api/v1/me', {
        method: 'DELETE',
        headers: ownGoogle,
        body: JSON.stringify({ method: 'email', code }),
      });
      assert.equal(result.status, 204);
      assert.equal(
        await db.client.user.count({ where: { id: googleUser.id } }),
        0,
      );
    } finally {
      await app?.close();
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.end();
    }
  },
);
