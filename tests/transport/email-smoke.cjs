// Real production routes, real Mailpit and disposable PostgreSQL. No OAuth account access.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { createServer } = require('node:net');
const { createRequire } = require('node:module');
const { chromium, expect } = require('@playwright/test');
const { Pool } = require('../../apps/api/node_modules/pg');
const {
  localEnvironment,
  testTarget,
} = require('../../apps/api/scripts/database.cjs');
const root = path.resolve(__dirname, '../..'),
  origin = 'http://127.0.0.1:3150',
  apiOrigin = 'http://127.0.0.1:3151',
  mailOrigin = 'http://127.0.0.1:8025';
const evidence = path.join(root, 'tmp/stage-6.9/browser');
let stage = 'preflight';
const observedHttp = [];
async function free(port) {
  await new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(port, '127.0.0.1', () => s.close(resolve));
  });
}
async function main() {
  await free(3150);
  await free(3151);
  assert.ok(
    (await fetch(mailOrigin + '/api/v1/info')).ok,
    'local Mailpit readiness',
  );
  localEnvironment();
  const target = testTarget(
      process.env.TEST_DATABASE_URL,
      process.env.TEST_DATABASE_URL,
    ),
    pool = new Pool({ connectionString: target.href });
  const schema = 'frame_email_browser_' + randomUUID().replaceAll('-', ''),
    url = new URL(target);
  url.searchParams.set('schema', schema);
  let app,
    web,
    browser,
    created = false;
  const ids = [],
    checks = [],
    axeResults = [];
  fs.mkdirSync(evidence, { recursive: true });
  const email = 'owner-' + randomUUID() + '@example.test',
    password = 'synthetic original password',
    chosen = 'synthetic mailbox owner password',
    replacement = 'synthetic recovered password';
  try {
    assert.equal(
      (await pool.query('select current_database() db')).rows[0].db,
      'frame_test',
    );
    await pool.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    const env = {
      ...process.env,
      DATABASE_URL: url.href,
      NODE_ENV: 'test',
      FRAME_WEB_ORIGIN: origin,
      FRAME_AUTH_COOKIE_MODE: 'local',
      FRAME_LOCAL_API_PROXY: 'true',
      FRAME_API_ORIGIN: apiOrigin,
      FRAME_EMAIL_DELIVERY: 'mailpit',
      FRAME_MAILPIT_ORIGIN: mailOrigin,
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
    };
    const migrated = spawnSync(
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
    assert.equal(migrated.status, 0, 'disposable migration deployment');
    Object.assign(process.env, env);
    const { createApp } = require('../../apps/api/dist/main');
    const {
      DatabaseService,
    } = require('../../apps/api/dist/database/database.service');
    const { AuthService } = require('../../apps/api/dist/auth/auth.service');
    const {
      EmailDelivery,
    } = require('../../apps/api/dist/auth/email-delivery.service');
    app = await createApp();
    const databaseService = app.get(DatabaseService);
    databaseService.client = databaseService.client.$extends({
      query: {
        $allModels: {
          $allOperations: async ({ operation, model, args, query }) => {
            try {
              return await query(args);
            } catch (error) {
              const message = error instanceof Error ? error.message : '';
              const code =
                typeof error.code === 'string' && /^P[0-9]{4}$/.test(error.code)
                  ? error.code
                  : undefined;
              console.error(
                JSON.stringify({
                  event: 'test_database_failure',
                  operation,
                  model,
                  code,
                  classification:
                    /connection|Connection|connect|socket|ECONN/i.test(message)
                      ? 'connection'
                      : /timeout|timed out/i.test(message)
                        ? 'timeout'
                        : /does not exist|not exist|not found/i.test(message)
                          ? 'missing_relation'
                          : /validation|Unknown argument/i.test(message)
                            ? 'query_validation'
                            : 'other',
                }),
              );
              throw error;
            }
          },
        },
      },
    });
    await app.listen(3151, '127.0.0.1');
    const db = app.get(DatabaseService).client,
      auth = app.get(AuthService),
      delivery = app.get(EmailDelivery);
    web = spawn(
      process.execPath,
      [
        'node_modules/next/dist/bin/next',
        'start',
        '--hostname',
        '127.0.0.1',
        '--port',
        '3150',
        '--experimental-next-config-strip-types',
      ],
      {
        cwd: path.join(root, 'apps/web'),
        env: { ...env, NODE_ENV: 'production' },
        windowsHide: true,
        stdio: 'ignore',
      },
    );
    let ready = false;
    for (let i = 0; i < 100; i++) {
      try {
        if (
          (
            await fetch(origin + '/forgot-password', {
              signal: AbortSignal.timeout(1000),
            })
          ).ok
        ) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 400));
    }
    assert.ok(ready, 'production web readiness');
    browser = await chromium.launch({
      headless: true,
      executablePath:
        process.env.FRAME_CHROMIUM_EXECUTABLE ||
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
    });
    const context = await browser.newContext({
        viewport: { width: 1366, height: 768 },
      }),
      page = await context.newPage();
    page.setDefaultTimeout(12000);
    const observePage = (p) =>
      p.on('response', (r) => {
        const u = new URL(r.url());
        if (
          u.origin === origin &&
          u.pathname.startsWith('/api/v1/') &&
          r.request().method() === 'POST'
        )
          observedHttp.push({ path: u.pathname, status: r.status() });
      });
    observePage(page);
    context.on('page', observePage);
    const webRequire = createRequire(path.join(root, 'apps/web/package.json')),
      lintRequire = createRequire(webRequire.resolve('eslint-config-next')),
      a11yRequire = createRequire(
        lintRequire.resolve('eslint-plugin-jsx-a11y'),
      ),
      axePath = a11yRequire.resolve('axe-core');
    async function shot(name, target = page) {
      await target.screenshot({
        path: path.join(evidence, name + '.png'),
        fullPage: true,
      });
      assert.equal(
        await target.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
        'no horizontal page overflow',
      );
      await target.addScriptTag({ path: axePath });
      const violations = await target.evaluate(async () =>
        (
          await window.axe.run(document.body, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
          })
        ).violations.map((v) => ({ id: v.id, impact: v.impact })),
      );
      axeResults.push({ name, violations });
      assert.deepEqual(violations, []);
    }
    const received = async (purpose) => {
      let found;
      for (let i = 0; i < 60; i++) {
        const all = await (await fetch(mailOrigin + '/api/v1/messages')).json();
        found = all.messages.find(
          (m) =>
            m.To.some((to) => to.Address === email) &&
            m.Subject.toLowerCase().includes(purpose),
        );
        if (found) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.ok(found, 'received actual Mailpit email');
      if (!ids.includes(found.ID)) ids.push(found.ID);
      return { id: found.ID };
    };
    const followEmail = async (purpose) => {
      const message = await received(purpose);
      const mailPage = await context.newPage();
      await mailPage.goto(mailOrigin);
      await mailPage
        .getByText(
          purpose === 'verify'
            ? 'Verify your email — FRAME'
            : 'Reset your password — FRAME',
          { exact: true },
        )
        .first()
        .click();
      await expect
        .poll(async () => {
          for (const frame of mailPage.frames())
            if (
              await frame
                .getByRole('link', {
                  name:
                    purpose === 'verify'
                      ? 'Verify your email'
                      : 'Reset your password',
                  exact: true,
                })
                .count()
            )
              return true;
          return false;
        })
        .toBe(true);
      let clicked = false;
      for (const frame of mailPage.frames()) {
        const link = frame.getByRole('link', {
          name:
            purpose === 'verify' ? 'Verify your email' : 'Reset your password',
          exact: true,
        });
        if (await link.count()) {
          const href = await link.getAttribute('href');
          assert.ok(href.startsWith(origin + '/'));
          assert.ok(new URL(href).hash.startsWith('#token='));
          const opened = context
            .waitForEvent('page', { timeout: 3000 })
            .catch(() => null);
          await link.click();
          const popup = await opened;
          const targetPage = popup || mailPage;
          await expect(targetPage).toHaveURL(
            new RegExp(
              '/' +
                (purpose === 'verify' ? 'verify-email' : 'reset-password') +
                '$',
            ),
          );
          return { targetPage, mailPage };
        }
      }
      assert.ok(clicked, 'Mailpit rendered action link was clickable');
    };
    stage = 'registration and check-email';
    await page.goto(origin + '/register');
    const register = page.locator('[data-scene="register"]:not([inert]) form');
    await expect(
      register.getByRole('button', { name: /Create account/ }),
    ).toBeEnabled();
    await register.getByLabel('Display name').fill('Synthetic Reader');
    await register.getByLabel('Email address').fill(email);
    await register.getByLabel('Password', { exact: true }).fill(password);
    await register.getByRole('button', { name: /Create account/ }).click();
    await expect(page).toHaveURL(origin + '/check-email');
    assert.equal(await db.session.count(), 0);
    await shot('check-email-desktop');
    checks.push('real registration: pending, no cookie/session');
    stage = 'Mailpit verification link';
    const verifyMail = await followEmail('verify');
    const verify = verifyMail.targetPage;
    await expect(verify.getByLabel('New password')).toBeVisible();
    const pending = await db.user.findUnique({ where: { email } });
    assert.equal(pending.emailVerifiedAt, null);
    assert.equal(pending.emailVerificationRequired, true);
    await shot('verify-email-desktop', verify);
    await verify.setViewportSize({ width: 390, height: 844 });
    await shot('verify-email-mobile', verify);
    await verify.setViewportSize({ width: 1366, height: 768 });
    await verify.getByLabel('New password').fill(chosen);
    await verify.getByLabel('Confirm password').fill(chosen);
    await verify.getByRole('button', { name: /Verify & set/ }).click();
    await expect(verify.getByRole('status')).toContainText(
      'Your password is saved',
    );
    assert.equal(await db.session.count(), 0);
    assert.ok((await db.user.findUnique({ where: { email } })).emailVerifiedAt);
    await assert.rejects(auth.login({ email, password }), { status: 401 });
    checks.push(
      'actual received verification link, explicit owner password, no GET mutation and no replacement session',
    );
    await verifyMail.mailPage.close();
    if (verify !== verifyMail.mailPage) await verify.close();
    stage = 'verified password sign-in and account status';
    await page.goto(origin + '/login');
    const login = page.locator('[data-scene="login"]:not([inert]) form');
    await expect(login.getByRole('button', { name: /Sign in/ })).toBeEnabled();
    await login.getByLabel('Email address').fill(email);
    await login.getByLabel('Password', { exact: true }).fill(chosen);
    await login.getByRole('button', { name: /Sign in/ }).click();
    await expect(page).toHaveURL(origin + '/');
    await page.goto(origin + '/settings/account');
    await expect(
      page.getByText('Your email address is verified.'),
    ).toBeVisible();
    checks.push('verified login and actual Account Settings status');
    stage = 'forgot-password route';
    const response = await page.goto(origin + '/forgot-password');
    assert.ok(response.headers()['cache-control'].includes('no-store'));
    assert.equal(response.headers()['referrer-policy'], 'no-referrer');
    assert.ok(
      response
        .headers()
        ['content-security-policy'].includes("connect-src 'self'"),
    );
    await shot('forgot-password-desktop');
    await page.getByLabel('Email address').fill(email);
    await page.getByRole('button', { name: /Send recovery/ }).click();
    await expect(page.getByRole('status')).toContainText(
      'eligible password account',
    );
    checks.push('real recovery request and private landing headers');
    stage = 'Mailpit password reset link';
    const resetMail = await followEmail('reset');
    const resetting = resetMail.targetPage;
    await expect(resetting.getByLabel('New password')).toBeVisible();
    assert.equal(new URL(resetting.url()).hash, '');
    assert.equal(new URL(resetting.url()).search, '');
    await shot('reset-password-desktop', resetting);
    await resetting.setViewportSize({ width: 390, height: 844 });
    await shot('reset-password-mobile', resetting);
    await resetting.getByLabel('New password').focus();
    await resetting.keyboard.press('Tab');
    assert.equal(
      await resetting.evaluate(() =>
        document.activeElement.getAttribute('aria-label'),
      ),
      'Show passwords',
    );
    await resetting.keyboard.press('Space');
    await expect(resetting.getByLabel('New password')).toHaveAttribute(
      'type',
      'text',
    );
    await resetting.keyboard.press('Space');
    checks.push(
      'actual keyboard password visibility and valid-form responsive accessibility',
    );
    await resetting.getByLabel('New password').fill(replacement);
    await resetting.getByLabel('Confirm password').fill(replacement);
    await resetting.getByRole('button', { name: /Save new password/ }).click();
    await expect(resetting.getByRole('status')).toContainText(
      'existing sessions',
    );
    assert.equal(await db.session.count(), 0);
    await assert.rejects(auth.login({ email, password: chosen }), {
      status: 401,
    });
    checks.push(
      'real received recovery link, all-session revocation, old credential rejected',
    );
    await resetMail.mailPage.close();
    if (resetting !== resetMail.mailPage) await resetting.close();
    stage = 'new-password re-login';
    await page.goto(origin + '/login');
    await expect(
      page
        .locator('[data-scene="login"]:not([inert]) form')
        .getByRole('button', { name: /Sign in/ }),
    ).toBeEnabled();
    await page
      .locator('[data-scene="login"]:not([inert]) form')
      .getByLabel('Email address')
      .fill(email);
    await page
      .locator('[data-scene="login"]:not([inert]) form')
      .getByLabel('Password', { exact: true })
      .fill(replacement);
    await page
      .locator('[data-scene="login"]:not([inert]) form')
      .getByRole('button', { name: /Sign in/ })
      .click();
    await expect(page).toHaveURL(origin + '/');
    checks.push('real browser re-login with recovered password');
    stage = 'responsive, error and unavailable screenshots';
    for (const width of [1366, 390, 320]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      await page.goto(origin + '/forgot-password');
      await shot('forgot-password-' + width);
      await page.goto(origin + '/verify-email');
      await shot('verify-invalid-' + width);
      await page.goto(origin + '/reset-password');
      await shot('reset-invalid-' + width);
    }
    delivery.mode = 'disabled';
    await page.goto(origin + '/forgot-password');
    await expect(page.getByText(/No email has been sent/)).toBeVisible();
    await shot('recovery-unavailable-mobile');
    delivery.mode = 'mailpit';
    checks.push(
      'desktop/mobile errors, keyboard controls, disabled delivery and axe',
    );
    fs.writeFileSync(
      path.join(evidence, 'report.json'),
      JSON.stringify(
        {
          checks,
          axeResults,
          mailpitLinksClicked: true,
          observedHttp,
          database: 'frame_test',
          isolated: true,
        },
        null,
        2,
      ),
    );
    console.log(
      `PASS: ${checks.length} real email/browser groups; ${axeResults.length} zero-violation axe scans. No raw links or tokens retained in logs.`,
    );
  } catch (error) {
    console.error(
      'Sanitized HTTP observations: ' + JSON.stringify(observedHttp),
    );
    console.error(
      `Email browser failure at ${stage}: ${error.name ?? 'Error'}: ${String(
        error.message,
      )
        .split('\n')[0]
        .replace(/https?:\/\/[^\s]+/g, '[url]')}.`,
    );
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
    // Delete only mail delivered to this synthetic account; preserve other local messages.
    for (const id of ids)
      await fetch(mailOrigin + '/api/v1/messages', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ IDs: [id] }),
      }).catch(() => {});
    console.log(
      'Disposable schema, owned servers and synthetic mail cleanup completed.',
    );
  }
}
main().catch(() => {
  process.exitCode = 1;
});
