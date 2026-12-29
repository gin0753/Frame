const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const { Pool } = require('pg');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');

test(
  'discussion enforces ranking, idempotency, reply lifecycle and concurrent deletion',
  { timeout: 120000 },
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
      for (let i = 0; i < 4; i++)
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
      for (let i = 0; i < 4; i++)
        await db.user.update({
          where: { id: users[i].user.id },
          data: { communityDisplayName: 'Public ' + i },
        });
      const json = async (path, i, method = 'GET', body, expected = 200) => {
        const r = await request(path, i, method, body);
        assert.equal(r.status, expected, path + ' ' + method);
        return r.json();
      };
      const p1 = await json(
        'movies/7/community/reviews',
        0,
        'POST',
        review(8),
        201,
      );
      const p2 = await json(
        'movies/7/community/reviews',
        1,
        'POST',
        review(4),
        201,
      );
      await db.communityReview.update({
        where: { id: p1.id },
        data: { createdAt: new Date('2026-01-01') },
      });
      await db.communityReview.update({
        where: { id: p2.id },
        data: { createdAt: new Date('2026-01-02') },
      });
      const like = 'community/reviews/' + p1.id + '/like',
        replies = 'community/reviews/' + p1.id + '/replies';
      await db.user.update({
        where: { id: users[3].user.id },
        data: { communityDisplayName: null },
      });
      assert.equal(
        (
          await request(replies, 3, 'POST', {
            body: 'No public identity',
            spoiler: false,
          })
        ).status,
        403,
      );
      await db.user.update({
        where: { id: users[3].user.id },
        data: { communityDisplayName: 'Public 3' },
      });
      assert.equal((await request(like, null, 'PUT', {})).status, 401);
      assert.equal((await request(like, 0, 'PUT', {})).status, 403);
      assert.equal(
        (
          await request(replies, null, 'POST', {
            body: 'Hello',
            spoiler: false,
          })
        ).status,
        401,
      );
      await json(like, 2, 'PUT', {});
      await json(like, 2, 'PUT', {});
      const raced = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          request(like, (i % 2) + 2, 'PUT', {}),
        ),
      );
      assert.ok(raced.every((r) => r.status === 200));
      assert.equal(
        await db.communityReviewLike.count({ where: { reviewId: p1.id } }),
        2,
      );
      await assert.rejects(
        db.communityReviewLike.create({
          data: { reviewId: p1.id, userId: users[2].user.id },
        }),
        { code: 'P2002' },
      );
      let result = await json(like, 2, 'DELETE', {});
      assert.equal(result.likeCount, 1);
      result = await json(like, 2, 'DELETE', {});
      assert.equal(result.likeCount, 1);
      await json(like, 2, 'PUT', {});
      await json('community/reviews/' + p2.id + '/like', 0, 'PUT', {});
      let top = await json('movies/7/community/reviews?sort=top', 2),
        latest = await json('movies/7/community/reviews?sort=latest', null);
      assert.equal(top.items[0].id, p1.id);
      assert.equal(top.items[0].isLiked, true);
      assert.equal(latest.items[0].id, p2.id);
      assert.ok(latest.items.every((r) => !r.isLiked));
      assert.equal(top.average, 6);
      assert.equal(top.reviewCount, 2);
      const wrong = await fetch(origin + '/api/v1/' + like, {
        method: 'PUT',
        headers: {
          ...headers(2),
          'x-frame-expected-user-id': users[3].user.id,
        },
        body: '{}',
      });
      assert.equal(wrong.status, 401);
      for (const body of ['', ' '.repeat(5), 'x'.repeat(1001)])
        assert.equal(
          (await request(replies, 1, 'POST', { body, spoiler: false })).status,
          400,
        );
      await assert.rejects(
        db.communityReply.create({
          data: { reviewId: p1.id, userId: users[1].user.id, body: ' x ' },
        }),
      );
      const reply = await json(
        replies,
        1,
        'POST',
        { body: '  First reply  ', spoiler: true },
        201,
      );
      assert.equal(reply.reply.body, 'First reply');
      for (const sort of ['top', 'latest']) {
        const owner = await json(
          `movies/7/community/reviews?sort=${sort}&limit=1`,
          0,
        );
        assert.equal(owner.viewerReview.id, p1.id);
        assert.equal(owner.viewerReview.likeCount, 2);
        assert.equal(owner.viewerReview.replyCount, 1);
      }
      const editedWithEngagement = await json(
        'community/reviews/' + p1.id,
        0,
        'PATCH',
        {
          rating: 8,
          body: 'Edited review retaining engagement',
          spoiler: false,
        },
      );
      assert.equal(editedWithEngagement.likeCount, 2);
      assert.equal(editedWithEngagement.replyCount, 1);
      const replyPath = 'community/replies/' + reply.reply.id;
      assert.equal(
        (
          await request(replyPath, 2, 'PATCH', {
            body: 'Stolen',
            spoiler: false,
          })
        ).status,
        404,
      );
      assert.equal((await request(replyPath, 2, 'DELETE', {})).status, 404);
      await json(replyPath, 1, 'PATCH', {
        body: 'Edited reply',
        spoiler: true,
      });
      for (let i = 0; i < 11; i++)
        await json(
          replies,
          2,
          'POST',
          { body: 'Reply ' + i, spoiler: i % 2 === 0 },
          201,
        );
      let page = await json(replies + '?limit=10', null);
      assert.equal(page.total, 12);
      assert.equal(page.items.length, 10);
      assert.equal(page.items[0].id, reply.reply.id);
      const next = await json(replies + '?offset=10&limit=10', 2);
      assert.equal(next.items.length, 2);
      assert.ok(next.items.every((r) => r.isOwn));
      assert.equal(
        new Set([...page.items, ...next.items].map((r) => r.id)).size,
        12,
      );
      await db.user.update({
        where: { id: users[1].user.id },
        data: { communityDisplayName: 'Renamed public author' },
      });
      page = await json(replies, 1);
      assert.equal(page.items[0].authorName, 'Renamed public author');
      await db.communityReview.update({
        where: { id: p1.id },
        data: { state: 'HIDDEN' },
      });
      assert.equal((await request(replies, null)).status, 404);
      assert.equal((await request(like, 2, 'PUT', {})).status, 404);
      assert.equal(
        (await request(replies, 1, 'POST', { body: 'Blocked', spoiler: false }))
          .status,
        404,
      );
      await json(replyPath, 1, 'DELETE', {});
      await db.communityReview.update({
        where: { id: p1.id },
        data: { state: 'PUBLISHED' },
      });
      await json('community/reviews/' + p1.id, 0, 'DELETE', {});
      const placeholder = await db.communityReview.findUnique({
        where: { id: p1.id },
      });
      assert.equal(placeholder.state, 'DELETED');
      for (const key of ['userId', 'rating', 'body'])
        assert.equal(placeholder[key], null);
      assert.equal(
        await db.communityReviewLike.count({ where: { reviewId: p1.id } }),
        0,
      );
      assert.equal(
        (await request(replies, 1, 'POST', { body: 'Blocked', spoiler: false }))
          .status,
        404,
      );
      assert.equal((await request(like, 2, 'PUT', {})).status, 404);
      top = await json('movies/7/community/reviews', 0);
      assert.equal(top.reviewCount, 1);
      assert.equal(top.threadCount, 2);
      assert.equal(top.average, 4);
      assert.equal(top.viewerReview, null);
      const replacement = await json(
        'movies/7/community/reviews',
        0,
        'POST',
        review(9),
        201,
      );
      assert.notEqual(replacement.id, p1.id);
      assert.equal(replacement.replyCount, 0);
      const surviving = await db.communityReply.findMany({
        where: { reviewId: p1.id },
      });
      for (const r of surviving)
        await json('community/replies/' + r.id, 2, 'DELETE', {});
      assert.equal(
        await db.communityReview.findUnique({ where: { id: p1.id } }),
        null,
      );
      await json(
        'community/reviews/' + replacement.id + '/replies',
        1,
        'POST',
        { body: 'Survives parent account', spoiler: false },
        201,
      );
      await json(
        'community/reviews/' + p2.id + '/replies',
        0,
        'POST',
        { body: 'Account-owned reply', spoiler: false },
        201,
      );
      await json(
        'community/reviews/' + p2.id + '/replies',
        3,
        'POST',
        { body: 'Unrelated reply', spoiler: true },
        201,
      );
      await db.review.create({
        data: {
          userId: users[0].user.id,
          tmdbMovieId: 7,
          body: 'Private Journal',
        },
      });
      await db.rating.create({
        data: { userId: users[0].user.id, tmdbMovieId: 7, score: 6 },
      });
      const session = await auth.currentSession(users[0].token);
      await auth.deletePasswordAccount(
        users[0].user.id,
        session.sessionId,
        'safe-test-password-123',
      );
      assert.equal(
        await db.user.findUnique({ where: { id: users[0].user.id } }),
        null,
      );
      assert.equal(
        await db.communityReply.count({ where: { userId: users[0].user.id } }),
        0,
      );
      assert.equal(
        await db.communityReviewLike.count({
          where: { userId: users[0].user.id },
        }),
        0,
      );
      assert.equal(
        await db.review.count({ where: { userId: users[0].user.id } }),
        0,
      );
      assert.equal(
        await db.rating.count({ where: { userId: users[0].user.id } }),
        0,
      );
      assert.equal(
        (await db.communityReview.findUnique({ where: { id: replacement.id } }))
          .state,
        'DELETED',
      );
      top = await json('movies/7/community/reviews', null);
      assert.equal(top.average, 4);
      assert.equal(top.reviewCount, 1);
      const racing = await json(
        'movies/88/community/reviews',
        1,
        'POST',
        review(8),
        201,
      );
      const races = await Promise.all([
        request('community/reviews/' + racing.id, 1, 'DELETE', {}),
        request('community/reviews/' + racing.id + '/replies', 3, 'POST', {
          body: 'Racing reply',
          spoiler: false,
        }),
        request('community/reviews/' + racing.id + '/like', 3, 'PUT', {}),
      ]);
      assert.equal(races[0].status, 200);
      assert.ok([201, 404].includes(races[1].status));
      assert.ok([200, 404].includes(races[2].status));
      assert.equal(
        await db.communityReviewLike.count({ where: { reviewId: racing.id } }),
        0,
      );
      top = await json('movies/88/community/reviews', null);
      assert.equal(top.average, null);
      assert.equal(top.reviewCount, 0);
      const accountParent = await json(
        'movies/99/community/reviews',
        2,
        'POST',
        review(7),
        201,
      );
      const deleteSession = await auth.currentSession(users[2].token);
      const concurrent = await Promise.allSettled([
        auth.deletePasswordAccount(
          users[2].user.id,
          deleteSession.sessionId,
          'safe-test-password-123',
        ),
        request(
          'community/reviews/' + accountParent.id + '/replies',
          3,
          'POST',
          { body: 'Concurrent account reply', spoiler: false },
        ),
        request(
          'community/reviews/' + accountParent.id + '/like',
          3,
          'PUT',
          {},
        ),
      ]);
      assert.ok(concurrent.every((r) => r.status === 'fulfilled'));
      assert.ok([201, 404].includes(concurrent[1].value.status));
      assert.ok([200, 404].includes(concurrent[2].value.status));
      assert.equal(
        await db.communityReviewLike.count({
          where: { reviewId: accountParent.id },
        }),
        0,
      );
      const finalReply = await db.communityReply.findFirst({
        where: { reviewId: replacement.id },
      });
      const s1 = await auth.currentSession(users[1].token);
      await Promise.all([
        request('community/replies/' + finalReply.id, 1, 'DELETE', {}),
        auth.deletePasswordAccount(
          users[1].user.id,
          s1.sessionId,
          'safe-test-password-123',
        ),
      ]);
      assert.equal(
        await db.communityReview.findUnique({ where: { id: replacement.id } }),
        null,
      );
      const previousMode = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = 'production';
        for (const [path, method, body] of [
          [replies, 'GET'],
          [like, 'PUT', {}],
          [replyPath, 'DELETE', {}],
        ])
          assert.equal((await request(path, 3, method, body)).status, 503);
      } finally {
        process.env.NODE_ENV = previousMode;
      }
      console.log(
        'Discussion evidence: uniqueness/idempotency, Top/Latest, reply pagination/ownership/spoilers, deletion placeholders, account lifecycle and concurrent races passed.',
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
