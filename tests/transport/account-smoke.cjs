// Real routes and real API; only synthetic accounts in a verified disposable schema.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { createServer } = require('node:net');
const { createRequire } = require('node:module');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, expect } = require('@playwright/test');
const { Pool } = require('../../apps/api/node_modules/pg');
const {
  localEnvironment,
  testTarget,
} = require('../../apps/api/scripts/database.cjs');
const { containerIssues } = require('./a31-auth-smoke.cjs');
const root = path.resolve(__dirname, '../..');
const origin = 'http://127.0.0.1:3140',
  apiOrigin = 'http://127.0.0.1:3141';
const evidence = path.join(
  root,
  process.env.FRAME_AUTH_HARDENING === 'true'
    ? 'tmp/stage-6.8/browser'
    : 'tmp/stage-6.7-e',
);
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/al8AAAAASUVORK5CYII=',
  'base64',
);
let stage = 'preflight';
async function portFree(port) {
  await new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => server.close(resolve));
  });
}
async function main() {
  await portFree(3140);
  await portFree(3141);
  const inspected = spawnSync(
    'docker',
    ['inspect', 'frame-local-database-test-1'],
    { encoding: 'utf8' },
  );
  if (
    inspected.status !== 0 ||
    containerIssues(JSON.parse(inspected.stdout)[0]).length
  )
    throw new Error('Disposable container verification failed');
  localEnvironment();
  const target = testTarget(
    process.env.TEST_DATABASE_URL,
    process.env.TEST_DATABASE_URL,
  );
  const pool = new Pool({ connectionString: target.href });
  const schema = `frame_account_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(target);
  url.searchParams.set('schema', schema);
  let browserPage;
  let created = false,
    app,
    browser,
    web;
  fs.mkdirSync(evidence, { recursive: true });
  const metrics = [],
    checks = [];
  try {
    stage = 'isolated migration';
    assert.equal(
      (await pool.query('SELECT current_database() AS db')).rows[0].db,
      'frame_test',
    );
    await pool.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    const env = {
      ...process.env,
      DATABASE_URL: url.href,
      NODE_ENV: 'development',
      FRAME_WEB_ORIGIN: origin,
      FRAME_AUTH_COOKIE_MODE: 'local',
      FRAME_LOCAL_API_PROXY: 'true',
      FRAME_API_ORIGIN: apiOrigin,
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
    };
    const migration = spawnSync(
      process.execPath,
      [
        require.resolve('../../apps/api/node_modules/prisma/build/index.js'),
        'migrate',
        'deploy',
      ],
      {
        cwd: path.join(root, 'apps/api'),
        env,
        encoding: 'utf8',
        timeout: 30000,
      },
    );
    assert.equal(migration.status, 0, 'isolated migration');
    Object.assign(process.env, env);
    const { createApp } = require('../../apps/api/dist/main');
    app = await createApp();
    await app.listen(3141, '127.0.0.1');
    stage = 'web startup';
    web = spawn(
      process.execPath,
      [
        require.resolve('../../apps/web/node_modules/next/dist/bin/next'),
        'start',
        '--hostname',
        '127.0.0.1',
        '--port',
        '3140',
        '--experimental-next-config-strip-types',
      ],
      {
        cwd: path.join(root, 'apps/web'),
        env: { ...env, NODE_ENV: 'production' },
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let startup = '';
    for (const stream of [web.stdout, web.stderr])
      stream.on('data', (chunk) => {
        startup = (startup + String(chunk)).slice(-3000);
      });
    let ready = false;
    for (let n = 0; n < 120; n++) {
      if (web.exitCode !== null) {
        console.error(
          'Next startup: ' +
            startup.replace(/https?:\/\/[^\s]+/g, '[origin]').slice(-1800),
        );
        throw new Error('Web exited');
      }
      try {
        if (
          (
            await fetch(origin + '/profile', {
              signal: AbortSignal.timeout(1500),
            })
          ).ok
        ) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    assert.ok(
      ready,
      /lock/i.test(startup) ? 'Development lock unavailable' : 'Web readiness',
    );
    stage = 'Chromium launch';
    browser = await chromium.launch({
      headless: process.env.FRAME_AUTH_HEADED !== 'true',
      ...(process.env.FRAME_AUTH_HARDENING === 'true'
        ? { ignoreDefaultArgs: ['--disable-back-forward-cache'] }
        : {}),
      executablePath:
        process.env.FRAME_CHROMIUM_EXECUTABLE ||
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
    });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    browserPage = page;
    page.setDefaultTimeout(15000);
    const webRequire = createRequire(path.join(root, 'apps/web/package.json'));
    const lintRequire = createRequire(webRequire.resolve('eslint-config-next'));
    const a11yRequire = createRequire(
      lintRequire.resolve('eslint-plugin-jsx-a11y'),
    );
    const axePath = a11yRequire.resolve('axe-core');
    async function axe(label) {
      await page.addScriptTag({ path: axePath });
      const violations = await page.evaluate(async () =>
        (
          await window.axe.run(document.body, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
          })
        ).violations.map((v) => ({
          id: v.id,
          impact: v.impact,
          nodes: v.nodes.map((n) => n.target),
        })),
      );
      fs.writeFileSync(
        path.join(evidence, label + '-axe.json'),
        JSON.stringify(violations, null, 2),
      );
      assert.equal(violations.length, 0, label + ' axe');
      checks.push(label + ' accessibility');
    }
    async function snapshot(label) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: path.join(evidence, label + '.png'),
        fullPage:
          !label.startsWith('password-') && label !== 'mobile-navigation',
      });
      const measured = await page.evaluate(() => ({
        width: innerWidth,
        height: innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        main: document.querySelector('main').getBoundingClientRect().toJSON(),
        avatar: document
          .querySelector('aside [data-photo]')
          ?.getBoundingClientRect()
          .toJSON(),
        canvasCount: document.querySelectorAll('canvas').length,
      }));
      assert.ok(
        measured.scrollWidth <= measured.width,
        label + ' horizontal overflow',
      );
      assert.ok(measured.canvasCount <= 1, 'at most one atmosphere canvas');
      if (
        await page.evaluate(
          () => matchMedia('(prefers-reduced-motion: reduce)').matches,
        )
      )
        assert.equal(measured.canvasCount, 0, 'reduced motion uses static');
      metrics.push({ label, ...measured });
    }
    async function post(pathname, body) {
      return page.evaluate(
        async ({ pathname, body }) => {
          const r = await fetch(pathname, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Frame-Client': 'web',
            },
            body: JSON.stringify(body),
          });
          return r.status;
        },
        { pathname, body },
      );
    }
    stage = 'protected route';
    await page.goto(origin + '/profile');
    await expect(page).toHaveURL(origin + '/login');
    checks.push('unauthenticated route protection');
    stage = 'disposable registration';
    const account = {
      email: 'alex.morgan@example.test',
      password: 'disposable original password',
      displayName: 'Alex Morgan',
    };
    await page.goto(origin + '/register');
    await page
      .getByRole('textbox', { name: 'Display name', exact: true })
      .fill(account.displayName);
    await page
      .getByRole('textbox', { name: 'Email address', exact: true })
      .fill(account.email);
    await page
      .locator('[data-scene="register"] input[name="password"]')
      .fill(account.password);
    const registered = page.waitForResponse(
      (r) => r.url() === origin + '/api/v1/auth/register',
    );
    await page
      .getByRole('button', { name: 'Create account', exact: false })
      .click();
    assert.equal((await registered).status(), 201);
    await expect(page).toHaveURL(origin + '/');
    await page.getByRole('button', { name: 'Open account menu' }).click();
    await page.getByRole('menuitem', { name: 'Log out' }).click();
    await expect(
      page.getByRole('link', { name: 'Sign in', exact: true }).first(),
    ).toBeVisible();
    await page.goto(origin + '/login');
    await page
      .getByRole('textbox', { name: 'Email address', exact: true })
      .fill(account.email);
    await page
      .locator('[data-scene="login"] input[name="password"]')
      .fill(account.password);
    const loggedIn = page.waitForResponse(
      (r) => r.url() === origin + '/api/v1/auth/login',
    );
    await page.getByRole('button', { name: 'Sign in', exact: false }).click();
    assert.equal((await loggedIn).status(), 200);
    await expect(page).toHaveURL(origin + '/');
    checks.push(
      'real registration, logout and password login forms, Header and navigation',
    );
    if (process.env.FRAME_ACCOUNT_PERFORMANCE === 'true') {
      stage = 'production Aurora/static comparison';
      await require('../visual/account-performance.cjs')({
        browser,
        context,
        origin,
        evidence,
      });
      if (process.env.FRAME_ACCOUNT_PERFORMANCE_ONLY === 'true') return;
    }
    await page.goto(origin + '/profile');
    await expect(
      page.getByRole('heading', { name: 'My profile', exact: true }),
    ).toBeVisible();
    stage = 'real profile edit';
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Display name', exact: true })
      .fill('  Alex Morgan Updated  ');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: 'display name has been updated' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Alex Morgan Updated', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Open account menu' }).click();
    await expect(page.getByRole('menu')).toContainText('Alex Morgan Updated');
    await page.keyboard.press('Escape');
    await expect(
      page.getByRole('button', { name: 'Open account menu' }),
    ).toBeFocused();
    checks.push('real PATCH and Header identity synchronization');
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Display name', exact: true })
      .fill('Alex Morgan');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(
      page.getByRole('heading', { name: 'Alex Morgan', exact: true }),
    ).toBeVisible();
    stage = 'profile validation and recoverable failure';
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Display name', exact: true })
      .fill(' ');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.locator('main').getByRole('alert')).toContainText(
      'between 1 and 100',
    );
    await snapshot('profile-validation');
    await page
      .getByRole('textbox', { name: 'Display name', exact: true })
      .fill('Alex Morgan Draft');
    await page.route(origin + '/api/v1/me', (route) =>
      route.request().method() === 'PATCH'
        ? route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: '{}',
          })
        : route.continue(),
    );
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.locator('main').getByRole('alert')).toContainText(
      'entries are still here',
    );
    await expect(
      page.getByRole('textbox', { name: 'Display name', exact: true }),
    ).toHaveValue('Alex Morgan Draft');
    await expect(
      page.getByRole('textbox', { name: 'Display name', exact: true }),
    ).toHaveAttribute('aria-invalid', 'false');
    await snapshot('profile-save-unavailable');
    await page.unroute(origin + '/api/v1/me');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    checks.push(
      'local name validation and explicitly mocked PATCH outage retain draft',
    );
    stage = 'responsive profile';
    for (const viewport of [
      { width: 1920, height: 1080 },
      { width: 1366, height: 768 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 320, height: 568 },
    ]) {
      await page.setViewportSize(viewport);
      await snapshot(`profile-${viewport.width}`);
      await page.getByRole('button', { name: 'Edit', exact: true }).click();
      await expect(
        page.getByRole('textbox', { name: 'Display name', exact: true }),
      ).toBeFocused();
      await snapshot(`profile-edit-${viewport.width}`);
      if (viewport.width === 1366 || viewport.width === 390)
        await axe('profile-edit-' + viewport.width);
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(
        page.getByRole('button', { name: 'Edit', exact: true }),
      ).toBeFocused();
    }
    stage = 'mobile navigation';
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await expect(page.getByRole('dialog')).toContainText('Account settings');
    await expect(
      page.getByRole('dialog').getByRole('link', { name: 'My profile' }),
    ).toBeVisible();
    await snapshot('mobile-navigation');
    await page.keyboard.press('Escape');
    await expect(
      page.getByRole('button', { name: 'Open navigation' }),
    ).toBeFocused();
    checks.push('production mobile navigation entry points');
    stage = 'account and dialog keyboard';
    await page.setViewportSize({ width: 1366, height: 768 });
    await page
      .getByRole('navigation', { name: 'Personal navigation' })
      .getByRole('link', { name: 'Account settings' })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Account settings', exact: true }),
    ).toBeVisible();
    await snapshot('account-1366');
    await axe('account-1366');
    await page
      .getByRole('button', { name: 'Change password', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveAccessibleName(
      'Change password',
    );
    await expect(
      page.getByRole('heading', { name: 'Change password', exact: true }),
    ).toBeFocused();
    await snapshot('password-dialog-1366');
    await axe('password-dialog-1366');
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      assert.ok(
        await page
          .getByRole('dialog')
          .evaluate((el) => el.contains(document.activeElement)),
        'dialog focus trap',
      );
    }
    await page.keyboard.press('Escape');
    await expect(
      page.getByRole('button', { name: 'Change password', exact: true }),
    ).toBeFocused();
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 320, height: 568 },
    ]) {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page
        .getByRole('button', { name: 'Change password', exact: true })
        .click();
      await snapshot('password-dialog-' + viewport.width);
      await axe('password-dialog-' + viewport.width);
      const dialog = page.getByRole('dialog');
      assert.ok(
        await dialog.evaluate((el) => el.scrollHeight >= el.clientHeight),
      );
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    }
    checks.push(
      'desktop/tablet/mobile, dialog focus trap/restoration, reduced motion and static fallback',
    );
    stage = 'real password errors and success';
    const previousSession = await browser.newContext({
      storageState: await context.storageState(),
    });
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page
      .getByRole('button', { name: 'Change password', exact: true })
      .click();
    const replacement = 'disposable replacement password';
    await page
      .getByLabel('Current password', { exact: true })
      .fill('incorrect password');
    await page.getByLabel('New password', { exact: true }).fill(replacement);
    await page
      .getByLabel('Confirm new password', { exact: true })
      .fill(replacement);
    await page
      .getByRole('button', { name: 'Update password & sign out', exact: true })
      .click();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
      'current password is incorrect',
    );
    await expect(page).toHaveURL(origin + '/settings/account');
    await snapshot('password-recoverable-error');
    await page
      .getByLabel('Current password', { exact: true })
      .fill(account.password);
    let logoutRequests = 0;
    page.on('request', (request) => {
      if (request.url().endsWith('/api/v1/auth/logout')) logoutRequests++;
    });
    await page
      .getByRole('button', { name: 'Update password & sign out', exact: true })
      .click();
    await expect(page).toHaveURL(origin + '/login');
    assert.equal(logoutRequests, 0);
    assert.equal(
      (await context.cookies()).filter((c) => c.name === 'frame_session')
        .length,
      0,
    );
    assert.equal(
      (await previousSession.request.get(origin + '/api/v1/me')).status(),
      401,
    );
    await previousSession.close();
    assert.equal(
      await post('/api/v1/auth/login', {
        email: account.email,
        password: account.password,
      }),
      401,
    );
    await page
      .getByRole('textbox', { name: 'Email address', exact: true })
      .fill(account.email);
    await page
      .locator('[data-scene="login"] input[name="password"]')
      .fill(replacement);
    const relogged = page.waitForResponse(
      (r) => r.url() === origin + '/api/v1/auth/login',
    );
    await page.getByRole('button', { name: 'Sign in', exact: false }).click();
    assert.equal((await relogged).status(), 200);
    await expect(page).toHaveURL(origin + '/');
    await page.goto(origin + '/settings/account');
    await expect(
      page.getByRole('heading', { name: 'Account settings', exact: true }),
    ).toBeVisible();
    checks.push(
      'real recoverable wrong password, password update, cookie removal, no redundant logout, old/new password verification',
    );
    stage = 'Google photo CSP and fallback';
    const {
      IdentityService,
    } = require('../../apps/api/dist/auth/identity.service');
    const {
      DatabaseService,
    } = require('../../apps/api/dist/database/database.service');
    const photo = 'https://lh3.googleusercontent.com/a-/synthetic=s96-c';
    const google = await app.get(IdentityService).authenticateGoogle({
      subject: 'synthetic-browser-avatar',
      email: 'synthetic-google@example.com',
      emailVerified: true,
      displayName: 'Google Viewer',
      picture: photo,
    });
    await context.addCookies([
      {
        name: 'frame_session',
        value: google.token,
        url: origin,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await context.route('https://lh3.googleusercontent.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: png }),
    );
    let referrer;
    page.on('request', (request) => {
      if (request.url() === photo) referrer = request.headers().referer;
    });
    const response = await page.goto(origin + '/profile');
    assert.match(
      response.headers()['content-security-policy'],
      /img-src 'self' data: https:\/\/image.tmdb.org https:\/\/lh3.googleusercontent.com https:\/\/lh4.googleusercontent.com/,
    );
    await expect(page.locator('aside img')).toBeVisible();
    assert.equal(referrer, undefined);
    assert.ok(
      await page.locator('aside img').evaluate((el) => el.naturalWidth > 0),
    );
    await snapshot('google-photo-1366');
    await context.unroute('https://lh3.googleusercontent.com/**');
    let escaped = 0;
    await context.route('https://evil.example/**', (route) => {
      escaped++;
      return route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: png,
      });
    });
    await context.route('https://lh3.googleusercontent.com/**', (route) =>
      route.fulfill({
        status: 302,
        headers: { location: 'https://evil.example/private' },
      }),
    );
    await page.reload();
    await expect(page.locator('aside [data-photo="false"]')).toContainText(
      'GV',
    );
    assert.equal(escaped, 0);
    await page.goto(origin + '/settings/account');
    await expect(
      page.getByText('No FRAME password is set.', { exact: false }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Change password', exact: true }),
    ).toHaveCount(0);
    await snapshot('google-account-fallback');
    checks.push(
      'exact CSP, no-referrer photo, off-host redirect blocked, Google-only capability',
    );
    assert.equal(await app.get(DatabaseService).client.user.count(), 2);
    if (process.env.FRAME_AUTH_HARDENING === 'true') {
      stage = 'authentication ordering and browser lifecycle';
      checks.push(
        ...(await require('./auth-hardening.cjs')({
          browser,
          origin,
          app,
          evidence,
        })),
      );
      assert.equal(
        await app.get(DatabaseService).client.user.count(),
        2,
        'hardening fixture users cleaned',
      );
    }
    fs.writeFileSync(
      path.join(evidence, 'report.json'),
      JSON.stringify(
        { checks, metrics, database: 'frame_test', isolated: true },
        null,
        2,
      ),
    );
    console.log(
      `PASS: ${checks.length} browser acceptance groups; ${metrics.length} screenshots; isolated frame_test.`,
    );
  } catch (error) {
    console.error(
      'Browser diagnostic: ' +
        JSON.stringify({
          stage,
          message: String(error.message).split('\n')[0],
          alerts: browserPage
            ? await browserPage
                .getByRole('alert')
                .allTextContents()
                .catch(() => [])
            : [],
        }),
    );
    if (browserPage)
      await browserPage
        .screenshot({ path: path.join(evidence, 'failure.png') })
        .catch(() => {});
    throw error;
  } finally {
    await browser?.close();
    if (web?.pid && web.exitCode === null)
      spawnSync('taskkill', ['/PID', String(web.pid), '/T', '/F'], {
        stdio: 'ignore',
      });
    try {
      await app?.close();
    } finally {
      try {
        if (created) await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
      } finally {
        await pool.end();
      }
    }
    console.log('Disposable schema and owned server cleanup completed.');
  }
}
main().catch((error) => {
  console.error(`Account smoke failed at ${stage}: ${error.name ?? 'Error'}.`);
  process.exitCode = 1;
});
