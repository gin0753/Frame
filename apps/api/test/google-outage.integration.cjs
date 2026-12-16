const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const {
  localEnvironment,
  testTarget,
  compose,
} = require('../scripts/database.cjs');
const { createApp } = require('../dist/main');
const { GoogleOidcService } = require('../dist/auth/google-oidc.service');

test(
  'Google routes and password authentication recover from isolated PostgreSQL outage',
  { timeout: 120000 },
  async () => {
    localEnvironment();
    const target = testTarget(
      process.env.TEST_DATABASE_URL,
      process.env.TEST_DATABASE_URL,
    );
    const schema = `frame_outage_${randomUUID().replaceAll('-', '')}`;
    const url = new URL(target);
    url.searchParams.set('schema', schema);
    let pool = new Pool({ connectionString: target.href });
    let app;
    let stopped = false;
    const migrate = () => {
      const result = spawnSync(
        process.execPath,
        [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
        {
          env: { ...process.env, DATABASE_URL: url.href },
          cwd: require('node:path').resolve(__dirname, '..'),
          timeout: 30000,
        },
      );
      assert.equal(result.status, 0, 'isolated migration failed');
    };
    try {
      assert.equal(
        (await pool.query('SELECT current_database() AS db')).rows[0].db,
        'frame_test',
      );
      await pool.query(`CREATE SCHEMA "${schema}"`);
      migrate();
      process.env.DATABASE_URL = url.href;
      process.env.GOOGLE_CLIENT_ID = 'test-client';
      process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
      app = await createApp();
      await app.listen(0, '127.0.0.1');
      const provider = app.get(GoogleOidcService);
      let exchanges = 0;
      provider.authorizationUrl = async ({ state }) =>
        new URL(`https://accounts.google.com/authorize?state=${state}`);
      provider.exchange = async () => {
        exchanges++;
        throw new Error('must not run');
      };
      const origin = await app.getUrl();
      const request = (path, cookie) =>
        fetch(origin + '/api/v1/' + path, {
          redirect: 'manual',
          headers: cookie ? { cookie } : {},
        });
      const started = await request('auth/google?source=login');
      const state = new URL(started.headers.get('location')).searchParams.get(
        'state',
      );
      const binding = started.headers.get('set-cookie').split(';')[0];
      await pool.end();
      pool = undefined;
      compose(['stop', 'database-test']);
      stopped = true;
      for (const response of [
        await request('auth/google?source=login'),
        await request(
          `auth/google/callback?state=${state}&code=private`,
          binding,
        ),
      ]) {
        assert.equal(
          response.headers.get('location'),
          '/login?error=oauth_unavailable',
        );
        assert.equal(
          response.headers.get('cache-control'),
          'private, no-store',
        );
        assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
        assert.equal(response.headers.get('set-cookie'), null);
      }
      assert.equal(exchanges, 0);
      compose(['up', '-d', '--wait', 'database-test']);
      stopped = false;
      pool = new Pool({ connectionString: target.href });
      await pool.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
      migrate();
      const fixture = await app
        .get(require('../dist/auth/auth.service').AuthService)
        .register({
          email: 'recover@example.com',
          displayName: 'Fixture',
          password: 'correct horse battery',
        });
      assert.equal(
        (await request('me', 'frame_session=' + fixture.token)).status,
        200,
      );
      assert.equal((await request('auth/google?source=login')).status, 303);
    } finally {
      if (stopped) compose(['up', '-d', '--wait', 'database-test']);
      if (app) await app.close();
      if (pool) {
        await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await pool.end();
      }
      delete process.env.GOOGLE_CLIENT_ID;
      delete process.env.GOOGLE_CLIENT_SECRET;
    }
  },
);
