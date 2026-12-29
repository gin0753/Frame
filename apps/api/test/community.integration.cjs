const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const { Pool } = require('pg');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');

test(
  'community foundation isolates identities and journal, enforces lifecycle and aggregation',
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
      app = await createApp();
      await app.listen(0, '127.0.0.1');
      console.log(
        `Owned ephemeral test listener: PID ${process.pid}, process start ${new Date(Date.now() - process.uptime() * 1000).toISOString()}, command ${process.argv.join(' ')}, address ${await app.getUrl()}`,
      );
      const origin = await app.getUrl();
      const auth = app.get(AuthService);
      const db = app.get(DatabaseService).client;
      app.get(CatalogService).detail = async (id) => ({ id });
      const users = [];
      for (let i = 0; i < 2; i++)
        users.push(
          await auth.register({
            email: randomUUID() + '@example.invalid',
            displayName: 'Private name',
            password: 'safe-test-password-123',
          }),
        );
      const headers = (i) => ({
        origin: 'http://localhost:3000',
        'x-frame-client': 'web',
        'content-type': 'application/json',
        cookie: 'frame_session=' + users[i].token,
        'x-frame-expected-user-id': users[i].user.id,
      });
      const request = (path, i, method = 'GET', body) =>
        fetch(origin + '/api/v1/' + path, {
          method,
          ...(i === null ? {} : { headers: headers(i) }),
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
      const review = (rating, body = 'A review') => ({
        rating,
        body,
        spoiler: false,
      });
      assert.equal(
        (await request('movies/7/community/reviews', null, 'POST', review(8)))
          .status,
        401,
      );
      assert.equal(
        (await request('movies/7/community/reviews', 0, 'POST', review(8)))
          .status,
        403,
      );
      for (let i = 0; i < 2; i++)
        assert.equal(
          (
            await request('me/community-identity', i, 'PUT', {
              communityDisplayName: `Public ${i}`,
            })
          ).status,
          200,
        );
      const raced = await Promise.all([
        request('movies/8/community/reviews', 0, 'POST', review(7)),
        request('movies/8/community/reviews', 0, 'POST', review(7)),
      ]);
      assert.deepEqual(raced.map((item) => item.status).sort(), [201, 409]);
      const wrongOrigin = await fetch(
        origin + '/api/v1/movies/9/community/reviews',
        {
          method: 'POST',
          headers: { ...headers(0), origin: 'https://invalid.example' },
          body: JSON.stringify(review(7)),
        },
      );
      assert.equal(wrongOrigin.status, 403);
      assert.equal(
        (await request('movies/7/community/reviews', 0, 'POST', review(1.5)))
          .status,
        400,
      );
      const first = await request(
        'movies/7/community/reviews',
        0,
        'POST',
        review(8, '  text  '),
      );
      assert.equal(first.status, 201);
      const firstBody = await first.json();
      assert.equal(firstBody.body, 'text');
      assert.equal(
        (await request('movies/7/community/reviews', 0, 'POST', review(9)))
          .status,
        409,
      );
      assert.equal(
        (
          await request(
            `community/reviews/${firstBody.id}`,
            1,
            'PATCH',
            review(10),
          )
        ).status,
        404,
      );
      assert.equal(
        (await request('movies/7/community/reviews', 1, 'POST', review(9)))
          .status,
        201,
      );
      let response = await request(
        'movies/7/community/reviews?sort=latest&limit=1',
        null,
      );
      let list = await response.json();
      assert.equal(response.status, 200);
      assert.equal(list.average, 8.5);
      assert.equal(list.reviewCount, 2);
      assert.equal(list.threadCount, 2);
      assert.equal(list.items.length, 1);
      assert.equal(list.viewerReview, null);
      assert.ok(!JSON.stringify(list).includes('Private name'));
      assert.ok(!JSON.stringify(list).includes('@example.invalid'));
      list = await (
        await request('movies/7/community/reviews?sort=top&offset=1&limit=1', 0)
      ).json();
      assert.equal(list.items.length, 1);
      assert.equal(list.viewerReview.id, firstBody.id);
      assert.equal(
        (
          await request(
            `community/reviews/${firstBody.id}`,
            0,
            'PATCH',
            review(6),
          )
        ).status,
        200,
      );
      await db.communityReview.update({
        where: { id: firstBody.id },
        data: { state: 'HIDDEN' },
      });
      assert.equal(
        (await request('movies/7/community/reviews', 0, 'POST', review(4)))
          .status,
        409,
      );
      list = await (await request('movies/7/community/reviews', null)).json();
      assert.equal(list.reviewCount, 1);
      assert.equal(list.average, 9);
      await db.communityReview.update({
        where: { id: firstBody.id },
        data: { state: 'PUBLISHED' },
      });
      assert.equal(
        (await request(`community/reviews/${firstBody.id}`, 0, 'DELETE', {}))
          .status,
        200,
      );
      assert.equal(
        (await request('movies/7/community/reviews', 0, 'POST', review(3)))
          .status,
        201,
      );
      assert.equal(await db.rating.count(), 0);
      assert.equal(await db.review.count(), 0);
      const session = await auth.currentSession(users[0].token);
      await auth.deletePasswordAccount(
        users[0].user.id,
        session.sessionId,
        'safe-test-password-123',
      );
      assert.equal(
        await db.communityReview.count({ where: { userId: users[0].user.id } }),
        0,
      );
      list = await (await request('movies/7/community/reviews', null)).json();
      assert.equal(list.reviewCount, 1);
      await assert.rejects(
        db.$executeRawUnsafe(
          'INSERT INTO "CommunityReview" (id, "userId", "tmdbMovieId", rating, body, "updatedAt") VALUES ($1::uuid, $2::uuid, 8, 11, $3, now())',
          randomUUID(),
          users[1].user.id,
          'bad',
        ),
      );
    } finally {
      if (app) await app.close();
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.end();
      for (const key of Object.keys(process.env))
        if (!(key in old)) delete process.env[key];
      Object.assign(process.env, old);
    }
  },
);
