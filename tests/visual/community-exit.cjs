// Real local Browser/API/PostgreSQL journey. Owner Next/catalog are reused;
// private/community HTTP is routed to an ephemeral API on an isolated test schema.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { chromium, expect: baseExpect } = require('@playwright/test');
const api = createRequire(path.resolve('apps/api/package.json'));
const { Pool } = api('pg');
const {
  localEnvironment,
  testTarget,
} = require('../../apps/api/scripts/database.cjs');
const expect = baseExpect.configure({ timeout: 20000 });
const password = 'safe-test-password-123';
const web = 'http://127.0.0.1:3000';
const out = path.resolve('tmp/9.5f-exit');

async function run() {
  localEnvironment();
  const target = testTarget(
    process.env.TEST_DATABASE_URL,
    process.env.TEST_DATABASE_URL,
  );
  const schema = `frame_test_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(target);
  url.searchParams.set('schema', schema);
  const pool = new Pool({ connectionString: target.href, max: 1 });
  const evidence = {
    at: new Date().toISOString(),
    passed: [],
    requests: {},
    layouts: [],
    cleaned: false,
  };
  let app, browser, db, listener;
  const users = [];
  const auxiliaryIds = [];
  async function check(name, work) {
    await work();
    evidence.passed.push(name);
    console.log('PASS', name);
  }
  try {
    fs.mkdirSync(out, { recursive: true });
    await pool.query(`CREATE SCHEMA "${schema}"`);
    const migration = spawnSync(
      process.execPath,
      [api.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
      {
        cwd: path.resolve('apps/api'),
        env: { ...process.env, DATABASE_URL: url.href },
        encoding: 'utf8',
        timeout: 60000,
      },
    );
    assert.equal(migration.status, 0, 'isolated schema migration failed');
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      NODE_ENV: 'test',
      FRAME_LIBRARY_ISOLATED_TEST_MODE: 'true',
      FRAME_EMAIL_DELIVERY: 'disabled',
      FRAME_WEB_ORIGIN: web,
      FRAME_AUTH_COOKIE_MODE: 'local',
      TMDB_ENABLED: 'false',
    });
    const { createApp } = require('../../apps/api/dist/main');
    const {
      DatabaseService,
    } = require('../../apps/api/dist/database/database.service');
    const { AuthService } = require('../../apps/api/dist/auth/auth.service');
    const {
      CatalogService,
    } = require('../../apps/api/dist/catalog/catalog.service');
    app = await createApp();
    await app.listen(0, '127.0.0.1');
    listener = await app.getUrl();
    evidence.listener = {
      pid: process.pid,
      parent: process.ppid,
      start: new Date(Date.now() - process.uptime() * 1000).toISOString(),
      command: process.argv.join(' '),
      port: new URL(listener).port,
    };
    console.log('Owned ephemeral listener', JSON.stringify(evidence.listener));
    db = app.get(DatabaseService).client;
    const auth = app.get(AuthService);
    // Validate publication movie IDs through the compatible real Owner catalog.
    app.get(CatalogService).detail = async (id) => {
      const response = await fetch(
        `http://127.0.0.1:3001/api/v1/movies/${id}`,
        { signal: AbortSignal.timeout(15000) },
      );
      assert.equal(response.status, 200, 'Owner catalog is unavailable');
      return response.json();
    };
    for (const name of [
      'Private author',
      'Private reader',
      'Private administrator',
    ]) {
      const account = await auth.register({
        email: 'stage95f-' + randomUUID() + '@example.invalid',
        displayName: name,
        password,
      });
      users.push(account);
      // Fixture-only setup; production verification flows remain untouched.
      await db.user.update({
        where: { id: account.user.id },
        data: { emailVerifiedAt: new Date() },
      });
    }
    process.env.FRAME_COMMUNITY_ADMIN_USER_IDS = users[2].user.id;
    const journal = await db.review.create({
      data: {
        userId: users[0].user.id,
        tmdbMovieId: 27205,
        body: 'Private journal paragraph.\nNever public without explicit copying.',
      },
    });
    await db.rating.create({
      data: { userId: users[0].user.id, tmdbMovieId: 27205, score: 3 },
    });
    await db.libraryEntry.create({
      data: {
        userId: users[0].user.id,
        tmdbMovieId: 27205,
        inWatchlist: true,
        isWatched: true,
        isFavorite: true,
      },
    });
    const privateSnapshot = async () => ({
      journal: await db.review.findUnique({ where: { id: journal.id } }),
      rating: await db.rating.findMany({ where: { userId: users[0].user.id } }),
      library: await db.libraryEntry.findMany({
        where: { userId: users[0].user.id },
      }),
      preferences: (
        await db.user.findUnique({ where: { id: users[0].user.id } })
      ).preferredGenreIds,
    });
    const before = await privateSnapshot();
    const {
      PreferenceSignalsService,
    } = require('../../apps/api/dist/recommendations/preference-signals.service');
    const signals = () =>
      app.get(PreferenceSignalsService).read(users[0].user.id, {
        movies: new Map([[27205, { id: 27205, genreIds: [28] }]]),
        genreIds: new Set([28]),
      });
    const signalBefore = await signals();
    async function request(user, path, method = 'GET', body) {
      const response = await fetch(listener + '/api/v1/' + path, {
        method,
        headers: {
          cookie: 'frame_session=' + user.token,
          origin: web,
          'x-frame-client': 'web',
          'content-type': 'application/json',
          'x-frame-expected-user-id': user.user.id,
          'x-frame-user': user.user.id,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      assert.ok(response.ok, `${method} ${path}: ${response.status}`);
      return response.status === 204 ? null : response.json();
    }
    browser = await chromium.launch({ headless: true });
    async function pageFor(user, width = 1440, pathname = '/movies/27205') {
      const context = await browser.newContext({
        viewport: { width, height: 1000 },
        hasTouch: width < 768,
        reducedMotion: 'reduce',
      });
      if (user)
        await context.addCookies([
          {
            name: 'frame_session',
            value: user.token,
            url: web,
            httpOnly: true,
            sameSite: 'Lax',
          },
        ]);
      await context.route('**/api/v1/**', async (route) => {
        const u = new URL(route.request().url());
        if (
          /^\/api\/v1\/(?:auth|me|community|recommendations)(?:\/|$)/.test(
            u.pathname,
          ) ||
          /\/community\//.test(u.pathname)
        ) {
          const response = await route.fetch({
            url: listener + u.pathname + u.search,
          });
          await route.fulfill({ response });
        } else await route.continue();
      });
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      page.on('request', (r) => {
        const u = new URL(r.url());
        if (u.pathname.includes('/api/v1/')) {
          const key = r.method() + ' ' + u.pathname + u.search;
          evidence.requests[key] = (evidence.requests[key] ?? 0) + 1;
        }
      });
      await page.goto(web + pathname);
      return page;
    }
    async function movieReady(page) {
      for (let i = 0; i < 3; i++) {
        await page.waitForTimeout(750);
        const retry = page.getByRole('button', {
          name: 'Try again',
          exact: true,
        });
        if (await retry.isVisible()) await retry.click();
        else if (
          await page
            .getByRole('heading', { name: /Community reviews/i })
            .isVisible()
        )
          break;
      }
      await expect(
        page.getByRole('heading', { name: /Community reviews/i }),
      ).toBeVisible();
      const retry = page.getByRole('button', {
        name: 'Check account again',
        exact: true,
      });
      if (await retry.isVisible()) await retry.click();
    }
    const author = await pageFor(users[0]);
    await movieReady(author);
    await check(
      'First publication, independent identity, explicit private copy and rating isolation',
      async () => {
        await author
          .getByRole('button', { name: 'Write a public review', exact: true })
          .click();
        const dialog = author.getByRole('dialog');
        await dialog
          .getByLabel('Public display name', { exact: true })
          .fill('Rowan Vale');
        await dialog
          .getByRole('button', { name: 'Save public name', exact: true })
          .click();
        await expect(
          dialog.getByText('Rowan Vale', { exact: true }),
        ).toBeVisible();
        await dialog
          .getByRole('button', { name: 'Copy private review', exact: true })
          .click();
        await expect(
          dialog.getByLabel('Your public review', { exact: true }),
        ).toHaveValue(journal.body);
        await dialog
          .getByLabel('Your public review', { exact: true })
          .fill('A public perspective.\nA second paragraph.');
        const rating = dialog.getByRole('button', {
          name: 'Public rating 8 out of 10',
          exact: true,
        });
        await rating.focus();
        await author.keyboard.press('ArrowRight');
        await author.keyboard.press('Enter');
        await expect(
          dialog.getByRole('button', {
            name: 'Public rating 9 out of 10',
            exact: true,
          }),
        ).toHaveAttribute('aria-pressed', 'true');
        assert.equal(
          await db.communityReview.count(),
          0,
          'draft selection must not publish',
        );
        await dialog
          .getByRole('button', { name: 'Publish review', exact: true })
          .click();
        await expect(
          author.getByRole('article', {
            name: 'Review by Rowan Vale',
            exact: true,
          }),
        ).toBeVisible();
        assert.equal((await db.communityReview.findFirst()).rating, 9);
        assert.deepEqual(await privateSnapshot(), before);
      },
    );
    let published = await db.communityReview.findFirst();
    await check(
      'Review edit, spoiler defaults, responsive composer and shared rating touch interaction',
      async () => {
        await author
          .getByRole('button', { name: 'Edit your public review', exact: true })
          .click();
        const dialog = author.getByRole('dialog');
        await dialog
          .getByLabel('Your public review', { exact: true })
          .fill(
            'Public spoiler ending.\n' +
              'Long review paragraph. '.repeat(35).trim(),
          );
        await dialog
          .getByLabel('This review contains spoilers', { exact: true })
          .check();
        for (const width of [1440, 768, 390, 320]) {
          await author.setViewportSize({ width, height: 900 });
          await expect(
            dialog.getByRole('button', {
              name: 'Save public review',
              exact: true,
            }),
          ).toBeInViewport();
          await dialog
            .getByLabel('Your public review', { exact: true })
            .press('End');
          await dialog
            .getByRole('button', { name: 'Close public review', exact: true })
            .scrollIntoViewIfNeeded();
          assert.ok(
            await author.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          );
          await author.screenshot({
            path: path.join(out, width + '-composer.png'),
          });
          evidence.layouts.push(width);
        }
        await dialog
          .getByRole('button', { name: 'Save public review', exact: true })
          .click();
        const card = author.getByRole('article', {
          name: 'Review by Rowan Vale',
          exact: true,
        });
        await expect(
          card.getByRole('button', { name: 'Reveal review', exact: true }),
        ).toBeVisible();
        await author
          .getByRole('switch', { name: 'Show spoilers', exact: true })
          .click();
        await expect(card.getByText(/Public spoiler ending/)).toBeVisible();
        await card
          .getByRole('button', { name: 'Hide spoilers', exact: true })
          .click();
        await expect(card.getByText(/Public spoiler ending/)).toHaveCount(0);
        await author
          .getByRole('switch', { name: 'Show spoilers', exact: true })
          .click();
      },
    );
    const reader = await pageFor(users[1], 390);
    await movieReady(reader);
    await request(users[1], 'me/community-identity', 'PUT', {
      communityDisplayName: 'Casey Hart',
    });
    await reader.reload();
    await movieReady(reader);
    let card = reader.getByRole('article', {
      name: 'Review by Rowan Vale',
      exact: true,
    });
    await check(
      'Touch likes, compact reply CRUD, spoiler controls and failure recovery',
      async () => {
        await reader
          .getByRole('button', { name: 'Write a public review', exact: true })
          .tap();
        const touchDialog = reader.getByRole('dialog');
        await touchDialog
          .getByRole('button', {
            name: 'Public rating 7 out of 10',
            exact: true,
          })
          .tap();
        await expect(
          touchDialog.getByRole('button', {
            name: 'Public rating 7 out of 10',
            exact: true,
          }),
        ).toHaveAttribute('aria-pressed', 'true');
        assert.equal(await db.communityReview.count(), 1);
        await touchDialog
          .getByRole('button', { name: 'Cancel', exact: true })
          .tap();
        await reader
          .getByRole('alertdialog')
          .getByRole('button', { name: 'Keep editing', exact: true })
          .click();
        await touchDialog
          .getByRole('button', { name: 'Cancel', exact: true })
          .click();
        await reader
          .getByRole('alertdialog')
          .getByRole('button', { name: 'Discard changes', exact: true })
          .click();
        await expect(reader.getByRole('dialog')).toHaveCount(0);
        await card
          .getByRole('button', { name: 'Like review', exact: true })
          .tap();
        await expect(
          card.getByRole('button', { name: 'Unlike review', exact: true }),
        ).toHaveAttribute('aria-pressed', 'true');
        await card.getByRole('button', { name: 'Reply', exact: true }).tap();
        const input = card.getByLabel('Your reply', { exact: true });
        await expect(
          card.getByRole('button', { name: 'Publish reply', exact: true }),
        ).toBeDisabled();
        await input.fill('A public spoiler reply.');
        await card.getByLabel('Contains spoilers', { exact: true }).check();
        let failed = false;
        await reader.route('**/community/reviews/*/replies', async (route) => {
          if (!failed && route.request().method() === 'POST') {
            failed = true;
            await route.fulfill({
              status: 500,
              contentType: 'application/json',
              body: '{}',
            });
          } else await route.fallback();
        });
        await card
          .getByRole('button', { name: 'Publish reply', exact: true })
          .click();
        await expect(card.getByRole('alert')).toContainText(
          'Your draft is kept',
        );
        await expect(input).toHaveValue('A public spoiler reply.');
        await card
          .getByRole('button', { name: 'Publish reply', exact: true })
          .click();
        await expect(
          card.getByRole('button', { name: 'Reveal reply', exact: true }),
        ).toBeVisible();
        await card
          .getByRole('button', { name: 'Edit reply', exact: true })
          .click();
        await card
          .getByLabel('Edit your reply', { exact: true })
          .fill('Edited public reply.');
        await card
          .getByRole('button', { name: 'Save reply', exact: true })
          .click();
        await expect(
          card.getByRole('button', { name: 'Edit reply', exact: true }),
        ).toBeFocused();
        await card
          .getByRole('button', { name: 'Write a reply', exact: true })
          .click();
        await card
          .getByLabel('Your reply', { exact: true })
          .fill('Disposable public reply.');
        await card
          .getByRole('button', { name: 'Publish reply', exact: true })
          .click();
        const disposable = card
          .getByRole('article', { name: 'Reply by Casey Hart', exact: true })
          .filter({ hasText: 'Disposable public reply.' });
        await disposable
          .getByRole('button', { name: 'Delete reply', exact: true })
          .click();
        await reader
          .getByRole('alertdialog')
          .getByRole('button', { name: 'Delete reply', exact: true })
          .click();
        await expect(reader.getByRole('alertdialog')).toHaveCount(0);
        await expect(disposable).toHaveCount(0);
        assert.equal(await db.communityReply.count(), 1);
      },
    );
    await check(
      'Profile name edit propagates and reported state survives refresh and account changes',
      async () => {
        await author.goto(web + '/profile');
        const profile = author.getByRole('region', {
          name: 'Community profile',
          exact: true,
        });
        await profile
          .getByRole('button', { name: 'Edit', exact: true })
          .click();
        await author
          .getByLabel('Public display name', { exact: true })
          .fill('Rowan Updated');
        await author
          .getByRole('button', { name: 'Save public name', exact: true })
          .click();
        await author.getByRole('button', { name: 'Done', exact: true }).click();
        await author.goto(web + '/movies/27205');
        await movieReady(author);
        await expect(
          author.getByRole('article', {
            name: 'Review by Rowan Updated',
            exact: true,
          }),
        ).toBeVisible();
        await reader.reload();
        await movieReady(reader);
        card = reader.getByRole('article', {
          name: 'Review by Rowan Updated',
          exact: true,
        });
        await card
          .getByRole('button', { name: 'Report review', exact: true })
          .tap();
        await reader
          .getByLabel('Reason', { exact: true })
          .selectOption('SPOILERS');
        await reader
          .getByRole('button', { name: 'Submit report', exact: true })
          .click();
        await expect(
          card.getByRole('button', { name: 'Reported review', exact: true }),
        ).toBeDisabled();
        await reader.reload();
        await movieReady(reader);
        await expect(
          reader.getByRole('button', { name: 'Reported review', exact: true }),
        ).toBeDisabled();
        await reader.context().addCookies([
          {
            name: 'frame_session',
            value: users[2].token,
            url: web,
            httpOnly: true,
            sameSite: 'Lax',
          },
        ]);
        await reader.evaluate(() => window.dispatchEvent(new Event('focus')));
        await expect(
          reader.getByRole('button', { name: 'Report review', exact: true }),
        ).toBeEnabled();
        await expect(
          reader.getByRole('button', { name: 'Reported review', exact: true }),
        ).toHaveCount(0);
      },
    );
    await check(
      'Moderation hide/restore and aggregate/engagement consistency',
      async () => {
        await reader.goto(web + '/community/moderation');
        await reader
          .getByRole('button', { name: 'Hide content', exact: true })
          .click();
        const confirm = reader.getByRole('alertdialog');
        await expect(
          confirm.getByRole('button', { name: 'Cancel', exact: true }),
        ).toBeFocused();
        await confirm
          .getByRole('button', { name: 'Hide content', exact: true })
          .click();
        await expect(confirm).toHaveCount(0);
        const hidden = await request(
          users[2],
          'movies/27205/community/reviews',
        );
        assert.equal(hidden.reviewCount, 0);
        assert.equal(hidden.average, null);
        await reader
          .getByRole('button', { name: 'Hidden reviews', exact: true })
          .click();
        await reader
          .getByRole('button', { name: 'Restore content', exact: true })
          .click();
        await expect(
          reader.getByText('Content restored', { exact: true }),
        ).toBeVisible();
        const restored = await request(
          users[2],
          'movies/27205/community/reviews',
        );
        assert.equal(restored.items[0].replyCount, 1);
        assert.equal(restored.items[0].likeCount, 1);
        assert.equal(restored.average, 9);
      },
    );
    await check(
      'Top/Latest, offset pagination, later-page spoilers and responsive discussion',
      async () => {
        for (let i = 0; i < 12; i++) auxiliaryIds.push(randomUUID());
        await db.user.createMany({
          data: auxiliaryIds.map((id, i) => ({
            id,
            email: `synthetic-${i}@example.invalid`,
            displayName: 'Private synthetic',
            communityDisplayName: `Synthetic reader ${i + 1}`,
          })),
        });
        await db.communityReview.createMany({
          data: auxiliaryIds.map((userId, i) => ({
            userId,
            tmdbMovieId: 27205,
            rating: 6,
            body: `Synthetic page review ${i + 1}.`,
            spoiler: false,
            createdAt: new Date(Date.now() + i * 1000),
          })),
        });
        await author.goto(web + '/movies/27205');
        await movieReady(author);
        const cards = author.locator('article[aria-label^="Review by"]');
        await expect(cards).toHaveCount(10);
        await expect(cards.first()).toHaveAttribute(
          'aria-label',
          'Review by Rowan Updated',
        );
        await author
          .getByRole('switch', { name: 'Show spoilers', exact: true })
          .click();
        await author
          .getByRole('button', { name: 'Latest', exact: true })
          .click();
        await expect(cards.first()).toHaveAttribute(
          'aria-label',
          'Review by Synthetic reader 12',
        );
        await author
          .getByRole('button', { name: 'Load more reviews', exact: true })
          .click();
        await expect(cards).toHaveCount(13);
        await expect(
          author
            .getByRole('article', {
              name: 'Review by Rowan Updated',
              exact: true,
            })
            .getByText(/Public spoiler ending/),
        ).toBeVisible();
        await expect(
          author.getByRole('switch', { name: 'Show spoilers', exact: true }),
        ).toHaveAttribute('aria-checked', 'true');
        for (const width of [1440, 768, 390, 320]) {
          await author.setViewportSize({ width, height: 900 });
          await author
            .getByRole('heading', { name: /Community reviews/i })
            .scrollIntoViewIfNeeded();
          assert.ok(
            await author.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          );
          await author.screenshot({
            path: path.join(out, width + '-discussion.png'),
          });
        }
        await db.communityReview.deleteMany({
          where: { userId: { in: auxiliaryIds } },
        });
        await db.user.deleteMany({ where: { id: { in: auxiliaryIds } } });
      },
    );
    await check(
      'Review deletion preserves anonymous thread; account deletion removes remaining authored discussion',
      async () => {
        assert.deepEqual(await privateSnapshot(), before);
        const signalAfter = await signals();
        assert.deepEqual(signalAfter.signals, signalBefore.signals);
        assert.deepEqual(signalAfter.profile, signalBefore.profile);
        await author.goto(web + '/movies/27205');
        await movieReady(author);
        await author
          .getByRole('button', { name: 'Edit your public review', exact: true })
          .click();
        await author
          .getByRole('button', { name: 'Delete public review', exact: true })
          .click();
        await author
          .getByRole('alertdialog')
          .getByRole('button', { name: 'Delete review', exact: true })
          .click();
        await expect(
          author.getByRole('article', {
            name: 'Deleted review discussion',
            exact: true,
          }),
        ).toBeVisible();
        const placeholder = await db.communityReview.findUnique({
          where: { id: published.id },
        });
        assert.equal(placeholder.userId, null);
        assert.equal(placeholder.body, null);
        assert.equal(placeholder.rating, null);
        assert.equal(await db.communityReport.count(), 0);
        assert.equal(
          await db.communityModerationAudit.count({
            where: { reviewId: published.id },
          }),
          0,
        );
        await request(users[1], 'me', 'DELETE', {
          method: 'password',
          password,
        });
        assert.equal(await db.communityReply.count(), 0);
        assert.equal(await db.communityReview.count(), 0);
        await request(users[0], 'me', 'DELETE', {
          method: 'password',
          password,
        });
        assert.equal(await db.review.count(), 0);
        assert.equal(await db.rating.count(), 0);
        assert.equal(await db.libraryEntry.count(), 0);
        await request(users[2], 'me', 'DELETE', {
          method: 'password',
          password,
        });
        assert.equal(await db.user.count(), 0);
        assert.equal(
          await db.communityModerationAudit.count({
            where: { actorId: { not: null } },
          }),
          0,
        );
      },
    );
    const anonymous = await pageFor(null, 768);
    await movieReady(anonymous);
    await expect(
      anonymous.getByRole('link', {
        name: 'Sign in to write a review',
        exact: true,
      }),
    ).toBeVisible();
    await anonymous.screenshot({
      path: path.join(out, '768-anonymous-empty.png'),
    });
  } finally {
    try {
      if (browser) await browser.close();
    } finally {
      try {
        if (app) await app.close();
      } finally {
        try {
          assert.match(schema, /^frame_test_[a-f0-9]{32}$/);
          await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
          evidence.cleaned = true;
        } finally {
          await pool.end();
          fs.mkdirSync(out, { recursive: true });
          fs.writeFileSync(
            path.join(out, 'browser-evidence.json'),
            JSON.stringify(evidence, null, 2),
          );
        }
      }
    }
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
