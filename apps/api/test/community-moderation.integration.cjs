const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const { Pool } = require('pg');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');

test(
  'moderation enforces reports, authorization, lifecycle, concurrency and abuse limits',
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

      const { MutationGuard } = require('../dist/auth/mutation.guard');
      const clearLimits = () => app.get(MutationGuard).attempts.clear();
      for (let i = 0; i < users.length; i++)
        await db.user.update({
          where: { id: users[i].user.id },
          data: {
            communityDisplayName: 'Public ' + i,
            emailVerifiedAt: new Date(),
          },
        });
      process.env.FRAME_COMMUNITY_ADMIN_USER_IDS = users[0].user.id;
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
      const json = async (path, i, method = 'GET', body, status = 200) => {
        const r = await request(path, i, method, body);
        assert.equal(r.status, status, path + ' ' + method);
        return r.json();
      };
      const review = await json(
        'movies/7/community/reviews',
        1,
        'POST',
        { rating: 8, body: 'Review content to moderate', spoiler: false },
        201,
      );
      const parent = 'community/reviews/' + review.id;
      const reply = (
        await json(
          parent + '/replies',
          3,
          'POST',
          { body: 'A reported reply', spoiler: false },
          201,
        )
      ).reply;
      const reportReview = 'community/reports/REVIEW/' + review.id,
        reportReply = 'community/reports/REPLY/' + reply.id;
      const targetReview = 'community/moderation/targets/REVIEW/' + review.id,
        targetReply = 'community/moderation/targets/REPLY/' + reply.id;
      for (const endpoint of [
        'access',
        'reports',
        'hidden?kind=REVIEW',
        'history',
      ])
        assert.equal(
          (await request('community/moderation/' + endpoint, 2)).status,
          403,
        );
      assert.equal(
        (await request(targetReview, 2, 'PATCH', { state: 'HIDDEN' })).status,
        403,
      );
      delete process.env.FRAME_COMMUNITY_ADMIN_USER_IDS;
      assert.equal(
        (await request('community/moderation/access', 0)).status,
        403,
      );
      process.env.FRAME_COMMUNITY_ADMIN_USER_IDS =
        users[0].user.id + ',invalid';
      assert.equal(
        (await request('community/moderation/access', 0)).status,
        403,
      );
      process.env.FRAME_COMMUNITY_ADMIN_USER_IDS = users[0].user.id;
      await json('community/moderation/access', 0);
      assert.equal(
        (await request(reportReview, null, 'POST', { reason: 'SPAM' })).status,
        401,
      );
      assert.equal(
        (await request(reportReview, 1, 'POST', { reason: 'SPAM' })).status,
        403,
      );
      assert.equal(
        (await request(reportReply, 3, 'POST', { reason: 'SPAM' })).status,
        403,
      );
      await db.user.update({
        where: { id: users[2].user.id },
        data: { emailVerifiedAt: null },
      });
      assert.equal(
        (await request(reportReview, 2, 'POST', { reason: 'SPAM' })).status,
        403,
      );
      await db.user.update({
        where: { id: users[2].user.id },
        data: { emailVerifiedAt: new Date() },
      });
      clearLimits();
      await json(
        reportReview,
        2,
        'POST',
        { reason: 'SPAM', details: '  Bounded report details  ' },
        201,
      );
      assert.equal(
        (await request(reportReview, 2, 'POST', { reason: 'OTHER' })).status,
        409,
      );
      await json(reportReview, 3, 'POST', { reason: 'SPOILERS' }, 201);
      assert.equal(
        (await db.communityReview.findUnique({ where: { id: review.id } }))
          .state,
        'PUBLISHED',
      );
      assert.equal(
        (await request(reportReply, 2, 'POST', { reason: 'UNKNOWN' })).status,
        400,
      );
      assert.equal(
        (
          await request(reportReply, 2, 'POST', {
            reason: 'OTHER',
            details: 'x'.repeat(1001),
          })
        ).status,
        400,
      );
      clearLimits();
      await json(reportReply, 2, 'POST', { reason: 'HARASSMENT' }, 201);
      // Fresh reads include the viewer's persisted state, never another
      // reporter's state. Cookie-only reads remain anonymous by design.
      for (const viewer of [null, 0, 1, 2, 3]) {
        const reviews = await json('movies/7/community/reviews', viewer);
        const replies = await json(parent + '/replies', viewer);
        assert.equal(
          reviews.items[0].hasReported,
          viewer === 2 || viewer === 3,
        );
        assert.equal(replies.items[0].hasReported, viewer === 2);
        assert.equal(reviews.viewerReview?.hasReported ?? false, false);
      }
      const cookieOnly = await fetch(
        origin + '/api/v1/movies/7/community/reviews',
        {
          headers: { cookie: headers(2).cookie },
        },
      );
      assert.equal((await cookieOnly.json()).items[0].hasReported, false);
      assert.equal(
        (await request('movies/7/community/reviews', 2)).headers.get(
          'cache-control',
        ),
        'private, no-store',
      );
      let queue = await json('community/moderation/reports', 0);
      assert.equal(queue.total, 3);
      assert.equal(queue.items[0].details, 'Bounded report details');
      const serialized = JSON.stringify(queue);
      for (const u of users) {
        assert.ok(!serialized.includes(u.user.id));
        assert.ok(!serialized.includes(u.user.email));
      }
      await assert.rejects(
        db.communityReport.create({
          data: {
            reporterId: users[2].user.id,
            reviewId: review.id,
            reason: 'OTHER',
          },
        }),
        { code: 'P2002' },
      );
      await assert.rejects(
        db.communityReport.create({
          data: { reporterId: users[2].user.id, reason: 'OTHER' },
        }),
      );
      await assert.rejects(
        db.communityReport.create({
          data: {
            reporterId: users[2].user.id,
            reviewId: review.id,
            replyId: reply.id,
            reason: 'OTHER',
          },
        }),
      );
      const dismissed = queue.items[0].id;
      for (const details of ['', ' x ', 'x'.repeat(1001)])
        await assert.rejects(
          db.communityReport.create({
            data: {
              reporterId: users[0].user.id,
              reviewId: review.id,
              reason: 'OTHER',
              details,
            },
          }),
        );
      await json(
        'community/moderation/reports/' + dismissed + '/dismiss',
        0,
        'POST',
        {},
      );
      await json(
        'community/moderation/reports/' + dismissed + '/dismiss',
        0,
        'POST',
        {},
      );
      assert.equal(
        await db.communityModerationAudit.count({
          where: { action: 'DISMISS' },
        }),
        1,
      );
      await json(targetReply, 0, 'PATCH', { state: 'HIDDEN' });
      assert.equal(
        (await db.communityReport.findUnique({ where: { id: dismissed } }))
          .details,
        null,
      );
      assert.equal(
        await db.communityReport.count({
          where: { status: 'RESOLVED', details: { not: null } },
        }),
        0,
      );
      let list = await json('movies/7/community/reviews', 2);
      assert.equal(list.average, 8);
      assert.equal(list.items[0].replyCount, 0);
      assert.equal((await json(parent + '/replies', null)).total, 0);
      assert.equal(
        (await request(reportReply, 1, 'POST', { reason: 'OTHER' })).status,
        404,
      );
      assert.equal(
        (
          await request('community/replies/' + reply.id, 3, 'PATCH', {
            body: 'Bypass',
            spoiler: false,
          })
        ).status,
        404,
      );
      await json(targetReview, 0, 'PATCH', { state: 'HIDDEN' });
      await json(targetReview, 0, 'PATCH', { state: 'HIDDEN' });
      list = await json('movies/7/community/reviews', null);
      assert.equal(list.average, null);
      assert.equal(list.reviewCount, 0);
      assert.equal(list.threadCount, 0);
      assert.equal(list.viewerReviewHidden, false);
      const hiddenOwner = await json('movies/7/community/reviews', 1);
      assert.equal(hiddenOwner.viewerReviewHidden, true);
      assert.equal(hiddenOwner.viewerReview, null);
      assert.ok(
        !JSON.stringify(hiddenOwner).includes('Review content to moderate'),
      );
      for (const [path, method, body] of [
        [parent + '/replies', 'GET'],
        [parent + '/like', 'PUT', {}],
        [parent + '/replies', 'POST', { body: 'Blocked', spoiler: false }],
        [reportReview, 'POST', { reason: 'OTHER' }],
      ])
        assert.equal((await request(path, 2, method, body)).status, 404);
      assert.equal(
        (
          await request('movies/7/community/reviews', 1, 'POST', {
            rating: 9,
            body: 'Duplicate bypass',
            spoiler: false,
          })
        ).status,
        409,
      );
      assert.equal(
        (
          await request(parent, 1, 'PATCH', {
            rating: 9,
            body: 'Edit bypass',
            spoiler: false,
          })
        ).status,
        404,
      );
      await json(targetReply, 0, 'PATCH', { state: 'PUBLISHED' });
      assert.equal((await request(parent + '/replies', 2)).status, 404);
      await json(targetReview, 0, 'PATCH', { state: 'PUBLISHED' });
      assert.equal(
        (await json('movies/7/community/reviews', 2)).items[0].hasReported,
        true,
      );
      assert.equal(
        (await json(parent + '/replies', 2)).items[0].hasReported,
        true,
      );
      list = await json('movies/7/community/reviews', null);
      assert.equal(list.average, 8);
      assert.equal(list.items[0].replyCount, 1);
      await json(targetReply, 0, 'PATCH', { state: 'HIDDEN' });
      assert.equal(
        (await json('community/moderation/hidden?kind=REPLY', 0)).total,
        1,
      );
      await json(targetReply, 0, 'PATCH', { state: 'PUBLISHED' });
      clearLimits();
      const race = await json(
        'movies/88/community/reviews',
        1,
        'POST',
        { rating: 6, body: 'Concurrent moderation', spoiler: false },
        201,
      );
      const rp = 'community/reviews/' + race.id;
      const races = await Promise.all([
        request('community/moderation/targets/REVIEW/' + race.id, 0, 'PATCH', {
          state: 'HIDDEN',
        }),
        request(rp, 1, 'DELETE', {}),
        request(rp + '/like', 2, 'PUT', {}),
        request(rp + '/replies', 3, 'POST', {
          body: 'Racing survivor',
          spoiler: false,
        }),
        request('community/reports/REVIEW/' + race.id, 2, 'POST', {
          reason: 'SPAM',
        }),
      ]);
      for (let i = 0; i < races.length; i++)
        assert.ok([200, 201, 404].includes(races[i].status));
      const row = await db.communityReview.findUnique({
        where: { id: race.id },
      });
      assert.ok(!row || row.state !== 'PUBLISHED');
      clearLimits();
      const concurrent = await json(
        'movies/99/community/reviews',
        1,
        'POST',
        { rating: 7, body: 'Concurrent duplicate reports', spoiler: false },
        201,
      );
      const duplicates = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          request(
            'community/reports/REVIEW/' + concurrent.id,
            (i % 2) + 2,
            'POST',
            { reason: 'OTHER' },
          ),
        ),
      );
      assert.equal(duplicates.filter((r) => r.status === 201).length, 2);
      assert.ok(duplicates.every((r) => [201, 409].includes(r.status)));
      assert.equal(
        await db.communityReport.count({ where: { reviewId: concurrent.id } }),
        2,
      );
      clearLimits();
      for (let i = 0; i < 5; i++)
        assert.equal(
          (
            await request(
              'community/reports/REVIEW/' + concurrent.id,
              2,
              'POST',
              { reason: 'OTHER' },
            )
          ).status,
          409,
        );
      assert.equal(
        (
          await request(
            'community/reports/REVIEW/' + concurrent.id,
            2,
            'POST',
            { reason: 'OTHER' },
          )
        ).status,
        429,
      );
      clearLimits();
      await json(targetReview, 0, 'PATCH', { state: 'HIDDEN' });
      const deletionSession = await auth.currentSession(users[1].token);
      const deleteRace = await Promise.allSettled([
        auth.deletePasswordAccount(
          users[1].user.id,
          deletionSession.sessionId,
          'safe-test-password-123',
        ),
        request(targetReview, 0, 'PATCH', { state: 'PUBLISHED' }),
        request(reportReview, 2, 'POST', { reason: 'SPAM' }),
      ]);
      assert.equal(deleteRace[0].status, 'fulfilled');
      assert.equal(
        (await db.communityReview.findUnique({ where: { id: review.id } }))
          .state,
        'DELETED',
      );
      assert.equal(
        await db.communityReport.count({ where: { reviewId: review.id } }),
        0,
      );
      assert.equal(
        await db.communityModerationAudit.count({
          where: { reviewId: review.id },
        }),
        0,
      );
      assert.equal(
        (await request(targetReview, 0, 'PATCH', { state: 'PUBLISHED' }))
          .status,
        404,
      );
      assert.equal((await json(parent + '/replies', 3)).total, 1);
      await json('community/replies/' + reply.id, 3, 'DELETE', {});
      assert.equal(
        await db.communityReview.findUnique({ where: { id: review.id } }),
        null,
      );
      assert.equal(
        await db.communityReport.count({ where: { replyId: reply.id } }),
        0,
      );
      assert.equal(
        await db.communityModerationAudit.count({
          where: { replyId: reply.id },
        }),
        0,
      );
      const reporterSession = await auth.currentSession(users[2].token);
      await auth.deletePasswordAccount(
        users[2].user.id,
        reporterSession.sessionId,
        'safe-test-password-123',
      );
      assert.equal(
        await db.communityReport.count({
          where: { reporterId: users[2].user.id },
        }),
        0,
      );
      const adminSession = await auth.currentSession(users[0].token);
      await auth.deletePasswordAccount(
        users[0].user.id,
        adminSession.sessionId,
        'safe-test-password-123',
      );
      assert.equal(
        await db.communityModerationAudit.count({
          where: { actorId: users[0].user.id },
        }),
        0,
      );
      assert.ok((await db.communityModerationAudit.count()) > 0);
      process.env.NODE_ENV = 'production';
      for (const [path, method, body] of [
        ['community/moderation/access', 'GET'],
        ['community/moderation/reports', 'GET'],
        ['community/moderation/hidden?kind=REVIEW', 'GET'],
        ['community/moderation/history', 'GET'],
        [targetReview, 'PATCH', { state: 'HIDDEN' }],
        ['community/moderation/reports/' + dismissed + '/dismiss', 'POST', {}],
        [reportReview, 'POST', { reason: 'OTHER' }],
      ])
        assert.equal((await request(path, 3, method, body)).status, 503);
      process.env.NODE_ENV = 'test';
      console.log(
        'Moderation evidence: reports, constraints, verified/admin authorization, hide/restore, aggregates, races, deletion anonymization and account rate limits passed.',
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
