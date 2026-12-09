// Real sessions and production routes; response delivery gates are test-only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { expect } = require('@playwright/test');
const { AuthService } = require('../../apps/api/dist/auth/auth.service');
const {
  DatabaseService,
} = require('../../apps/api/dist/database/database.service');
const { MutationGuard } = require('../../apps/api/dist/auth/mutation.guard');
module.exports = async function hardening({ browser, origin, app, evidence }) {
  const auth = app.get(AuthService),
    db = app.get(DatabaseService).client;
  const password = 'hardening synthetic password';
  const users = [],
    contexts = [],
    checks = [];
  const report = { ordering: [], lifecycle: [], visibility: null };
  const create = async (name) => {
    const result = await auth.register({
      email: `${name.toLowerCase().replaceAll(' ', '-')}@example.test`,
      displayName: name,
      password,
    });
    users.push(result.user.id);
    return result;
  };
  const contextFor = async (token) => {
    const context = await browser.newContext({
      viewport: { width: 1366, height: 768 },
    });
    contexts.push(context);
    await context.addCookies([
      {
        name: 'frame_session',
        value: token,
        url: origin,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    return context;
  };
  const barePost = (page, endpoint, body) =>
    page.evaluate(
      async ({ endpoint, body }) => {
        const r = await fetch('/api/v1/auth/' + endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Frame-Client': 'web',
          },
          body: JSON.stringify(body),
        });
        return r.status;
      },
      { endpoint, body },
    );
  const me = (page) =>
    page.evaluate(async () => {
      const r = await fetch('/api/v1/me', { cache: 'no-store' });
      return { status: r.status, id: r.ok ? (await r.json()).user.id : null };
    });
  let phase = 'fixture and initial profile';
  try {
    // Independent test workload; production quotas themselves are covered separately.
    for (const guard of app.get(MutationGuard, { each: true }))
      guard.attempts.clear();
    const a = await create('Ordering Alpha'),
      b = await create('Ordering Beta');
    const context = await contextFor(a.token),
      page = await context.newPage();
    await page.goto(origin + '/profile');
    await expect(
      page.getByRole('heading', { name: a.user.displayName, exact: true }),
    ).toBeVisible();
    phase = 'ordered login cookies';
    const held = new Map();
    const hold = async (route) => {
      // Node fetch has no browser cookie jar: Set-Cookie is applied only when
      // the genuine backend response is released to the browser below.
      const request = route.request();
      const r = await fetch(request.url(), {
        method: request.method(),
        headers: request.headers(),
        body: request.postData(),
        redirect: 'manual',
      });
      const headers = Object.fromEntries(r.headers);
      delete headers['content-length'];
      delete headers['content-encoding'];
      delete headers['transfer-encoding'];
      const response = {
        status: r.status,
        headers,
        body: Buffer.from(await r.arrayBuffer()),
      };
      const key = request.url().endsWith('/logout')
        ? 'logout'
        : JSON.parse(request.postData()).email;
      held.set(key, { route, response });
    };
    const release = async (key) => {
      await expect.poll(() => held.has(key)).toBe(true);
      const h = held.get(key);
      held.delete(key);
      await h.route.fulfill(h.response);
    };
    await page.route(origin + '/api/v1/auth/login', hold);
    const first = barePost(page, 'login', { email: a.user.email, password });
    const second = barePost(page, 'login', { email: b.user.email, password });
    await expect.poll(() => held.size).toBe(2);
    await release(b.user.email);
    assert.equal(await second, 200);
    await release(a.user.email);
    assert.equal(await first, 200);
    assert.equal((await me(page)).id, a.user.id);
    report.ordering.push(
      'Two independently valid login responses: later-delivered Alpha cookie wins, both issued sessions remain valid',
    );
    phase = 'stale profile identity';
    await page.unroute(origin + '/api/v1/auth/login');
    assert.equal(
      await barePost(page, 'login', { email: b.user.email, password }),
      200,
    );
    assert.equal((await me(page)).id, b.user.id);
    await expect(
      page.getByRole('heading', { name: a.user.displayName, exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Display name', exact: true })
      .fill('Must not edit Beta');
    const rejected = page.waitForResponse(
      (r) =>
        r.url() === origin + '/api/v1/me' && r.request().method() === 'PATCH',
    );
    await page.getByRole('button', { name: 'Save changes' }).click();
    const response = await rejected;
    assert.equal(response.status(), 401);
    assert.equal(response.request().headers()['x-frame-user'], a.user.id);
    await expect(page).toHaveURL(origin + '/login');
    assert.equal(
      (await db.user.findUnique({ where: { id: b.user.id } })).displayName,
      b.user.displayName,
    );
    report.ordering.push(
      'Stale Alpha UI with Beta cookie: actual profile form rejected with 401 before changing Beta',
    );
    await context.addCookies([
      {
        name: 'frame_session',
        value: a.token,
        url: origin,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await page.goto(origin + '/settings/account');
    await expect(
      page.getByRole('heading', { name: a.user.displayName, exact: true }),
    ).toBeVisible();
    assert.equal(
      await barePost(page, 'login', { email: b.user.email, password }),
      200,
    );
    phase = 'stale password identity';
    const sessions = await db.session.count({ where: { userId: b.user.id } });
    await page
      .getByRole('button', { name: 'Change password', exact: true })
      .click();
    await page.getByLabel('Current password', { exact: true }).fill(password);
    await page
      .getByLabel('New password', { exact: true })
      .fill('synthetic replacement value');
    await page
      .getByLabel('Confirm new password', { exact: true })
      .fill('synthetic replacement value');
    const passwordResponse = page.waitForResponse((r) =>
      r.url().endsWith('/api/v1/me/password'),
    );
    await page
      .getByRole('button', { name: 'Update password & sign out', exact: true })
      .click();
    assert.equal((await passwordResponse).status(), 401);
    await expect(page).toHaveURL(origin + '/login');
    assert.equal(
      await db.session.count({ where: { userId: b.user.id } }),
      sessions,
    );
    await auth.login({ email: b.user.email, password }); // Same passwords made the precondition material.
    report.ordering.push(
      'Stale Alpha password form with Beta cookie and matching old passwords: rejected before credential/session changes',
    );
    await context.addCookies([
      {
        name: 'frame_session',
        value: a.token,
        url: origin,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await page.goto(origin + '/profile');
    phase = 'ordered logout cookie';
    await page.route(origin + '/api/v1/auth/logout', hold);
    const logout = barePost(page, 'logout', {});
    await expect.poll(() => held.has('logout')).toBe(true);
    assert.equal(
      await barePost(page, 'login', { email: b.user.email, password }),
      200,
    );
    await release('logout');
    assert.equal(await logout, 204);
    assert.equal((await me(page)).status, 401);
    assert.ok(await db.session.count({ where: { userId: b.user.id } }));
    report.ordering.push(
      'Delayed logout deletion after a fresh login clears browser cookie; independently issued Beta session remains valid (residual availability/identity ordering, not authentication bypass)',
    );
    await context.close();
    checks.push(
      'deterministic real Set-Cookie ordering and cross-identity mutation preconditions',
    );

    for (const scenario of ['unchanged', 'logout', 'password-change']) {
      phase = 'back navigation ' + scenario;
      const account = await create('Lifecycle ' + scenario);
      const ctx = await contextFor(account.token);
      await ctx.addInitScript(() =>
        addEventListener('pageshow', (e) =>
          console.debug('frame-pageshow:' + e.persisted),
        ),
      );
      const p = await ctx.newPage(),
        shows = [],
        notRestored = [];
      p.on('console', (message) => {
        if (message.text().startsWith('frame-pageshow:'))
          shows.push(message.text().endsWith('true'));
      });
      const cdp = await ctx.newCDPSession(p);
      await cdp.send('Page.enable');
      cdp.on('Page.backForwardCacheNotUsed', (e) =>
        notRestored.push(e.notRestoredExplanations.map((x) => x.reason)),
      );
      await p.goto(origin + '/profile');
      await expect(
        p.getByRole('heading', { name: account.user.displayName, exact: true }),
      ).toBeVisible();
      await p.evaluate(() => {
        const a = document.createElement('a');
        a.href = 'about:blank';
        a.id = 'test-native-away';
        a.textContent = 'Lifecycle navigation';
        document.body.append(a);
      });
      await p.locator('#test-native-away').click();
      await expect(p).toHaveURL('about:blank');
      if (scenario === 'logout') await auth.logout(account.token);
      if (scenario === 'password-change') {
        const other = await auth.login({ email: account.user.email, password });
        const session = await auth.currentSession(other.token);
        await auth.changePassword(account.user.id, session.sessionId, {
          currentPassword: password,
          newPassword: 'synthetic lifecycle replacement',
        });
      }
      const count = shows.length;
      const read = p.waitForResponse((r) => r.url() === origin + '/api/v1/me');
      await p.goBack({ waitUntil: 'commit' });
      assert.equal((await read).status(), scenario === 'unchanged' ? 200 : 401);
      if (scenario === 'unchanged')
        await expect(
          p.getByRole('heading', {
            name: account.user.displayName,
            exact: true,
          }),
        ).toBeVisible();
      else {
        await expect(p).toHaveURL(origin + '/login');
        await expect(
          p.getByRole('heading', {
            name: account.user.displayName,
            exact: true,
          }),
        ).toHaveCount(0);
      }
      report.lifecycle.push({
        scenario,
        actualBFCache: shows.slice(count).includes(true),
        notRestored,
        sessionResult: scenario === 'unchanged' ? 200 : 401,
      });
      await ctx.close();
    }
    checks.push(
      'back navigation revalidation after unchanged, logout and all-session password revocation',
    );
    phase = 'actual window visibility';
    const visibleAccount = await create('Visibility');
    const vctx = await contextFor(visibleAccount.token);
    await vctx.addInitScript(() => {
      window.__draws = 0;
      const draw = WebGL2RenderingContext.prototype.drawArrays;
      WebGL2RenderingContext.prototype.drawArrays = function (...args) {
        window.__draws++;
        return draw.apply(this, args);
      };
    });
    const vp = await vctx.newPage();
    await vp.goto(origin + '/profile');
    const layer = vp.locator('[data-status][data-running]');
    await expect(layer).toHaveAttribute('data-status', 'ready');
    const browserCDP = await browser.newBrowserCDPSession(),
      pageCDP = await vctx.newCDPSession(vp);
    const info = (await pageCDP.send('Target.getTargetInfo')).targetInfo;
    const window = await browserCDP.send('Browser.getWindowForTarget', {
      targetId: info.targetId,
    });
    await browserCDP.send('Browser.setWindowBounds', {
      windowId: window.windowId,
      bounds: { windowState: 'minimized' },
    });
    await vp.waitForTimeout(300);
    const hidden = await vp.evaluate(() => document.hidden);
    if (hidden) {
      await expect(layer).toHaveAttribute('data-running', 'false');
      const count = await vp.evaluate(() => window.__draws);
      await vp.waitForTimeout(500);
      assert.equal(await vp.evaluate(() => window.__draws), count);
    }
    await browserCDP.send('Browser.setWindowBounds', {
      windowId: window.windowId,
      bounds: { windowState: 'normal' },
    });
    await vp.bringToFront();
    await expect(layer).toHaveAttribute('data-running', 'true');
    report.visibility = {
      actualMinimizationHidden: hidden,
      verifiedPause: hidden,
      method:
        'actual owned browser window minimization, not a synthetic visibility event',
    };
    checks.push(
      'actual browser visibility diagnostic (verified only if document.hidden changed)',
    );
    fs.writeFileSync(
      path.join(evidence, 'auth-hardening.json'),
      JSON.stringify(report, null, 2),
    );
    console.log('Authentication hardening browser: ' + JSON.stringify(report));
    return checks;
  } catch (error) {
    console.error(
      'Hardening phase: ' +
        phase +
        '; ' +
        String(error.message).split('\n').slice(0, 8).join(' '),
    );
    throw error;
  } finally {
    for (const context of contexts) await context.close().catch(() => {});
    if (users.length)
      await db.user.deleteMany({ where: { id: { in: users } } });
  }
};
