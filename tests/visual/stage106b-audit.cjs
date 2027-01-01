// Stage 10.6B: real browser evidence against the existing FRAME web server.
// Private HTTP uses an ephemeral API and disposable PostgreSQL test schema.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { chromium } = require('@playwright/test');
const api = createRequire(path.resolve('apps/api/package.json'));
const { Pool } = api('pg');
const {
  localEnvironment,
  testTarget,
} = require('../../apps/api/scripts/database.cjs');
const phase = process.argv[2] || 'after';
assert.ok(
  [
    'before',
    'after',
    'interactions',
    'moderation',
    'corrections',
    'retry',
    'avatar',
    'navigation',
    'shell-before',
    'shell-after',
    'targeted',
    'buttons',
  ].includes(phase),
);
const web = 'http://127.0.0.1:3000';
const label = process.argv[3] || phase;
assert.match(label, /^[a-z-]+$/);
const selectedDevice = process.argv[4];
const selectedPage = process.argv[5];
assert.ok(
  phase === 'buttons' ||
    !selectedPage ||
    selectedPage
      .split(',')
      .every((name) =>
        ['home', 'discover', 'search', 'for-you', 'library'].includes(name),
      ),
);
assert.ok(
  !selectedDevice ||
    ['desktop', 'tablet', 'mobile', 'all'].includes(selectedDevice),
);
const out = path.resolve('tmp/stage106b', label);
const evidence = {
  phase,
  at: new Date().toISOString(),
  pages: [],
  checks: [],
  cleaned: false,
};
const routes = [
  ['home', '/'],
  ['discover', '/discover'],
  ['search', '/search'],
  ['search-results', '/search?q=Inception'],
  ['for-you', '/for-you'],
  ['library', '/library'],
  ['favorites', '/library?collection=favorites'],
  ['watched', '/library?collection=watched'],
  ['ratings', '/library?view=ratings'],
  ['reviews', '/library?view=reviews'],
  ['movie', '/movies/27205'],
  ['profile', '/profile'],
  ['settings', '/settings/account'],
  ['login', '/login'],
  ['register', '/register'],
  ['forgot', '/forgot-password'],
  ['check-email', '/check-email'],
  ['verify', '/verify-email'],
  ['reset', '/reset-password'],
  ['moderation', '/community/moderation'],
  ['not-found', '/stage106b-not-found'],
];
async function main() {
  localEnvironment();
  const target = testTarget(
    process.env.TEST_DATABASE_URL,
    process.env.TEST_DATABASE_URL,
  );
  const schema = `frame_test_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(target);
  url.searchParams.set('schema', schema);
  const pool = new Pool({ connectionString: target.href, max: 1 });
  let app, browser;
  fs.mkdirSync(out, { recursive: true });
  try {
    assert.equal(
      (await pool.query('SELECT current_database() AS name')).rows[0].name,
      'frame_test',
    );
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
    assert.equal(migration.status, 0, 'Isolated migration failed');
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
    const listener = await app.getUrl();
    evidence.listener = {
      pid: process.pid,
      parent: process.ppid,
      start: new Date(Date.now() - process.uptime() * 1000).toISOString(),
      command: process.argv.join(' '),
      port: new URL(listener).port,
    };
    console.log('Owned fixture:', JSON.stringify(evidence.listener));
    const cache = new Map();
    const catalog = async (p) => {
      if (!cache.has(p))
        cache.set(
          p,
          fetch('http://127.0.0.1:3001/api/v1/' + p, {
            signal: AbortSignal.timeout(15000),
          }).then(async (r) => {
            assert.equal(r.status, 200, p);
            return r.json();
          }),
        );
      return cache.get(p);
    };
    const catalogService = app.get(CatalogService);
    catalogService.detail = (id) => catalog('movies/' + id);
    catalogService.genres = () => catalog('genres');
    catalogService.trending = (window) =>
      catalog('movies/trending?timeWindow=' + window);
    catalogService.popular = (page) => catalog('movies/popular?page=' + page);
    catalogService.discover = (input) =>
      catalog('movies/discover?' + new URLSearchParams(input));
    if (phase === 'interactions') {
      await Promise.all([
        catalog('genres'),
        catalog('movies/27205'),
        catalog('movies/trending?timeWindow=day'),
        catalog('movies/popular?page=1'),
      ]);
    }
    // Similarity is unavailable with TMDB disabled in the isolated fixture.
    // Real public catalog detail/discovery remains served by the Owner API.
    const db = app.get(DatabaseService).client;
    const user = await app.get(AuthService).register({
      email: `stage106b-${randomUUID()}@example.invalid`,
      displayName: 'Alex Morgan',
      password: 'safe-test-password-123',
    });
    await db.user.update({
      where: { id: user.user.id },
      data: {
        emailVerifiedAt: new Date(),
        communityDisplayName: 'Alex Morgan',
      },
    });
    await db.libraryEntry.create({
      data: {
        userId: user.user.id,
        tmdbMovieId: 27205,
        inWatchlist: true,
        isWatched: true,
        isFavorite: true,
      },
    });
    await db.rating.create({
      data: { userId: user.user.id, tmdbMovieId: 27205, score: 8 },
    });
    await db.review.create({
      data: {
        userId: user.user.id,
        tmdbMovieId: 27205,
        body: 'A striking exploration of memory, identity and dreams.',
      },
    });
    await db.communityReview.create({
      data: {
        userId: user.user.id,
        tmdbMovieId: 27205,
        rating: 8,
        body: 'A striking exploration of memory, identity and dreams.',
      },
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const sizes = [
      ['desktop', 1440, 900],
      ['tablet', 768, 1024],
      ['mobile', 393, 852],
    ];
    if (phase.startsWith('shell-')) {
      sizes.splice(1, 1);
      // The empty Watchlist is intentional: Owner specifically needs the
      // accepted Side Ray composition, not only a populated Library grid.
      await db.libraryEntry.deleteMany({ where: { userId: user.user.id } });
    }
    if (phase === 'corrections')
      sizes.push(
        ['below-sidebar', 1023, 900],
        ['sidebar-breakpoint', 1024, 900],
      );
    if (phase === 'retry') sizes.splice(2);
    if (phase === 'avatar') sizes.splice(1);
    if (
      phase === 'buttons' &&
      selectedDevice !== 'tablet' &&
      selectedDevice !== 'all'
    )
      sizes.splice(1, 1);
    for (const [device, width, height] of sizes) {
      if (
        selectedDevice &&
        selectedDevice !== 'all' &&
        selectedDevice !== device
      )
        continue;
      for (const state of ['anonymous', 'authenticated']) {
        if (phase.startsWith('shell-') && state === 'anonymous') continue;
        if (phase === 'navigation' && state === 'anonymous') continue;
        if (phase === 'avatar' && state === 'anonymous') continue;
        if (phase === 'retry' && device === 'tablet' && state === 'anonymous')
          continue;
        if (width === 1023 || width === 1024) {
          if (state === 'anonymous') continue;
        }
        if (
          ['interactions', 'moderation'].includes(phase) &&
          state === 'anonymous'
        )
          continue;
        const context = await browser.newContext({
          viewport: { width, height },
          hasTouch: phase === 'targeted' && width < 768,
          reducedMotion: [
            'interactions',
            'corrections',
            'shell-before',
            'shell-after',
          ].includes(phase)
            ? 'no-preference'
            : 'reduce',
        });
        if (phase === 'corrections' || phase === 'retry')
          await context.addInitScript(() => {
            window.__frameAccountStates = [];
            const sample = () => {
              const visible = (e) => e.getClientRects().length > 0;
              const signedOut = [
                ...document.querySelectorAll(
                  'header a[aria-label="Sign in"],nav[aria-label="Film navigation"] a[aria-label="Sign in"]',
                ),
              ].some(visible);
              const identity = document
                .querySelector(
                  'button[aria-label="Open account menu"] [data-photo]',
                )
                ?.textContent?.trim();
              const state = signedOut
                ? 'signed-out'
                : identity
                  ? 'authenticated:' + identity
                  : 'checking-or-shell';
              if (window.__frameAccountStates.at(-1)?.state !== state)
                window.__frameAccountStates.push({
                  path: location.pathname,
                  state,
                });
            };
            new MutationObserver(sample).observe(document, {
              subtree: true,
              childList: true,
              attributes: true,
              characterData: true,
            });
          });
        if (state === 'authenticated')
          await context.addCookies([
            {
              name: 'frame_session',
              value: user.token,
              url: web,
              httpOnly: true,
              sameSite: 'Lax',
            },
          ]);
        let holdIdentity = false;
        let identityReads = 0;
        let releaseIdentity;
        let identityRequested;
        const identityGate = new Promise((resolve) => {
          releaseIdentity = resolve;
        });
        const identitySeen = new Promise((resolve) => {
          identityRequested = resolve;
        });
        await context.route('**/api/v1/**', async (route) => {
          const request = route.request();
          const u = new URL(request.url());
          if (u.pathname === '/api/v1/me') identityReads++;
          if (holdIdentity && u.pathname === '/api/v1/me') {
            identityRequested();
            await identityGate;
          }
          if (!['GET', 'HEAD'].includes(request.method()))
            return route.abort('blockedbyclient');
          if (
            phase === 'buttons' &&
            u.pathname === '/api/v1/auth/google/availability'
          )
            return route.continue();
          if (u.pathname === '/api/v1/auth/email/availability')
            return route.fulfill({ json: { available: true } });
          if (
            /^\/api\/v1\/(?:auth|me|community|recommendations)(?:\/|$)/.test(
              u.pathname,
            ) ||
            /\/community(?:\/|$)/.test(u.pathname)
          ) {
            try {
              const response = await fetch(listener + u.pathname + u.search, {
                headers: await request.allHeaders(),
                redirect: 'manual',
                signal: AbortSignal.timeout(20000),
              });
              await route.fulfill({
                status: response.status,
                headers: Object.fromEntries(response.headers),
                body: Buffer.from(await response.arrayBuffer()),
              });
            } catch {
              await route.abort('failed');
            }
          } else await route.continue();
        });
        const page = await context.newPage();
        page.setDefaultTimeout(20000);
        const subset =
          phase.startsWith('shell-') ||
          phase === 'targeted' ||
          phase === 'buttons'
            ? []
            : phase === 'before'
              ? routes.filter(([name]) =>
                  ['home', 'profile', 'movie'].includes(name),
                )
              : phase === 'interactions'
                ? []
                : phase === 'navigation'
                  ? routes.filter(([name]) => name === 'home')
                  : phase === 'moderation'
                    ? routes.filter(([name]) => name === 'moderation')
                    : ['retry', 'avatar'].includes(phase)
                      ? routes.filter(([name]) => name === 'movie')
                      : phase === 'corrections'
                        ? routes.filter(([name]) =>
                            width === 1023 || width === 1024
                              ? name === 'movie'
                              : [
                                  'home',
                                  'movie',
                                  'moderation',
                                  'not-found',
                                ].includes(name),
                          )
                        : routes;
        for (const [name, pathname] of subset) {
          const errors = [];
          const capture = (error) => errors.push(error.message);
          page.on('pageerror', capture);
          try {
            const navigation = await page.goto(web + pathname, {
              waitUntil:
                name === 'moderation' ? 'domcontentloaded' : 'networkidle',
              timeout: 45000,
            });
            if (name === 'moderation' && state === 'authenticated')
              await page
                .getByText('Access requires a verified administrator account.')
                .waitFor();
            await page.evaluate(() => document.fonts.ready);
            if (phase === 'avatar') {
              // Exclude only Next's development tools from Owner visual evidence.
              await page.addStyleTag({
                content: 'nextjs-portal { visibility: hidden !important; }',
              });
              const retry = page.getByRole('button', {
                name: 'Retry account connection',
                exact: true,
              });
              if (await retry.isVisible()) {
                evidence.checks.push(
                  'Explicit account-connection recovery invoked; no auth error suppressed',
                );
                await retry.click();
                await page
                  .getByRole('button', {
                    name: 'Open account menu',
                    exact: true,
                  })
                  .waitFor();
              }
              await page
                .getByRole('button', { name: 'Open account menu', exact: true })
                .click();
              await page.getByRole('menu').waitFor();
              assert.equal(
                await page.getByRole('menu').getAttribute('data-side'),
                'right',
              );
              await page.screenshot({
                path: path.join(out, 'desktop-sidebar-menu-clean.png'),
                animations: 'disabled',
              });
              await page.keyboard.press('Escape');
            }
            if (phase === 'corrections' || phase === 'retry') {
              if (name === 'home') {
                assert.equal(
                  await page
                    .locator('#collections,#acclaimed,.collection-section')
                    .count(),
                  0,
                );
                assert.equal(
                  await page
                    .getByRole('heading', {
                      name: 'Popular Films',
                      exact: true,
                    })
                    .count(),
                  1,
                );
              }
              if (name === 'not-found') {
                assert.equal(navigation.status(), 404);
                assert.equal(
                  await page
                    .getByRole('link', { name: 'Discover films', exact: true })
                    .getAttribute('href'),
                  '/discover',
                );
                assert.equal(
                  await page
                    .getByRole('link', {
                      name: 'Back to Homepage',
                      exact: true,
                    })
                    .getAttribute('href'),
                  '/',
                );
                assert.equal(
                  await page.evaluate(
                    () => getComputedStyle(document.body).backgroundColor,
                  ),
                  'rgb(16, 17, 19)',
                );
              }
              if (['moderation', 'not-found'].includes(name)) {
                const footer = await page.locator('footer').evaluate((e) => ({
                  bottom: e.getBoundingClientRect().bottom,
                  position: getComputedStyle(e).position,
                }));
                assert.ok(
                  footer.bottom >= height - 1,
                  'Footer reaches viewport bottom in normal flow',
                );
                assert.ok(['static', 'relative'].includes(footer.position));
              }
              if (name === 'movie' && state === 'authenticated') {
                const controls = page.getByRole('button', {
                  name: 'Open account menu',
                  exact: true,
                });
                assert.equal(
                  await controls.count(),
                  width >= 768 ? 1 : 0,
                  'One visible account control',
                );
                if (width >= 768) {
                  const box = await controls.boundingBox();
                  if (width >= 1024) {
                    assert.ok(
                      box.x < 72 && box.y > height - 100,
                      'Account at Sidebar bottom',
                    );
                  } else {
                    assert.ok(
                      box.x > width / 2 && box.y < 88,
                      'Account retained in header',
                    );
                  }
                  await controls.focus();
                  await page.keyboard.press('Enter');
                  await page.getByRole('menu').waitFor();
                  assert.equal(
                    await page.getByRole('menu').getAttribute('data-side'),
                    width >= 1024 ? 'right' : 'bottom',
                  );
                  await page.screenshot({
                    path: path.join(out, `${device}-sidebar-account-menu.png`),
                    animations: 'disabled',
                  });
                  await page.keyboard.press('Escape');
                  assert.equal(
                    await controls.evaluate(
                      (e) => e === document.activeElement,
                    ),
                    true,
                  );
                } else {
                  await page
                    .getByRole('button', { name: 'Open navigation' })
                    .click();
                  await page
                    .getByRole('dialog')
                    .getByText('Alex Morgan', { exact: true })
                    .waitFor();
                  await page.screenshot({
                    path: path.join(out, `${device}-movie-account-menu.png`),
                    animations: 'disabled',
                  });
                  await page.keyboard.press('Escape');
                }
              }
            }
            await page.screenshot({
              path: path.join(out, `${device}-${state}-${name}.png`),
              fullPage: true,
              animations: 'disabled',
            });
            const layout = await page.evaluate(() => ({
              url: location.pathname + location.search,
              width: innerWidth,
              scrollWidth: document.documentElement.scrollWidth,
              height: innerHeight,
              bodyHeight: document.body.scrollHeight,
              footer: (() => {
                const e = document.querySelector('footer');
                if (!e) return null;
                const r = e.getBoundingClientRect();
                return { top: r.top, bottom: r.bottom };
              })(),
              avatars: [...document.querySelectorAll('[class*="avatar"]')]
                .filter((e) => e.textContent?.trim() && !e.querySelector('svg'))
                .map((e) => {
                  const s = getComputedStyle(e);
                  return {
                    text: e.textContent,
                    font: s.fontFamily,
                    weight: s.fontWeight,
                    size: s.fontSize,
                    width: e.getBoundingClientRect().width,
                  };
                })
                .filter((e) => e.text.length < 4),
            }));
            evidence.pages.push({ device, state, name, ...layout, errors });
            if (name === 'home') {
              assert.ok(
                await page.locator('#films').count(),
                'Popular Films section preserved',
              );
              if (phase === 'after')
                assert.equal(
                  await page
                    .getByRole('navigation', {
                      name: 'Main navigation',
                      exact: true,
                    })
                    .getByRole('link', { name: 'Films', exact: true })
                    .count(),
                  0,
                );
              if (width < 900) {
                const trigger = page.getByRole('button', {
                  name: 'Open navigation',
                });
                if (await trigger.isVisible()) {
                  await trigger.click();
                  await page.screenshot({
                    path: path.join(out, `${device}-${state}-navigation.png`),
                    animations: 'disabled',
                  });
                  if (phase === 'after')
                    assert.equal(
                      await page
                        .getByRole('dialog')
                        .getByRole('link', { name: 'Films', exact: true })
                        .count(),
                      0,
                    );
                  await page.keyboard.press('Escape');
                  assert.equal(
                    await trigger.evaluate((e) => e === document.activeElement),
                    true,
                  );
                }
              }
            }
            if (
              ['after', 'moderation', 'corrections', 'retry'].includes(phase)
            ) {
              assert.equal(
                layout.scrollWidth,
                width,
                'No document horizontal overflow',
              );
              for (const avatar of layout.avatars) {
                assert.match(avatar.font, /Inter/);
                assert.equal(avatar.weight, '700');
              }
              if (name === 'moderation' && state === 'authenticated') {
                process.env.FRAME_COMMUNITY_ADMIN_USER_IDS = user.user.id;
                await page.reload({ waitUntil: 'domcontentloaded' });
                await page.getByText('Nothing to review here.').waitFor();
                await page.screenshot({
                  path: path.join(
                    out,
                    `${device}-administrator-moderation.png`,
                  ),
                  fullPage: true,
                  animations: 'disabled',
                });
                delete process.env.FRAME_COMMUNITY_ADMIN_USER_IDS;
              }
              if (name === 'reset') {
                await page.goto(
                  web + '/reset-password#token=' + 'A'.repeat(43),
                  { waitUntil: 'networkidle' },
                );
                // A hash-only navigation reuses the consumed email component.
                // Real email links enter a fresh document; reproduce that here.
                await page.reload({ waitUntil: 'networkidle' });
                await page.screenshot({
                  path: path.join(out, `${device}-${state}-reset-form.png`),
                  fullPage: true,
                  animations: 'disabled',
                });
              }
            }
            console.log('Captured', device, state, name, layout.url);
          } catch (error) {
            evidence.pages.push({
              device,
              state,
              name,
              failure: error.message,
            });
            console.log('FAILED', device, state, name, error.message);
          } finally {
            page.off('pageerror', capture);
          }
        }
        if (phase.startsWith('shell-')) {
          const captures = [
            ['home', '/'],
            ['discover', '/discover'],
            ['search', '/search'],
            ['for-you', '/for-you'],
            ['library', '/library'],
          ].filter(
            ([name]) => !selectedPage || selectedPage.split(',').includes(name),
          );
          let footerSignature;
          let initialIdentityReads;
          for (const [name, routePath] of captures) {
            try {
              if (
                phase === 'shell-after' &&
                name !== 'home' &&
                page.url() !== 'about:blank'
              ) {
                const label = {
                  discover: 'Discover',
                  search: 'Search',
                  'for-you': 'For You',
                  library: 'My Library',
                }[name];
                if (width < 768) {
                  await page
                    .getByRole('button', { name: 'Open navigation' })
                    .click();
                  await page
                    .getByRole('navigation', { name: 'Mobile navigation' })
                    .getByRole('link', { name: label, exact: true })
                    .click();
                } else {
                  await (
                    name === 'search'
                      ? page.locator('header')
                      : page.getByRole('navigation', {
                          name: 'Main navigation',
                        })
                  )
                    .getByRole('link', { name: label, exact: true })
                    .click();
                }
                await page.waitForURL(web + routePath, {
                  waitUntil: 'domcontentloaded',
                  timeout: 45000,
                });
              } else
                await page.goto(web + routePath, {
                  waitUntil: 'networkidle',
                  timeout: 45000,
                });
              const heading = {
                discover: 'Discover your next film.',
                search: 'Find your next film.',
                'for-you': 'Through your lens.',
                library: 'My Library.',
              }[name];
              if (heading)
                await page
                  .getByRole('heading', { name: heading, exact: true })
                  .waitFor();
              else await page.locator('main h1').first().waitFor();
              // A cached client transition can retain the previous Footer's
              // scroll offset. Activate offscreen-paused atmospheres before
              // waiting for their renderer readiness.
              await page.evaluate(() =>
                scrollTo({ top: 0, behavior: 'instant' }),
              );
              if (name === 'library') {
                await page
                  .locator('nav[aria-label="Your collections"]')
                  .waitFor({ state: 'attached' });
                await page
                  .locator('[data-library-atmosphere="empty"]')
                  .waitFor();
                await page.waitForFunction(() => {
                  const canvas = document.querySelector(
                    '[data-library-atmosphere="empty"] canvas[data-gallery-ready="true"]',
                  );
                  return (
                    canvas && Number(getComputedStyle(canvas).opacity) > 0.99
                  );
                });
              }
              if (name === 'discover') {
                await page
                  .getByText('Loading films…', { exact: true })
                  .waitFor({ state: 'hidden', timeout: 45000 });
                await page
                  .getByText('Loading genres…', { exact: true })
                  .waitFor({ state: 'hidden', timeout: 45000 });
              }
              if (['discover', 'search', 'for-you'].includes(name))
                await page.waitForFunction(() => {
                  const atmosphere = document.querySelector(
                    '[data-catalog-atmosphere]',
                  );
                  if (!atmosphere) return false;
                  if (
                    ['static', 'fallback'].includes(
                      atmosphere.getAttribute('data-status'),
                    )
                  )
                    return true;
                  return (
                    atmosphere.getAttribute('data-status') === 'ready' &&
                    !atmosphere.children[1]
                      .getAnimations()
                      .some((animation) => animation.playState === 'running')
                  );
                });
              if (width < 768) {
                await page
                  .getByRole('button', { name: 'Open navigation' })
                  .click();
                await page
                  .getByRole('dialog')
                  .getByText('Alex Morgan', { exact: true })
                  .waitFor();
                await page.keyboard.press('Escape');
                await page.getByRole('dialog').waitFor({ state: 'hidden' });
              } else
                await page
                  .getByRole('button', {
                    name: 'Open account menu',
                    exact: true,
                  })
                  .waitFor();
              if (initialIdentityReads === undefined)
                initialIdentityReads = identityReads;
              if (name === 'for-you')
                await page
                  .getByRole('heading', {
                    name: 'Finding your next film.',
                    exact: true,
                  })
                  .waitFor({ state: 'hidden', timeout: 45000 });
              if (name === 'for-you' && phase === 'shell-after') {
                const retrySelection = page.getByRole('button', {
                  name: 'Try again',
                  exact: true,
                });
                if (await retrySelection.isVisible()) {
                  evidence.checks.push({
                    device,
                    explicitSelectionRetry: true,
                    priorVisibleError: await page
                      .locator('main h2')
                      .first()
                      .innerText(),
                  });
                  await retrySelection.click();
                  await page
                    .getByRole('heading', {
                      name: 'Finding your next film.',
                      exact: true,
                    })
                    .waitFor({ state: 'hidden', timeout: 45000 });
                }
              }
              await page.evaluate(() => document.fonts.ready);
              await page.addStyleTag({
                content: 'nextjs-portal { visibility: hidden !important; }',
              });
              await page.evaluate(() =>
                scrollTo({ top: 0, behavior: 'instant' }),
              );
              if (phase === 'shell-after')
                await page.waitForFunction(
                  () =>
                    getComputedStyle(document.querySelector('header'))
                      .backgroundColor === 'rgba(0, 0, 0, 0)',
                );
              const measure = () =>
                page.evaluate(() => {
                  const header = document.querySelector('header'),
                    footer = document.querySelector('.site-footer'),
                    atmosphere = document.querySelector(
                      '[data-library-atmosphere]',
                    );
                  const rect = (e) =>
                    e
                      ? {
                          top: e.getBoundingClientRect().top,
                          height: e.getBoundingClientRect().height,
                          width: e.getBoundingClientRect().width,
                        }
                      : null;
                  const style = getComputedStyle(header);
                  return {
                    header: {
                      ...rect(header),
                      background: style.backgroundColor,
                      blur: style.backdropFilter,
                    },
                    footer: rect(footer),
                    atmosphere: rect(atmosphere),
                    overflow: document.documentElement.scrollWidth > innerWidth,
                  };
                });
              const top = await measure();
              await page.screenshot({
                path: path.join(out, `${device}-${name}-top.png`),
                animations: 'allow',
              });
              await page.evaluate(() =>
                scrollTo({
                  top: Math.min(
                    600,
                    document.documentElement.scrollHeight - innerHeight,
                  ),
                  behavior: 'instant',
                }),
              );
              const canScroll = await page.evaluate(
                () => document.documentElement.scrollHeight > innerHeight + 1,
              );
              if (phase === 'shell-after' && canScroll)
                await page.waitForFunction(
                  () =>
                    document.querySelector('header').dataset.scrolled ===
                    'true',
                );
              const scrolled = await measure();
              await page.screenshot({
                path: path.join(out, `${device}-${name}-scrolled.png`),
                animations: 'allow',
              });
              await page.evaluate(() =>
                scrollTo({
                  top: document.documentElement.scrollHeight,
                  behavior: 'instant',
                }),
              );
              await page
                .locator('.site-footer img')
                .evaluateAll((images) =>
                  Promise.all(images.map((image) => image.decode())),
                );
              await page.screenshot({
                path: path.join(out, `${device}-${name}-footer.png`),
                animations: 'allow',
              });
              if (phase === 'shell-after') {
                assert.equal(await page.locator('.site-footer').count(), 1);
                assert.equal(await page.locator('.asset-credits').count(), 0);
                assert.equal(top.overflow, false);
                assert.equal(top.header.background, 'rgba(0, 0, 0, 0)');
                assert.ok(Math.abs(scrolled.header.top) < 1);
                if (canScroll) assert.notEqual(scrolled.header.blur, 'none');
                if (name === 'library')
                  assert.ok(
                    Math.abs(top.atmosphere.top) < 1,
                    'Side Ray reaches the shell top',
                  );
                const signature = await page
                  .locator('.site-footer')
                  .evaluate((e) => {
                    const inner = e.querySelector('.footer-inner'),
                      style = getComputedStyle(inner);
                    return JSON.stringify({
                      text: e.textContent.replace(/\s+/g, ' ').trim(),
                      links: [...e.querySelectorAll('a')].map((a) => [
                        a.textContent.trim() ||
                          a.getAttribute('aria-label') ||
                          a.querySelector('img')?.alt,
                        a.getAttribute('aria-label') === 'FRAME home'
                          ? 'HOME'
                          : a.getAttribute('href'),
                      ]),
                      font: style.fontFamily,
                      color: style.color,
                      columns: style.gridTemplateColumns,
                      gap: style.gap,
                      padding: style.padding,
                      height: e.offsetHeight,
                      background: getComputedStyle(e).backgroundColor,
                    });
                  });
                if (footerSignature)
                  assert.equal(
                    signature,
                    footerSignature,
                    'All five pages share the canonical Footer',
                  );
                footerSignature = signature;
                assert.equal(
                  identityReads,
                  initialIdentityReads,
                  'Shared-shell client navigation preserves root auth initialization',
                );
              }
              evidence.pages.push({
                device,
                state,
                name,
                top,
                scrolled,
                settled: true,
              });
              console.log('PASS shell comparison', device, name);
            } catch (error) {
              evidence.pages.push({
                device,
                state,
                name,
                failure: error.message,
              });
              console.log(
                'FAILED shell comparison',
                device,
                name,
                error.message,
              );
            }
          }
        }
        if (phase === 'navigation') {
          await page.emulateMedia({ reducedMotion: 'no-preference' });
          // Only exclude Next's development tools, which overlap the bottom rail.
          await page.addStyleTag({
            content: 'nextjs-portal { visibility: hidden !important; }',
          });
          await context.tracing.start({ screenshots: true, snapshots: true });
          let documents = 0;
          const onRequest = (request) => {
            if (
              request.isNavigationRequest() &&
              request.frame() === page.mainFrame()
            )
              documents++;
          };
          try {
            // Wait for the real initial identity before observing ordinary navigation.
            const verifyIdentity = async () => {
              if (width < 768) {
                await page
                  .getByRole('button', { name: 'Open navigation' })
                  .click();
                await page
                  .getByRole('dialog')
                  .getByText('Alex Morgan', { exact: true })
                  .waitFor();
              } else {
                await page
                  .getByRole('button', {
                    name: 'Open account menu',
                    exact: true,
                  })
                  .focus();
                await page.keyboard.press('Enter');
                await page
                  .getByRole('menu')
                  .getByText(user.user.email, { exact: true })
                  .waitFor();
                assert.equal(
                  await page.getByRole('menu').getAttribute('data-side'),
                  page.url().includes('/movies/') && width >= 1024
                    ? 'right'
                    : 'bottom',
                );
                await page.waitForFunction(
                  () =>
                    document.activeElement?.textContent?.trim() ===
                    'My profile',
                );
                await page.keyboard.press('ArrowDown');
                await page.waitForFunction(
                  () =>
                    document.activeElement?.textContent?.trim() ===
                    'Account settings',
                );
              }
              const menu =
                width < 768 ? page.getByRole('dialog') : page.getByRole('menu');
              for (const name of [
                'My profile',
                'Account settings',
                'Log out',
              ]) {
                const role =
                  width >= 768
                    ? 'menuitem'
                    : name === 'Log out'
                      ? 'button'
                      : 'link';
                const icon = await menu
                  .getByRole(role, { name, exact: true })
                  .evaluate((e) => ({
                    first: e.firstElementChild?.tagName.toLowerCase(),
                    width: e.querySelector('svg')?.getBoundingClientRect()
                      .width,
                    height: e.querySelector('svg')?.getBoundingClientRect()
                      .height,
                  }));
                assert.deepEqual(icon, { first: 'svg', width: 16, height: 16 });
              }
              if (
                page.url().endsWith('/discover') ||
                page.url().includes('/movies/')
              ) {
                await page.screenshot({
                  path: path.join(
                    out,
                    `${device}-${page.url().includes('/movies/') ? 'cinematic' : 'standard'}-account-menu.png`,
                  ),
                  animations: 'disabled',
                });
              }
              await page.keyboard.press('Escape');
              await page.waitForFunction(
                (label) =>
                  document.activeElement?.getAttribute('aria-label') === label,
                width < 768 ? 'Open navigation' : 'Open account menu',
              );
              assert.equal(
                await page
                  .getByRole('button', {
                    name: width < 768 ? 'Open navigation' : 'Open account menu',
                    exact: true,
                  })
                  .evaluate((e) => e === document.activeElement),
                true,
              );
            };
            await verifyIdentity();
            const initialReads = identityReads;
            await page.evaluate(() => {
              window.__navigationEvidence = { paths: [], failures: [] };
              const sample = () => {
                const record = window.__navigationEvidence;
                if (record.paths.at(-1) !== location.pathname)
                  record.paths.push(location.pathname);
                if (
                  document.querySelector(
                    'header a[aria-label="Sign in"], nav[aria-label="Film navigation"] a[aria-label="Sign in"]',
                  )
                )
                  record.failures.push('signed-out');
                if (/Checking your session[. ]/.test(document.body.innerText))
                  record.failures.push('session-checking');
                if (
                  document.querySelector(
                    'button[aria-label="Checking account"]',
                  )
                )
                  record.failures.push('account-checking');
              };
              new MutationObserver(sample).observe(document.body, {
                childList: true,
                subtree: true,
                characterData: true,
                attributes: true,
              });
              sample();
            });
            page.on('request', onRequest);
            const visit = async (name, pathName) => {
              if (width < 768) {
                await page
                  .getByRole('button', { name: 'Open navigation' })
                  .click();
                await page
                  .getByRole('navigation', { name: 'Mobile navigation' })
                  .getByRole('link', { name, exact: true })
                  .click();
              } else {
                const area =
                  name === 'Search'
                    ? page.locator('header')
                    : page.getByRole('navigation', { name: 'Main navigation' });
                await area.getByRole('link', { name, exact: true }).click();
              }
              await page.waitForURL(web + pathName, {
                waitUntil: 'domcontentloaded',
                timeout: 45000,
              });
              const headings = {
                Discover: 'Discover your next film.',
                'For You': 'Through your lens.',
                'My Library': 'My Library.',
                Search: 'Find your next film.',
              };
              // URL changes can precede the streamed page commit. Wait for the
              // destination, so an outgoing Header cannot receive the click.
              await page
                .getByRole('heading', { name: headings[name], exact: true })
                .waitFor();
              if (name === 'My Library') {
                // Its route-opening skeleton intentionally shares the heading.
                // Wait for the real local navigation before testing its menu.
                await page
                  .locator('nav[aria-label="Your collections"]')
                  .waitFor({ state: 'attached' });
              }
              await page.evaluate(() =>
                window.scrollTo({
                  top: document.documentElement.scrollHeight,
                  behavior: 'instant',
                }),
              );
              assert.ok(
                Math.abs(
                  await page
                    .locator('header')
                    .evaluate((e) => e.getBoundingClientRect().top),
                ) < 1,
                'Standard Header remains visible at page bottom',
              );
              await page.evaluate(() =>
                window.scrollTo({ top: 0, behavior: 'instant' }),
              );
              await verifyIdentity();
              await page.screenshot({
                path: path.join(
                  out,
                  `${device}-${name.toLowerCase().replaceAll(' ', '-')}.png`,
                ),
                animations: 'disabled',
              });
            };
            await visit('Discover', '/discover');
            await visit('For You', '/for-you');
            await visit('My Library', '/library');
            await visit('Search', '/search');
            assert.equal(
              await page
                .getByRole('navigation', { name: 'Footer navigation' })
                .count(),
              0,
            );
            await visit('Discover', '/discover');
            await page
              .getByRole('link', { name: /Explore / })
              .first()
              .click();
            await page.waitForURL('**/movies/*', {
              waitUntil: 'domcontentloaded',
            });
            await page.locator('main h1').first().waitFor();
            await verifyIdentity();
            // Account routes share the Standard Shell and its short-page layout.
            if (width >= 768) {
              await page
                .getByRole('button', { name: 'Open account menu', exact: true })
                .focus();
              await page.keyboard.press('Enter');
              await page
                .getByRole('menuitem', { name: 'My profile', exact: true })
                .click();
            } else {
              await page
                .getByRole('button', { name: 'Open navigation' })
                .click();
              await page
                .getByRole('dialog')
                .getByRole('link', { name: 'My profile', exact: true })
                .click();
            }
            await page
              .getByRole('heading', { name: 'My profile', exact: true })
              .waitFor();
            await page.evaluate(() =>
              window.scrollTo({
                top: document.documentElement.scrollHeight,
                behavior: 'instant',
              }),
            );
            assert.ok(
              Math.abs(
                await page
                  .locator('header')
                  .evaluate((e) => e.getBoundingClientRect().top),
              ) < 1,
            );
            await page.screenshot({
              path: path.join(out, `${device}-profile-footer.png`),
              animations: 'disabled',
            });
            await verifyIdentity();
            await page
              .getByRole('link', { name: 'Account settings', exact: true })
              .click();
            await page
              .getByRole('heading', { name: 'Account settings', exact: true })
              .waitFor();
            await verifyIdentity();
            if (width >= 1024) {
              // Return through the existing FRAME logo and movie card to test
              // the unchanged cinematic rail's client-navigation exit.
              await page
                .locator('header')
                .getByRole('link', { name: 'FRAME home' })
                .click();
              await page.waitForURL(web + '/#top', {
                waitUntil: 'domcontentloaded',
              });
              await page.locator('.cinema-hero a:visible').first().click();
              await page.waitForURL('**/movies/*', {
                waitUntil: 'domcontentloaded',
              });
              await page
                .getByRole('navigation', { name: 'Film navigation' })
                .waitFor();
              await page
                .getByRole('navigation', { name: 'Film navigation' })
                .getByRole('link', { name: 'Discover', exact: true })
                .click();
              await page.waitForURL(web + '/discover', {
                waitUntil: 'domcontentloaded',
              });
              await verifyIdentity();
            }
            const observations = await page.evaluate(
              () => window.__navigationEvidence,
            );
            assert.ok(
              observations,
              'The initial document and observer survive every transition',
            );
            assert.deepEqual(observations.failures, []);
            assert.equal(
              documents,
              0,
              'Ordinary navigation must not replace the document',
            );
            assert.equal(
              identityReads,
              initialReads,
              'Ordinary navigation must not initialize auth again',
            );
            assert.equal(
              (await context.cookies()).find(
                (cookie) => cookie.name === 'frame_session',
              )?.value,
              user.token,
            );
            evidence.checks.push({
              device,
              normalNavigation: 'PASS',
              additionalIdentityReads: identityReads - initialReads,
              documents,
              observations,
            });
            console.log('PASS normal navigation', device);
          } catch (error) {
            evidence.pages.push({ device, state, failure: error.message });
            console.log('FAILED normal navigation', device, error.message);
          } finally {
            page.off('request', onRequest);
            await context.tracing.stop({
              path: path.join(out, `${device}-navigation.zip`),
            });
          }
        }
        if (phase === 'retry' && state === 'authenticated') {
          await page.emulateMedia({ reducedMotion: 'no-preference' });
          await context.tracing.start({ screenshots: true, snapshots: true });
          const observations = [];
          const initialReads = identityReads;
          const remember = async () => {
            observations.push(
              ...(await page.evaluate(() => window.__frameAccountStates || [])),
            );
            assert.ok(!page.url().includes('/login'));
            assert.equal(
              (await context.cookies()).find((c) => c.name === 'frame_session')
                ?.value,
              user.token,
            );
          };
          try {
            await remember();
            if (width >= 1024) {
              await page
                .getByRole('navigation', { name: 'Film navigation' })
                .getByRole('link', { name: 'My Library', exact: true })
                .click();
              await page.waitForURL('**/library', {
                waitUntil: 'domcontentloaded',
              });
              await page
                .getByRole('heading', { name: 'My Library.', exact: true })
                .waitFor();
              await remember();
            }
            await page
              .getByRole('button', { name: 'Open account menu', exact: true })
              .click();
            await page
              .getByRole('menuitem', { name: 'My profile', exact: true })
              .click();
            await page.waitForURL('**/profile', {
              waitUntil: 'domcontentloaded',
            });
            await page
              .getByRole('heading', { name: 'My profile', exact: true })
              .waitFor();
            await remember();
            await page
              .getByRole('link', { name: 'Account settings', exact: true })
              .click();
            await page.waitForURL('**/settings/account', {
              waitUntil: 'domcontentloaded',
            });
            await page
              .getByRole('heading', { name: 'Account settings', exact: true })
              .waitFor();
            await remember();
            await page
              .getByRole('link', { name: 'My profile', exact: true })
              .click();
            await page.waitForURL('**/profile', {
              waitUntil: 'domcontentloaded',
            });
            await page
              .getByRole('heading', { name: 'My profile', exact: true })
              .waitFor();
            await remember();
            assert.ok(!observations.some((e) => e.state === 'signed-out'));
            assert.ok(observations.some((e) => e.state === 'authenticated:AM'));
            assert.equal(
              identityReads,
              initialReads,
              'Root auth state survives client navigation without reinitializing',
            );
            evidence.checks.push({
              device,
              identityContinuity: 'PASS',
              additionalIdentityReads: identityReads - initialReads,
              observations,
            });
            console.log('PASS continuity retry', device);
          } catch (error) {
            evidence.pages.push({ device, state, failure: error.message });
            console.log('FAILED continuity retry', device, error.message);
          } finally {
            await context.tracing.stop({
              path: path.join(out, `${device}-continuity.zip`),
            });
          }
        }
        if (
          phase === 'corrections' &&
          state === 'authenticated' &&
          width !== 1023 &&
          width !== 1024
        ) {
          await context.tracing.start({ screenshots: true, snapshots: true });
          const observations = [];
          const remember = async () => {
            observations.push(
              ...(await page.evaluate(() => window.__frameAccountStates || [])),
            );
            assert.ok(!(await page.url()).includes('/login'));
            assert.equal(
              (await context.cookies()).find((c) => c.name === 'frame_session')
                ?.value,
              user.token,
              'Session cookie preserved',
            );
          };
          try {
            await remember();
            await page
              .getByRole('link', { name: 'Discover films', exact: true })
              .click();
            await page.waitForURL('**/discover');
            await page.waitForLoadState('networkidle');
            await remember();
            await page.goto(web + '/movies/27205', {
              waitUntil: 'networkidle',
              timeout: 45000,
            });
            await remember();
            if (width >= 1024) {
              await page
                .getByRole('navigation', { name: 'Film navigation' })
                .getByRole('link', { name: 'My Library', exact: true })
                .click();
              await page.waitForURL('**/library');
              await page.waitForLoadState('networkidle');
              await remember();
            }
            await page.goto(web + '/profile', {
              waitUntil: 'networkidle',
              timeout: 45000,
            });
            await page
              .getByRole('heading', { name: 'My profile', exact: true })
              .waitFor();
            await remember();
            await page
              .getByRole('link', { name: 'Account settings', exact: true })
              .click();
            await page.waitForURL('**/settings/account');
            await page
              .getByRole('heading', { name: 'Account settings', exact: true })
              .waitFor();
            await remember();
            await page
              .getByRole('link', { name: 'My profile', exact: true })
              .click();
            await page
              .getByRole('heading', { name: 'My profile', exact: true })
              .waitFor();
            await remember();
            assert.ok(
              !observations.some((e) => e.state === 'signed-out'),
              'No false signed-out account state',
            );
            assert.ok(observations.some((e) => e.state === 'authenticated:AM'));
            evidence.checks.push({
              device,
              identityContinuity: 'PASS',
              observations,
            });
            console.log('PASS continuity', device);
          } catch (error) {
            evidence.pages.push({ device, state, failure: error.message });
            console.log('FAILED continuity', device, error.message);
          } finally {
            await context.tracing.stop({
              path: path.join(out, `${device}-continuity.zip`),
            });
          }
        }
        if (phase === 'interactions') {
          await context.tracing.start({ screenshots: true, snapshots: true });
          try {
            holdIdentity = true;
            await page.goto(web + '/profile', {
              waitUntil: 'domcontentloaded',
              timeout: 45000,
            });
            await Promise.race([
              identitySeen,
              new Promise((_, reject) => {
                const timer = setTimeout(
                  () => reject(new Error('Identity request not observed')),
                  10000,
                );
                timer.unref();
              }),
            ]);
            await page.screenshot({
              path: path.join(out, `${device}-identity-pending.png`),
              fullPage: true,
              animations: 'disabled',
            });
            releaseIdentity();
            holdIdentity = false;
            await page
              .getByRole('heading', { name: 'My profile', exact: true })
              .waitFor();
            assert.equal(
              await page
                .getByRole('link', { name: 'FRAME home', exact: true })
                .first()
                .getAttribute('href'),
              '/#discover',
            );
            await page
              .getByRole('button', { name: 'Edit', exact: true })
              .first()
              .click();
            await page.getByRole('textbox').first().waitFor();
            await page.screenshot({
              path: path.join(out, `${device}-identity-editor.png`),
              fullPage: true,
              animations: 'disabled',
            });
            await page
              .getByRole('button', { name: 'Cancel', exact: true })
              .click();
            const account = page.getByRole('button', {
              name: 'Open account menu',
              exact: true,
            });
            if (await account.isVisible()) {
              await account.focus();
              await page.keyboard.press('Enter');
              await page
                .getByRole('menuitem', { name: 'My profile' })
                .waitFor();
              await page.screenshot({
                path: path.join(out, `${device}-account-menu.png`),
                animations: 'disabled',
              });
              await page.keyboard.press('Escape');
              assert.equal(
                await account.evaluate((e) => e === document.activeElement),
                true,
              );
            }
            await page.goto(web + '/movies/27205', {
              waitUntil: 'networkidle',
              timeout: 45000,
            });
            const rail = page.getByRole('navigation', {
              name: 'Film navigation',
            });
            const railLink = rail.getByRole('link', {
              name: 'For You',
              exact: true,
            });
            if (await railLink.isVisible()) await railLink.click();
            else {
              const mainLink = page
                .getByRole('navigation', {
                  name: 'Main navigation',
                  exact: true,
                })
                .getByRole('link', { name: 'For You', exact: true });
              if (await mainLink.isVisible()) await mainLink.click();
              else {
                await page
                  .getByRole('button', { name: 'Open navigation' })
                  .click();
                await page
                  .getByRole('dialog')
                  .getByRole('link', { name: 'For You', exact: true })
                  .click();
              }
            }
            await page.waitForURL('**/for-you');
            await page
              .getByRole('heading', { name: /Through your lens/ })
              .waitFor();
            await page.waitForLoadState('networkidle');
            await page.screenshot({
              path: path.join(out, `${device}-movie-to-for-you.png`),
              fullPage: true,
              animations: 'disabled',
            });
            await page.goto(web + '/profile', {
              waitUntil: 'networkidle',
              timeout: 45000,
            });
            await page
              .getByRole('link', { name: 'Account settings', exact: true })
              .click();
            await page.waitForURL('**/settings/account');
            await page.screenshot({
              path: path.join(out, `${device}-profile-to-settings.png`),
              fullPage: true,
              animations: 'disabled',
            });
            await page.goto(web + '/community/moderation', {
              waitUntil: 'domcontentloaded',
              timeout: 45000,
            });
            await page
              .getByText('Access requires a verified administrator account.')
              .waitFor({ timeout: 15000 });
            await page.screenshot({
              path: path.join(out, `${device}-moderation-member.png`),
              fullPage: true,
              animations: 'disabled',
            });
            process.env.FRAME_COMMUNITY_ADMIN_USER_IDS = user.user.id;
            await page.reload({
              waitUntil: 'domcontentloaded',
              timeout: 45000,
            });
            await page
              .getByRole('group', { name: 'Moderation queues' })
              .waitFor();
            await page.getByText('Nothing to review here.').waitFor();
            await page.screenshot({
              path: path.join(out, `${device}-moderation-administrator.png`),
              fullPage: true,
              animations: 'disabled',
            });
            delete process.env.FRAME_COMMUNITY_ADMIN_USER_IDS;
            await page.goto(web + '/library', {
              waitUntil: 'networkidle',
              timeout: 45000,
            });
            assert.equal(
              await page.getByRole('heading', { level: 1 }).innerText(),
              'My Library.',
            );
            await page.screenshot({
              path: path.join(out, `${device}-authenticated-library.png`),
              fullPage: true,
              animations: 'disabled',
            });
            await context.clearCookies();
            await page.reload({ waitUntil: 'networkidle', timeout: 45000 });
            await page.screenshot({
              path: path.join(out, `${device}-anonymous-library.png`),
              fullPage: true,
              animations: 'disabled',
            });
            evidence.checks.push(
              `${device}: normal-motion client transitions, pending identity, editor, account-menu keyboard and moderation roles`,
            );
            console.log('PASS interactions', device);
          } catch (error) {
            evidence.pages.push({ device, state, failure: error.message });
            console.log('FAILED interactions', device, error.message);
          } finally {
            releaseIdentity();
            delete process.env.FRAME_COMMUNITY_ADMIN_USER_IDS;
            await context.tracing.stop({
              path: path.join(out, `${device}-transitions.zip`),
            });
          }
        }
        if (phase === 'targeted') {
          try {
            await page.goto(web + '/', {
              waitUntil: 'domcontentloaded',
              timeout: 45000,
            });
            await page.locator('main h1').first().waitFor();
            await page.addStyleTag({
              content: 'nextjs-portal { visibility: hidden !important; }',
            });
            if (state === 'anonymous') {
              await page
                .locator('header a[aria-label="Sign in"]')
                .waitFor({ state: 'attached' });
              if (width < 768)
                await page
                  .getByRole('button', { name: 'Open navigation' })
                  .click();
              const nav = page.getByRole('navigation', {
                name: width < 768 ? 'Mobile navigation' : 'Main navigation',
              });
              const library = nav.getByRole('link', {
                name: 'My Library',
                exact: true,
              });
              assert.equal(
                await library.getAttribute('href'),
                '/login?next=%2Flibrary',
              );
              assert.equal(await library.getAttribute('data-locked'), 'true');
              assert.equal(
                await library.getAttribute('aria-description'),
                'Sign in to access your personal library.',
              );
              if (width >= 768) {
                await library.focus();
                await page.getByRole('tooltip').waitFor();
                assert.equal(
                  await page.getByRole('tooltip').innerText(),
                  'Sign in to access your personal library.',
                );
              }
              await page.screenshot({
                path: path.join(out, `${device}-guest-standard-library.png`),
              });
              if (width < 768) await library.tap();
              else await page.keyboard.press('Enter');
              await page.waitForURL(web + '/login?next=%2Flibrary');
              assert.equal(
                new URL(page.url()).searchParams.get('next'),
                '/library',
              );
              await page.goto(web + '/movies/27205', {
                waitUntil: 'domcontentloaded',
                timeout: 45000,
              });
              await page.locator('main h1').first().waitFor();
              await page.addStyleTag({
                content: 'nextjs-portal { visibility: hidden !important; }',
              });
              if (width >= 1024) {
                const railLibrary = page
                  .getByRole('navigation', { name: 'Film navigation' })
                  .getByRole('link', { name: 'My Library', exact: true });
                assert.equal(
                  await railLibrary.getAttribute('data-locked'),
                  'true',
                );
                await railLibrary.hover();
                await page.getByRole('tooltip').waitFor();
                assert.equal(
                  await page.getByRole('tooltip').innerText(),
                  'Sign in to access your personal library.',
                );
                await page.screenshot({
                  path: path.join(out, `${device}-guest-cinematic-library.png`),
                });
                await railLibrary.click();
              } else if (width < 768) {
                await page
                  .getByRole('button', { name: 'Open navigation' })
                  .click();
                const mobileLibrary = page
                  .getByRole('navigation', { name: 'Mobile navigation' })
                  .getByRole('link', { name: 'My Library', exact: true });
                await page.screenshot({
                  path: path.join(out, `${device}-guest-cinematic-library.png`),
                });
                await mobileLibrary.tap();
              } else {
                const tabletLibrary = page
                  .getByRole('navigation', { name: 'Main navigation' })
                  .getByRole('link', { name: 'My Library', exact: true });
                await page.screenshot({
                  path: path.join(out, `${device}-guest-cinematic-library.png`),
                });
                await tabletLibrary.click();
              }
              await page.waitForURL(web + '/login?next=%2Flibrary');
              evidence.checks.push({
                device,
                guestLibrary: 'PASS',
                tooltip: 'Sign in to access your personal library.',
                keyboardOrTouch: width < 768 ? 'touch' : 'keyboard',
                next: '/library',
              });
            } else {
              if (width < 768) {
                await page
                  .getByRole('button', { name: 'Open navigation' })
                  .click();
                await page
                  .getByRole('dialog')
                  .getByText('Alex Morgan', { exact: true })
                  .waitFor();
                await page.keyboard.press('Escape');
              } else
                await page
                  .getByRole('button', {
                    name: 'Open account menu',
                    exact: true,
                  })
                  .waitFor();
              const reads = identityReads;
              let documents = 0;
              page.on('request', (request) => {
                if (
                  request.isNavigationRequest() &&
                  request.frame() === page.mainFrame()
                )
                  documents++;
              });
              await page.evaluate(() => {
                window.__targetedDocument = true;
              });
              const film = page
                .locator('main a[href^="/movies/"]:visible')
                .last();
              await film.scrollIntoViewIfNeeded();
              const savedScroll = await page.evaluate(() => scrollY);
              assert.ok(savedScroll > 100);
              await film.click();
              await page.waitForURL('**/movies/*');
              await page.locator('main h1').first().waitFor();
              await page.goBack({ waitUntil: 'domcontentloaded' });
              await page.waitForURL(web + '/');
              await page.waitForFunction(
                (saved) => Math.abs(scrollY - saved) < 3,
                savedScroll,
              );
              await page.goForward({ waitUntil: 'domcontentloaded' });
              await page.waitForURL('**/movies/*');
              await page.locator('main h1').first().waitFor();
              const homeLink =
                width >= 1024
                  ? page
                      .getByRole('navigation', { name: 'Film navigation' })
                      .getByRole('link', { name: 'Home', exact: true })
                  : page
                      .locator('header')
                      .getByRole('link', { name: 'FRAME home' });
              await homeLink.click();
              await page.waitForURL(web + '/#top');
              await page.locator('main h1').first().waitFor();
              await page.waitForFunction(() => scrollY < 1);
              await page.locator('.cinema-hero a:visible').first().click();
              await page.waitForURL('**/movies/*');
              await page.locator('main h1').first().waitFor();
              await page
                .locator('header')
                .getByRole('link', { name: 'FRAME home' })
                .click();
              await page.waitForURL(web + '/#top');
              await page.locator('main h1').first().waitFor();
              await page.waitForFunction(() => scrollY < 1);
              assert.equal(
                await page.evaluate(() => window.__targetedDocument),
                true,
              );
              assert.equal(documents, 0);
              assert.equal(identityReads, reads);
              await page.screenshot({
                path: path.join(out, `${device}-explicit-home-top.png`),
              });
              evidence.checks.push({
                device,
                explicitHomeAndLogo: 'PASS',
                backForwardRestoredScroll: savedScroll,
                additionalIdentityReads: identityReads - reads,
                documents,
              });
            }
            console.log('PASS targeted', device, state);
          } catch (error) {
            evidence.pages.push({ device, state, failure: error.message });
            console.log('FAILED targeted', device, state, error.message);
          }
        }
        if (phase === 'buttons') {
          await require('./semantic-buttons.cjs').capture({
            page,
            device,
            width,
            state,
            out,
            evidence,
            userId: user.user.id,
            filter: selectedPage?.split(','),
          });
        }
        await context.close();
      }
    }
    evidence.checks.push(
      'Isolated signed-in and signed-out contexts; no Owner sessions used',
    );
    if (['before', 'after'].includes(phase))
      evidence.checks.push(
        'Popular Films retained',
        'Mobile Escape focus restoration',
      );
  } finally {
    const closed = await Promise.allSettled([browser?.close(), app?.close()]);
    assert.match(schema, /^frame_test_[a-f0-9]{32}$/);
    await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await pool.end();
    evidence.cleaned = closed.every((result) => result.status === 'fulfilled');
    fs.writeFileSync(
      path.join(out, 'evidence.json'),
      JSON.stringify(evidence, null, 2),
    );
    assert.equal(evidence.cleaned, true, 'Browser/API cleanup failed');
  }
  assert.equal(
    evidence.pages.filter((page) => page.failure || page.errors?.length).length,
    0,
    'Audit failures are retained in evidence.json',
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
