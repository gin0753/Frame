// Browser regression for Stage 10.6. Uses real Next/Nest/controller/
// transaction validation with synthetic persistence, provider and identities.
// Reuses the owner Web server; only this browser's auth requests use the fixture.
// No owner database, browser profile or provider credentials are used.
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, randomUUID } = require('node:crypto');
const { chromium, expect } = require('@playwright/test');
const root = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(root, 'apps/api/package.json'));
const load = (name) => require(path.join(root, 'apps/api/dist', name));
const canonical = 'http://127.0.0.1:3000';
const alias = 'http://localhost:3000';
let apiOrigin;
const outputDir = path.join(root, 'tmp/oauth-origin-diagnostic');
fs.mkdirSync(outputDir, { recursive: true });
const observations = [];
const ownership = [];
function processes() {
  return JSON.parse(
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CreationDate,CommandLine | ConvertTo-Json -Compress',
      ],
      { encoding: 'utf8', timeout: 15000 },
    ),
  );
}
function tree(pid, all) {
  const ids = new Set([pid]);
  for (let changed = true; changed;) {
    changed = false;
    for (const item of all)
      if (ids.has(item.ParentProcessId) && !ids.has(item.ProcessId)) {
        ids.add(item.ProcessId);
        changed = true;
      }
  }
  return all.filter((item) => ids.has(item.ProcessId));
}
function listeners() {
  return JSON.parse(
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        'Get-NetTCPConnection -State Listen -ErrorAction Stop | Select-Object LocalPort,OwningProcess | ConvertTo-Json -Compress',
      ],
      { encoding: 'utf8', timeout: 15000 },
    ),
  );
}
async function main() {
  const existing = listeners().filter((item) =>
    [3000, 3001].includes(item.LocalPort),
  );
  const all = processes();
  const webOwner = all.find(
    (item) =>
      item.ProcessId ===
      existing.find((item) => item.LocalPort === 3000)?.OwningProcess,
  );
  assert.ok(
    webOwner?.CommandLine.includes(root) &&
      webOwner.CommandLine.includes('next'),
    'compatible owner Next server required',
  );
  ownership.push({
    role: 'pre-existing owner servers; preserved',
    listeners: existing,
    processes: all.filter((item) =>
      existing.some((listener) => listener.OwningProcess === item.ProcessId),
    ),
  });
  Object.assign(process.env, {
    NODE_ENV: 'development',
    FRAME_WEB_ORIGIN: canonical,
    FRAME_AUTH_COOKIE_MODE: 'local',
    GOOGLE_CLIENT_ID: 'synthetic-client',
    GOOGLE_CLIENT_SECRET: 'synthetic-secret',
    TMDB_ENABLED: 'false',
    FRAME_EMAIL_DELIVERY: 'disabled',
  });
  delete process.env.DATABASE_URL;
  const { UnauthorizedException } = apiRequire('@nestjs/common');
  const { createApp } = load('main');
  const { DatabaseService } = load('database/database.service');
  const { AuthService } = load('auth/auth.service');
  const { GoogleOidcService } = load('auth/google-oidc.service');
  const { GoogleOAuthConfig } = load('auth/google-oauth.config');
  const { IdentityService } = load('auth/identity.service');
  const { sessionCookie } = load('auth/session.guard');
  const { authResponseSchema } = apiRequire('@frame/contracts');
  const token = () => randomBytes(32).toString('base64url');
  const account = (id, label) => ({
    id,
    email: `${label}@example.test`,
    displayName: label,
    avatarUrl: null,
    authentication: { providers: ['google'], canChangePassword: false },
  });
  const prior = account('11111111-1111-4111-8111-111111111111', 'prior-A');
  const selected = account(
    '22222222-2222-4222-8222-222222222222',
    'selected-B',
  );
  const priorToken = token();
  const selectedToken = token();
  const sessions = new Map([
    [priorToken, prior],
    [selectedToken, selected],
  ]);
  const rows = [];
  const matches = (row, where) =>
    Object.entries(where).every(([key, value]) =>
      key === 'expiresAt' ? row.expiresAt > value.gt : row[key] === value,
    );
  const table = {
    findMany: async () => [],
    create: async ({ data }) => {
      rows.push({ ...data, id: randomUUID(), createdAt: new Date() });
    },
    findFirst: async ({ where }) =>
      rows.find((row) => matches(row, where)) ?? null,
    deleteMany: async ({ where }) => {
      let count = 0;
      for (let i = rows.length - 1; i >= 0; i--)
        if (matches(rows[i], where)) {
          rows.splice(i, 1);
          count++;
        }
      return { count };
    },
  };
  let app, browser, fixturePort;
  let providerFailure;
  let exchanges = 0,
    authentications = 0;
  try {
    app = await createApp();
    app.get(DatabaseService).client = {
      oAuthTransaction: table,
      $disconnect: async () => {},
      $transaction: async (work) => work({ oAuthTransaction: table }),
    };
    app.get(AuthService).currentSession = async (value) => {
      if (!sessions.has(value)) throw new UnauthorizedException();
      return { user: sessions.get(value), sessionId: randomUUID() };
    };
    const config = app.get(GoogleOAuthConfig);
    assert.equal(
      config.callbackUri,
      canonical + '/api/v1/auth/google/callback',
    );
    app.get(GoogleOidcService).authorizationUrl = async (transaction) => {
      const url = new URL('/diagnostic-provider', apiOrigin);
      url.searchParams.set('state', transaction.state);
      return url;
    };
    app.get(GoogleOidcService).exchange = async () => {
      exchanges++;
      if (providerFailure === 'proof') throw new UnauthorizedException();
      return {
        subject: 'synthetic-B',
        email: selected.email,
        emailVerified: true,
      };
    };
    app.get(IdentityService).authenticateGoogle = async (identity) => {
      assert.equal(identity.email, selected.email);
      authentications++;
      return { token: selectedToken, user: selected };
    };
    const express = app.getHttpAdapter().getInstance();
    express.get('/diagnostic-provider', (req, res) => {
      const url = new URL(config.callbackUri);
      url.searchParams.set('state', req.query.state);
      url.searchParams.set('code', 'synthetic-code-B');
      if (providerFailure === 'cancelled') {
        url.searchParams.delete('code');
        url.searchParams.set('error', 'access_denied');
      }
      res
        .type('html')
        .send(`<a href="${url.href}">Select synthetic Google B</a>`);
    });
    express.use((req, res, next) => {
      if (req.path.endsWith('/auth/google/callback')) {
        const item = {
          kind: 'callback',
          bindingPresent: !!sessionCookie(req, 'frame_oauth'),
          sessionPresent: !!sessionCookie(req, 'frame_session'),
        };
        res.on('finish', () => {
          item.status = res.statusCode;
          item.location = res.getHeader('location');
        });
        observations.push(item);
      }
      next();
    });
    await app.listen(0, '127.0.0.1');
    apiOrigin = await app.getUrl();
    fixturePort = Number(new URL(apiOrigin).port);
    ownership.push({
      role: 'API fixture in diagnostic runner',
      port: fixturePort,
      processes: tree(process.pid, processes()),
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    async function scenario(
      name,
      {
        origin,
        existing,
        midflight,
        returnTo,
        failure,
        directStart,
        replay,
        existingSelected,
      },
    ) {
      app
        .get(load('auth/google-oauth.controller').GoogleOAuthController)
        .attempts.clear();
      providerFailure = failure;
      const context = await browser.newContext();
      try {
        await context.route(
          /http:\/\/(localhost|127\.0\.0\.1):3000\/api\/v1\/(auth\/google(?:[/?]|$)|me(?:[?]|$))/,
          async (route) => {
            const request = route.request();
            const original = new URL(request.url());
            const response = await fetch(
              apiOrigin + original.pathname + original.search,
              {
                headers: {
                  ...(await request.allHeaders()),
                  'x-forwarded-host': original.host,
                  'x-forwarded-proto': original.protocol.slice(0, -1),
                },
                redirect: 'manual',
                signal: AbortSignal.timeout(5000),
              },
            );
            await route.fulfill({
              status: response.status,
              headers: Object.fromEntries(response.headers),
              body: Buffer.from(await response.arrayBuffer()),
            });
          },
        );
        if (existing)
          await context.addCookies([
            {
              name: 'frame_session',
              value: existingSelected ? selectedToken : priorToken,
              url: existing,
              httpOnly: true,
              sameSite: 'Lax',
            },
          ]);
        const page = await context.newPage();
        await page.addInitScript(() => {
          window.observedOAuthErrors = [];
          new MutationObserver(() => {
            if (
              document.body?.textContent.includes(
                'Your sign-in request is no longer valid',
              )
            )
              window.observedOAuthErrors.push('oauth_expired');
          }).observe(document, {
            childList: true,
            subtree: true,
            characterData: true,
          });
        });
        const documents = [];
        page.on('response', (r) => {
          if (
            r.request().isNavigationRequest() &&
            r.request().frame() === page.mainFrame()
          ) {
            const u = new URL(r.url());
            documents.push({
              host: u.host,
              path: u.pathname,
              error: u.searchParams.get('error'),
              status: r.status(),
            });
          }
        });
        const before = exchanges;
        const beforeAuthentication = authentications;
        const destination = returnTo ?? '/';
        await page.goto(
          origin +
            (directStart ? '/api/v1/auth/google?source=login' : '/login') +
            (returnTo
              ? (directStart ? '&' : '?') +
                'next=' +
                encodeURIComponent(returnTo)
              : ''),
        );
        if (!directStart) {
          await expect(page).toHaveURL(
            canonical +
              '/login' +
              (returnTo ? '?next=' + encodeURIComponent(returnTo) : ''),
          );
          await expect(
            page.getByRole('link', { name: 'Continue with Google' }),
          ).toBeVisible();
          await page
            .getByRole('link', { name: 'Continue with Google' })
            .click();
        }
        await expect(
          page.getByRole('link', { name: 'Select synthetic Google B' }),
        ).toBeVisible();
        const cookiesBeforeCallback = (await context.cookies())
          .filter((c) => c.name === 'frame_oauth')
          .map((c) => ({
            domain: c.domain,
            httpOnly: c.httpOnly,
            sameSite: c.sameSite,
            path: c.path,
          }));
        assert.equal(cookiesBeforeCallback.length, 1);
        assert.equal(cookiesBeforeCallback[0].domain, '127.0.0.1');
        assert.equal(cookiesBeforeCallback[0].httpOnly, true);
        assert.equal(cookiesBeforeCallback[0].sameSite, 'Lax');
        if (midflight)
          await context.addCookies([
            {
              name: 'frame_session',
              value: priorToken,
              url: canonical,
              httpOnly: true,
              sameSite: 'Lax',
            },
          ]);
        const callbackHref = await page
          .getByRole('link', { name: 'Select synthetic Google B' })
          .getAttribute('href');
        if (failure === 'expired')
          rows.forEach((row) => {
            row.expiresAt = new Date(0);
          });
        if (failure === 'binding')
          await context.addCookies([
            {
              name: 'frame_oauth',
              value: token(),
              url: canonical,
              httpOnly: true,
              sameSite: 'Lax',
            },
          ]);
        await page
          .getByRole('link', { name: 'Select synthetic Google B' })
          .click();
        if (!failure)
          await expect(page).toHaveURL(canonical + destination, {
            timeout: 20000,
          });
        else {
          const text =
            failure === 'cancelled'
              ? 'Google sign-in was cancelled. You can try again anytime.'
              : failure === 'proof'
                ? "We couldn't sign you in with Google. Please try again or use another sign-in method."
                : 'Your sign-in request is no longer valid. Please try again.';
          await expect(page.getByText(text)).toBeVisible();
          await expect(
            page.locator(
              '[data-scene=login]:not([inert]) form button[type=submit]',
            ),
          ).toHaveText(/Sign in/);
          await expect(page).toHaveURL(canonical + '/login');
        }
        const identityResponse = await page.evaluate(async () => {
          const response = await fetch('/api/v1/me');
          return { ok: response.ok, body: await response.json() };
        });
        const finalUser = identityResponse.ok
          ? authResponseSchema.parse(identityResponse.body).user.id
          : null;
        const result = {
          name,
          cookiesBeforeCallback,
          documents,
          finalPath: new URL(page.url()).pathname,
          renderedExpired:
            (await page.evaluate(() => window.observedOAuthErrors)).length > 0,
          exchanges: exchanges - before,
          finalUser,
          selectedUser: selected.id,
          intendedDestination: destination,
        };
        if (!failure) {
          assert.equal(finalUser, selected.id);
          assert.equal(result.exchanges, 1);
          assert.equal(authentications - beforeAuthentication, 1);
          assert.equal(
            documents.some((d) => d.error),
            false,
          );
          const callbackIndex = documents.findIndex((d) =>
            d.path.endsWith('/auth/google/callback'),
          );
          assert.ok(callbackIndex >= 0);
          assert.equal(
            documents
              .slice(callbackIndex + 1)
              .some((d) => ['/login', '/register'].includes(d.path)),
            false,
          );
          assert.equal(result.finalPath, destination.split('?')[0]);
        } else {
          assert.equal(result.exchanges, failure === 'proof' ? 1 : 0);
          assert.equal(authentications - beforeAuthentication, 0);
          assert.equal(
            finalUser,
            existing === canonical || midflight ? prior.id : null,
          );
          assert.ok(documents.some((d) => d.error));
        }
        if (replay) {
          const priorExchanges = exchanges;
          await page.goto(callbackHref);
          await expect(
            page.getByText(
              'Your sign-in request is no longer valid. Please try again.',
            ),
          ).toBeVisible();
          await expect(page).toHaveURL(canonical + '/login');
          assert.equal(exchanges, priorExchanges);
          result.replayRejectedWithoutSessionRedirect = true;
        }
        observations.push(result);
        console.log(JSON.stringify(result));
      } finally {
        await context.close();
      }
    }
    await scenario('fresh alias to canonical', { origin: alias });
    await scenario(
      'prior canonical A selects B; provider verification required',
      {
        origin: canonical,
        existing: canonical,
        directStart: true,
      },
    );
    await scenario('fresh canonical selects B', {
      origin: canonical,
    });
    await scenario('prior alias A, canonical selects B', {
      origin: canonical,
      existing: alias,
    });
    await scenario('canonical A arrives while B flow is open', {
      origin: canonical,
      midflight: true,
    });
    await scenario('canonical OAuth preserves valid return destination', {
      origin: canonical,
      returnTo: '/for-you',
    });
    await scenario(
      'returning B verifies again; replay cannot use its session as success',
      {
        origin: canonical,
        existing: canonical,
        existingSelected: true,
        directStart: true,
        replay: true,
      },
    );
    for (const failure of ['cancelled', 'expired', 'binding', 'proof'])
      await scenario('A session cannot bypass ' + failure, {
        origin: canonical,
        existing: canonical,
        directStart: true,
        failure,
      });
  } finally {
    const cleanup = await Promise.allSettled([browser?.close(), app?.close()]);
    fs.writeFileSync(
      path.join(outputDir, 'observations.json'),
      JSON.stringify(observations, null, 2),
    );
    fs.writeFileSync(
      path.join(outputDir, 'ownership.json'),
      JSON.stringify(ownership, null, 2),
    );
    const remaining = listeners();
    assert.equal(
      remaining.some(
        (item) =>
          item.LocalPort === fixturePort && item.OwningProcess === process.pid,
      ),
      false,
      'fixture closed',
    );
    console.log(
      'Remaining owner listeners: ' +
        JSON.stringify(
          remaining.filter((item) => [3000, 3001].includes(item.LocalPort)),
        ),
    );
    const after = processes();
    assert.ok(
      after.some(
        (item) =>
          item.ProcessId === webOwner.ProcessId &&
          item.CreationDate === webOwner.CreationDate,
      ),
      'owner Next preserved',
    );
    assert.equal(
      cleanup.some((result) => result.status === 'rejected'),
      false,
      'browser and fixture cleanup completed',
    );
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
