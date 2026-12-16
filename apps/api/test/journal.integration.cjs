const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const { Pool } = require('pg');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');

test(
  'isolated Journal API: privacy, independence, history, provider failure and deletion',
  { timeout: 90000 },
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
    const old = { ...process.env };
    let app;
    const users = [];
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
        MovieNotFoundException,
      } = require('../dist/common/catalog-unavailable.exception');
      app = await createApp();
      await app.listen(0, '127.0.0.1');
      const origin = await app.getUrl();
      const db = app.get(DatabaseService).client;
      const auth = app.get(AuthService);
      for (let i = 0; i < 2; i++) {
        const u = await auth.register({
          email: randomUUID() + '@example.invalid',
          displayName: 'Journal test',
          password: 'safe-test-password-123',
        });
        users.push(u);
      }
      const cat = app.get(CatalogService);
      let unavailable = false;
      cat.detail = async (id) => {
        if (unavailable) throw new CatalogUnavailableException(503);
        if (id === 404) throw new MovieNotFoundException();
        return {
          id,
          source: 'tmdb',
          title: `Film ${id}`,
          releaseDate: null,
          posterUrl: null,
          backdropUrl: null,
          genreIds: [],
          voteAverage: null,
          voteCount: 0,
          overview: null,
          externalUrl: `https://www.themoviedb.org/movie/${id}`,
          attribution: {
            provider: 'tmdb',
            sourceUrl: `https://www.themoviedb.org/movie/${id}`,
          },
        };
      };
      const headers = (i) => ({
        origin: 'http://localhost:3000',
        'x-frame-client': 'web',
        'content-type': 'application/json',
        cookie: 'frame_session=' + users[i].token,
        'x-frame-expected-user-id': users[i].user.id,
      });
      const req = (path, i = 0, method = 'GET', body) =>
        fetch(origin + '/api/v1/me/' + path, {
          method,
          headers: headers(i),
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        });
      assert.equal((await fetch(origin + '/api/v1/me/ratings')).status, 401);
      assert.equal(
        (
          await fetch(origin + '/api/v1/me/ratings', {
            headers: {
              ...headers(0),
              'x-frame-expected-user-id': users[1].user.id,
            },
          })
        ).status,
        401,
      );
      assert.equal(
        (await req('ratings/1', 0, 'PUT', { score: 1.5 })).status,
        400,
      );
      assert.equal(
        (await req('reviews/1', 0, 'PUT', { body: '  ' })).status,
        400,
      );
      assert.equal(
        (await req('ratings/404', 0, 'PUT', { score: 8 })).status,
        404,
      );
      const writes = await Promise.all([
        req('ratings/1', 0, 'PUT', { score: 7 }),
        req('ratings/1', 0, 'PUT', { score: 8 }),
      ]);
      assert.ok(writes.every((r) => r.status === 200));
      assert.equal(
        await db.rating.count({
          where: { userId: users[0].user.id, tmdbMovieId: 1 },
        }),
        1,
      );
      assert.equal(
        (await req('reviews/2', 0, 'PUT', { body: '  Hello\nworld  ' })).status,
        200,
      );
      assert.equal(
        (await req('reviews/1', 0, 'PUT', { body: 'Review' })).status,
        200,
      );
      await assert.rejects(() =>
        db.rating.create({
          data: { userId: users[1].user.id, tmdbMovieId: 0, score: 8 },
        }),
      );
      await assert.rejects(() =>
        db.rating.create({
          data: { userId: users[1].user.id, tmdbMovieId: 42, score: 11 },
        }),
      );
      const concurrentReviews = await Promise.all([
        req('reviews/1', 0, 'PUT', { body: 'First' }),
        req('reviews/1', 0, 'PUT', { body: 'Second' }),
      ]);
      assert.ok(concurrentReviews.every((r) => r.status === 200));
      assert.equal(
        await db.review.count({
          where: { userId: users[0].user.id, tmdbMovieId: 1 },
        }),
        1,
      );
      assert.equal(
        (await req('reviews/1', 0, 'PUT', { body: 'Review' })).status,
        200,
      );
      await assert.rejects(() =>
        db.review.create({
          data: { userId: users[1].user.id, tmdbMovieId: 0, body: 'bad' },
        }),
      );
      await assert.rejects(() =>
        db.review.create({
          data: {
            userId: users[1].user.id,
            tmdbMovieId: 7,
            body: '😀'.repeat(5001),
          },
        }),
      );
      await assert.rejects(() =>
        db.review.create({
          data: {
            userId: users[1].user.id,
            tmdbMovieId: 7,
            body: '\u2003hello',
          },
        }),
      );
      const own = await (await req('journal/1')).json();
      assert.ok(own.rating);
      assert.equal(own.review.body, 'Review');
      const other = await (await req('journal/1', 1)).json();
      assert.deepEqual(other, { rating: null, review: null });
      assert.deepEqual(await (await req('reviews', 1)).json(), {
        page: 1,
        pageSize: 20,
        totalPages: 0,
        totalResults: 0,
        items: [],
      });
      assert.equal(
        (await req('ratings', 0)).headers.get('cache-control'),
        'private, no-store',
      );
      const reviews = await (await req('reviews')).json();
      assert.equal(reviews.totalResults, 2);
      assert.equal(reviews.items.find((x) => x.tmdbMovieId === 2).rating, null);
      assert.equal(
        reviews.items.find((x) => x.tmdbMovieId === 2).body,
        'Hello\nworld',
      );
      assert.equal(
        await db.libraryEntry.count({ where: { userId: users[0].user.id } }),
        0,
      );
      await db.libraryEntry.create({
        data: { userId: users[0].user.id, tmdbMovieId: 1, isWatched: true },
      });
      await db.libraryEntry.deleteMany({ where: { userId: users[0].user.id } });
      assert.ok(
        await db.rating.findFirst({ where: { userId: users[0].user.id } }),
      );
      await db.rating.create({
        data: { userId: users[0].user.id, tmdbMovieId: 404, score: 3 },
      });
      const removed = await (await req('ratings')).json();
      assert.equal(
        removed.items.find((x) => x.tmdbMovieId === 404).catalogStatus,
        'removed',
      );
      const otherRemoval = await (
        await req('ratings/1', 1, 'DELETE', {})
      ).json();
      assert.equal(otherRemoval.deleted, false);
      assert.ok(
        await db.rating.findFirst({
          where: { userId: users[0].user.id, tmdbMovieId: 1 },
        }),
      );
      await db.rating.createMany({
        data: Array.from({ length: 21 }, (_, i) => ({
          userId: users[1].user.id,
          tmdbMovieId: 1000 + i,
          score: i === 20 ? 10 : 1,
        })),
      });
      const firstPage = await (await req('ratings?sort=score', 1)).json();
      const secondPage = await (
        await req('ratings?page=2&sort=score', 1)
      ).json();
      assert.equal(firstPage.totalResults, 21);
      assert.equal(firstPage.totalPages, 2);
      assert.equal(firstPage.items.length, 20);
      assert.equal(firstPage.items[0].score, 10);
      assert.equal(secondPage.items.length, 1);
      assert.equal(
        new Set(
          [...firstPage.items, ...secondPage.items].map((x) => x.tmdbMovieId),
        ).size,
        21,
      );
      unavailable = true;
      const history = await (await req('ratings')).json();
      assert.equal(history.items[0].catalogStatus, 'unavailable');
      assert.equal(history.items[0].movie, null);
      assert.equal(
        (await req('ratings/1', 0, 'PUT', { score: 9 })).status,
        200,
      );
      assert.equal(
        (await req('reviews/2', 0, 'PUT', { body: 'Still here' })).status,
        200,
      );
      assert.equal(
        (await req('ratings/3', 0, 'PUT', { score: 9 })).status,
        503,
      );
      assert.equal((await req('reviews/2', 0, 'DELETE', {})).status, 200);
      assert.equal(
        (await (await req('reviews/2', 0, 'DELETE', {})).json()).deleted,
        false,
      );
      await db.libraryEntry.create({
        data: { userId: users[0].user.id, tmdbMovieId: 10, isFavorite: true },
      });
      const session = await auth.currentSession(users[0].token);
      const [deletion, concurrentWrite] = await Promise.allSettled([
        auth.deletePasswordAccount(
          users[0].user.id,
          session.sessionId,
          'safe-test-password-123',
        ),
        req('reviews/1', 0, 'PUT', { body: 'Concurrent edit' }),
      ]);
      assert.equal(deletion.status, 'fulfilled');
      assert.equal(concurrentWrite.status, 'fulfilled');
      assert.ok([200, 401].includes(concurrentWrite.value.status));
      assert.equal(
        await db.session.count({ where: { userId: users[0].user.id } }),
        0,
      );
      assert.equal(
        await db.libraryEntry.count({ where: { userId: users[0].user.id } }),
        0,
      );
      assert.equal(
        await db.rating.count({ where: { userId: users[0].user.id } }),
        0,
      );
      assert.equal(
        await db.review.count({ where: { userId: users[0].user.id } }),
        0,
      );
      assert.equal(
        (await req('ratings/1', 0, 'PUT', { score: 5 })).status,
        401,
      );
    } finally {
      await app?.close();
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.end();
      for (const key of Object.keys(process.env))
        if (!(key in old)) delete process.env[key];
      Object.assign(process.env, old);
    }
  },
);
