const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const { Pool } = require('pg');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');

test(
  'isolated genre preferences: canonical writes, privacy, gates, provider failure and deletion',
  { timeout: 90000 },
  async () => {
    const old = { ...process.env };
    localEnvironment();
    const target = testTarget(
      process.env.TEST_DATABASE_URL,
      process.env.TEST_DATABASE_URL,
    );
    const schema = `frame_test_${randomUUID().replaceAll('-', '')}`;
    const admin = new Pool({ connectionString: target.href, max: 1 });
    const url = new URL(target);
    url.searchParams.set('schema', schema);
    let app, server;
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
      assert.equal(migration.status, 0, 'isolated migration failed');
      Object.assign(process.env, {
        DATABASE_URL: url.href,
        NODE_ENV: 'test',
        FRAME_LIBRARY_ISOLATED_TEST_MODE: 'true',
        FRAME_EMAIL_DELIVERY: 'disabled',
        TMDB_ENABLED: 'false',
      });
      const { createApp } = require('../dist/main');
      const { AuthService } = require('../dist/auth/auth.service');
      const { DatabaseService } = require('../dist/database/database.service');
      const { CatalogService } = require('../dist/catalog/catalog.service');
      const {
        CatalogUnavailableException,
      } = require('../dist/common/catalog-unavailable.exception');
      // DI failures must throw so the disposable schema still reaches finally.
      const { NestFactory } = require('@nestjs/core');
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
      server = app.getHttpServer();
      const origin = await app.getUrl();
      console.log(
        JSON.stringify({
          event: 'owned_test_server',
          pid: process.pid,
          startTime: new Date(
            Date.now() - process.uptime() * 1000,
          ).toISOString(),
          command: process.argv.join(' '),
          origin,
          ownership: 'test process; no server launcher children',
        }),
      );
      const db = app.get(DatabaseService).client;
      const auth = app.get(AuthService);
      const users = [];
      for (let i = 0; i < 2; i++)
        users.push(
          await auth.register({
            email: randomUUID() + '@example.invalid',
            displayName: 'Preferences test',
            password: 'safe-test-password-123',
          }),
        );
      let failure = 0,
        calls = 0;
      app.get(CatalogService).genres = async () => {
        calls++;
        if (failure) throw new CatalogUnavailableException(failure);
        return {
          items: [
            { id: 18, name: 'Drama' },
            { id: 28, name: 'Action' },
            { id: 878, name: 'Science Fiction' },
          ],
        };
      };
      const headers = (i = 0) => ({
        origin: 'http://localhost:3000',
        'x-frame-client': 'web',
        'content-type': 'application/json',
        cookie: 'frame_session=' + users[i].token,
        'x-frame-expected-user-id': users[i].user.id,
      });
      const endpoint = origin + '/api/v1/me/genre-preferences';
      const req = (method = 'GET', body, i = 0, overrides = {}) =>
        fetch(endpoint, {
          method,
          headers: { ...headers(i), ...overrides },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
      const check = async (response, status, body) => {
        assert.equal(response.status, status);
        assert.equal(
          response.headers.get('cache-control'),
          'private, no-store',
        );
        if (body) assert.deepEqual(await response.json(), body);
      };
      await check(await fetch(endpoint), 401);
      await check(
        await req('GET', undefined, 0, {
          'x-frame-expected-user-id': users[1].user.id,
        }),
        401,
      );
      await check(
        await req('PUT', { genreIds: [18] }, 0, {
          'x-frame-expected-user-id': users[1].user.id,
        }),
        401,
      );
      await check(
        await req('PUT', { genreIds: [] }, 0, {
          origin: 'https://untrusted.invalid',
        }),
        403,
      );
      await check(await req(), 200, { genreIds: [] });
      assert.equal(calls, 0);
      await check(await req('PUT', { genreIds: [878, 18, 28] }), 200, {
        genreIds: [18, 28, 878],
      });
      await check(await req('PUT', { genreIds: [28, 878, 18] }), 200, {
        genreIds: [18, 28, 878],
      });
      await check(await req('GET', undefined, 1), 200, { genreIds: [] });
      await check(await req('PUT', { genreIds: [18, 18] }), 400);
      await check(await req('PUT', { genreIds: [999] }), 400);
      await check(await req(), 200, { genreIds: [18, 28, 878] });
      for (const status of [429, 502, 503]) {
        failure = status;
        const response = await req('PUT', { genreIds: [18] });
        await check(response, status);
        assert.equal((await response.json()).error.code, 'CATALOG_UNAVAILABLE');
      }
      const beforeClear = calls;
      await check(await req(), 200, { genreIds: [18, 28, 878] });
      await check(await req('PUT', { genreIds: [] }), 200, { genreIds: [] });
      assert.equal(calls, beforeClear);
      // Retired IDs remain readable without asking today's dictionary.
      await db.user.update({
        where: { id: users[0].user.id },
        data: { preferredGenreIds: [999] },
      });
      await check(await req(), 200, { genreIds: [999] });
      await assert.rejects(() =>
        db.user.update({
          where: { id: users[0].user.id },
          data: { preferredGenreIds: [1, 2, 3, 4] },
        }),
      );
      process.env.NODE_ENV = 'production';
      process.env.FRAME_LIBRARY_PRODUCTION_ENABLED = 'true';
      process.env.FRAME_LIBRARY_PRODUCTION_DATASET = 'fresh';
      await check(await req(), 503);
      await check(await req('PUT', { genreIds: [] }), 503);
      process.env.NODE_ENV = 'test';
      process.env.FRAME_LIBRARY_ISOLATED_TEST_MODE = 'false';
      await check(await req(), 503);
      process.env.FRAME_LIBRARY_ISOLATED_TEST_MODE = 'true';
      failure = 0;
      await check(await req('PUT', { genreIds: [878] }), 200, {
        genreIds: [878],
      });
      const session = await auth.currentSession(users[0].token);
      const [deletion, write] = await Promise.allSettled([
        auth.deletePasswordAccount(
          users[0].user.id,
          session.sessionId,
          'safe-test-password-123',
        ),
        req('PUT', { genreIds: [18] }),
      ]);
      assert.equal(deletion.status, 'fulfilled');
      assert.equal(write.status, 'fulfilled');
      assert.ok([200, 401].includes(write.value.status));
      assert.equal(await db.user.count({ where: { id: users[0].user.id } }), 0);
      await check(await req(), 401);
      await check(await req('GET', undefined, 1), 200, { genreIds: [] });
    } finally {
      try {
        await app?.close();
        if (server) assert.equal(server.listening, false);
      } finally {
        try {
          await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        } finally {
          await admin.end();
          for (const key of Object.keys(process.env))
            if (!(key in old)) delete process.env[key];
          Object.assign(process.env, old);
        }
      }
    }
  },
);
