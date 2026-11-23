// Host-only smoke test. Uses an isolated schema in the verified disposable test service.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
let Pool, chromium, localEnvironment, testTarget, createApp;

const root = path.resolve(__dirname, '../..');
const origin = 'http://127.0.0.1:3000';
const apiOrigin = 'http://127.0.0.1:3001';
let stage = 'dependency loading';
let cleanup = 'not required';
let childExit = null;
let cleanupStarted = false;
let nextReady = false;
let nextBeforeCleanup = 'not started';
let startupCategory = null;
function startupErrorCategory(text) {
  if (/EADDRINUSE|address already in use/i.test(text))
    return 'port unavailable';
  if (/unable to acquire lock|lockfile|lock file/i.test(text))
    return 'development server lock';
  if (/cannot find module|module not found/i.test(text))
    return 'dependency unavailable';
  if (/failed to load next\.config|invalid next\.config/i.test(text))
    return 'Next.js configuration';
  return null;
}
function expectStatus(actual, expected) {
  if (actual !== expected) {
    const error = new Error('Unexpected HTTP status');
    error.name = 'AssertionError';
    error.actualStatus = actual;
    error.expectedStatus = expected;
    throw error;
  }
}
async function probeRejectedOrigin(
  cookieValue,
  requestOrigin,
  request = fetch,
) {
  const response = await request(`${origin}/api/v1/auth/logout`, {
    method: 'POST',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      'X-Frame-Client': 'web',
      Cookie: `frame_session=${cookieValue}`,
      ...(requestOrigin === undefined ? {} : { Origin: requestOrigin }),
    },
    body: '{}',
  });
  return {
    status: response.status,
    setCookie: response.headers.has('set-cookie'),
  };
}
function containerIssues(container) {
  const bindings = container.HostConfig?.PortBindings?.['5432/tcp'];
  const tmpfs = container.HostConfig?.Tmpfs;
  const checks = {
    'compose project':
      container.Config?.Labels?.['com.docker.compose.project'] ===
      'frame-local',
    'compose service':
      container.Config?.Labels?.['com.docker.compose.service'] ===
      'database-test',
    image: container.Config?.Image === 'postgres:17.11-alpine',
    health: container.State?.Health?.Status === 'healthy',
    tmpfs:
      tmpfs != null &&
      Object.hasOwn(tmpfs, '/var/lib/postgresql/data') &&
      typeof tmpfs['/var/lib/postgresql/data'] === 'string',
    'loopback port binding':
      bindings?.length === 1 &&
      bindings[0].HostIp === '127.0.0.1' &&
      bindings[0].HostPort === '5434',
  };
  return Object.keys(checks).filter((key) => !checks[key]);
}
function category(error) {
  if (error?.name === 'AssertionError') return 'assertion failed';
  if (error?.name === 'TimeoutError') return 'timeout';
  if (
    stage === 'Chromium launch' &&
    /executable doesn't exist/i.test(error?.message ?? '')
  )
    return 'Chromium executable unavailable';
  const messages = [
    'Run this host procedure on Windows',
    'Unexpected Docker context',
    'Cannot inspect test container',
    'Unexpected test service',
    'Unexpected test database port',
    'Test database identity or isolation check failed',
    'Isolated migration failed',
    'Isolated API is not ready',
    'Web server exited',
    'Web server did not become ready',
    'Chromium executable unavailable',
    'Cleanup failed',
  ];
  if (messages.includes(error?.message)) return error.message;
  const codes = [
    'EADDRINUSE',
    'EACCES',
    'ENOENT',
    'ECONNREFUSED',
    'MODULE_NOT_FOUND',
    'ETIMEDOUT',
  ];
  if (codes.includes(error?.code)) return error.code;
  return 'check failed';
}
const fail = (message) => {
  throw new Error(message);
};

async function portFree(port) {
  await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => server.close(resolve));
  });
}
async function waitFor(url, child) {
  for (let n = 0; n < 120; n++) {
    if (childExit || child.exitCode !== null) fail('Web server exited');
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  fail('Web server did not become ready');
}

async function main() {
  ({ Pool } = require('../../apps/api/node_modules/pg'));
  ({ chromium } = require('@playwright/test'));
  ({
    localEnvironment,
    testTarget,
  } = require('../../apps/api/scripts/database.cjs'));
  ({ createApp } = require('../../apps/api/dist/main.js'));
  stage = 'Docker context';
  if (process.platform !== 'win32') fail('Run this host procedure on Windows');
  const context = spawnSync('docker', ['context', 'show'], {
    encoding: 'utf8',
  });
  if (context.error) throw context.error;
  if (context.status !== 0 || context.stdout.trim() !== 'desktop-linux')
    fail('Unexpected Docker context');
  stage = 'Docker test container inspection';
  const inspected = spawnSync(
    'docker',
    ['inspect', 'frame-local-database-test-1'],
    { encoding: 'utf8' },
  );
  if (inspected.error) throw inspected.error;
  if (inspected.status !== 0) fail('Cannot inspect test container');
  const [container] = JSON.parse(inspected.stdout);
  const issues = containerIssues(container);
  if (issues.length) {
    console.error(`Failed container checks: ${issues.join(', ')}.`);
    fail('Unexpected test service');
  }
  stage = 'local environment and database target';
  localEnvironment();
  const target = testTarget(
    process.env.TEST_DATABASE_URL,
    process.env.TEST_DATABASE_URL,
  );
  if (target.port !== '5434') fail('Unexpected test database port');
  stage = 'port 3000 availability';
  await portFree(3000);
  stage = 'port 3001 availability';
  await portFree(3001);
  const pool = new Pool({ connectionString: target.href, max: 1 });
  const schema = `frame_a31_${randomUUID().replaceAll('-', '')}`;
  const schemaUrl = new URL(target);
  schemaUrl.searchParams.set('schema', schema);
  let created = false;
  let app;
  let web;
  let browser;
  try {
    stage = 'PostgreSQL identity and consumer check';
    const {
      rows: [db],
    } = await pool.query(`SELECT current_database() AS db, current_user AS role,
      current_setting('server_version_num')::int AS version,
      (SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()) AS others`);
    if (
      db.db !== 'frame_test' ||
      db.role !== 'frame_test' ||
      db.version < 170000 ||
      db.version >= 180000 ||
      db.others !== 0
    )
      fail('Test database identity or isolation check failed');
    stage = 'isolated schema creation';
    await pool.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    cleanup = 'pending';
    console.log(`Created isolated test schema ${schema}.`);
    const env = {
      ...process.env,
      DATABASE_URL: schemaUrl.href,
      NODE_ENV: 'development',
      FRAME_WEB_ORIGIN: origin,
      FRAME_AUTH_COOKIE_MODE: 'local',
      FRAME_LOCAL_API_PROXY: 'true',
      FRAME_API_ORIGIN: apiOrigin,
    };
    stage = 'Prisma migration';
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
    if (migration.status !== 0) {
      if (migration.error) throw migration.error;
      fail('Isolated migration failed');
    }
    Object.assign(process.env, env);
    stage = 'API startup and readiness';
    app = await createApp();
    await app.listen(3001, '127.0.0.1');
    const ready = await fetch(apiOrigin + '/api/v1/ready');
    if (!ready.ok) fail('Isolated API is not ready');
    stage = 'Next.js startup';
    web = spawn(
      process.execPath,
      [
        require.resolve('../../apps/web/node_modules/next/dist/bin/next'),
        'dev',
        '--hostname',
        '127.0.0.1',
        '--port',
        '3000',
        '--experimental-next-config-strip-types',
      ],
      {
        cwd: path.join(root, 'apps/web'),
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    );
    web.once('error', (error) => {
      childExit = {
        category: category(error),
        phase: cleanupStarted ? 'cleanup' : stage,
      };
    });
    web.once('exit', (code, signal) => {
      childExit = { code, signal, phase: cleanupStarted ? 'cleanup' : stage };
    });
    for (const stream of [web.stdout, web.stderr]) {
      stream.on('data', (chunk) => {
        startupCategory ??= startupErrorCategory(String(chunk));
      });
    }
    await waitFor(origin, web);
    nextReady = true;
    console.log('Next.js readiness: passed.');
    stage = 'Chromium launch';
    browser = await chromium.launch({ headless: true });
    const browserContext = await browser.newContext();
    const page = await browserContext.newPage();
    const meResponse = () =>
      page.waitForResponse(
        (response) => response.url() === origin + '/api/v1/me',
      );
    stage = 'initial provider identity request';
    let providerRead = meResponse();
    await page.goto(origin);
    assert.equal((await providerRead).status(), 401);
    stage = 'registration browser request';
    const body = {
      email: `a31-${randomUUID()}@example.com`,
      password: 'browser acceptance password',
      displayName: 'Browser test',
    };
    const responsePromise = page.waitForResponse(
      (response) => response.url() === origin + '/api/v1/auth/register',
    );
    const register = await page.evaluate(async (data) => {
      const result = await fetch('/api/v1/auth/register', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          'X-Frame-Client': 'web',
        },
        body: JSON.stringify(data),
      });
      return { status: result.status, redirected: result.redirected };
    }, body);
    const response = await responsePromise;
    stage = 'registration HTTP status';
    expectStatus(register.status, 201);
    stage = 'registration redirect';
    assert.equal(register.redirected, false);
    stage = 'registration browser Origin';
    assert.equal(await response.request().headerValue('origin'), origin);
    stage = 'registration Set-Cookie attributes';
    const setCookie = await response.headerValue('set-cookie');
    assert.ok(
      setCookie &&
        /httponly/i.test(setCookie) &&
        /samesite=lax/i.test(setCookie) &&
        !/domain=/i.test(setCookie),
    );
    stage = 'registration browser cookie storage';
    assert.ok(
      (await browserContext.cookies()).some(
        (cookie) =>
          cookie.name === 'frame_session' &&
          cookie.httpOnly &&
          cookie.sameSite === 'Lax',
      ),
    );
    stage = 'reload and session persistence';
    providerRead = meResponse();
    await page.reload();
    assert.equal((await providerRead).status(), 200);
    assert.equal(
      await page.evaluate(
        async () =>
          (
            await fetch('/api/v1/me', {
              credentials: 'same-origin',
              cache: 'no-store',
            })
          ).status,
      ),
      200,
    );
    stage = 'CSRF session setup';
    const session = (await browserContext.cookies()).find(
      (cookie) => cookie.name === 'frame_session',
    );
    assert.ok(session && /^[A-Za-z0-9_-]{43}$/.test(session.value));
    for (const [label, requestOrigin] of [
      ['invalid Origin', 'https://evil.example'],
      ['missing Origin', undefined],
    ]) {
      stage = `CSRF ${label} status`;
      const rejected = await probeRejectedOrigin(session.value, requestOrigin);
      expectStatus(rejected.status, 403);
      stage = `CSRF ${label} cookie response`;
      assert.equal(rejected.setCookie, false);
      stage = `CSRF ${label} browser cookie`;
      assert.ok(
        (await browserContext.cookies()).some(
          (cookie) =>
            cookie.name === 'frame_session' && cookie.value === session.value,
        ),
      );
      stage = `CSRF ${label} session preservation`;
      expectStatus(
        await page.evaluate(
          async () =>
            (
              await fetch('/api/v1/me', {
                credentials: 'same-origin',
                cache: 'no-store',
              })
            ).status,
        ),
        200,
      );
    }
    const logout = () =>
      page.evaluate(
        async () =>
          (
            await fetch('/api/v1/auth/logout', {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                'X-Frame-Client': 'web',
              },
              body: '{}',
            })
          ).status,
      );
    stage = 'logout and cookie clearing';
    expectStatus(await logout(), 204);
    assert.ok(
      !(await browserContext.cookies()).some(
        (cookie) => cookie.name === 'frame_session',
      ),
    );
    assert.equal(
      await page.evaluate(
        async () =>
          (
            await fetch('/api/v1/me', {
              credentials: 'same-origin',
              cache: 'no-store',
            })
          ).status,
      ),
      401,
    );
    console.log(
      'Browser rewrite, cookie, Origin and provider request checks passed.',
    );
  } finally {
    nextBeforeCleanup = web
      ? childExit || web.exitCode !== null
        ? 'exited'
        : 'running'
      : 'not started';
    cleanupStarted = true;
    console.log(
      `Next.js readiness: ${nextReady ? 'passed' : 'not reached'}; before cleanup: ${nextBeforeCleanup}.`,
    );
    let cleanupFailed = false;
    try {
      try {
        await browser?.close();
      } catch {
        cleanupFailed = true;
      }
    } finally {
      try {
        if (web?.pid && web.exitCode === null) {
          const stopped = spawnSync(
            'taskkill',
            ['/PID', String(web.pid), '/T', '/F'],
            {
              stdio: 'ignore',
            },
          );
          if (stopped.status !== 0) cleanupFailed = true;
        }
        try {
          await app?.close();
        } catch {
          cleanupFailed = true;
        }
      } finally {
        try {
          if (created) {
            try {
              await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
            } catch {
              cleanupFailed = true;
            }
          }
        } finally {
          try {
            await pool.end();
          } catch {
            cleanupFailed = true;
          }
          cleanup = cleanupFailed ? 'incomplete' : 'completed';
          console.log(`Cleanup: ${cleanup}.`);
          if (cleanupFailed) fail('Cleanup failed');
        }
      }
    }
  }
}
if (require.main === module)
  main().catch((error) => {
    console.error(`A3.1 smoke test failed at ${stage}: ${category(error)}.`);
    if (
      Number.isInteger(error?.actualStatus) &&
      Number.isInteger(error?.expectedStatus)
    )
      console.error(
        `HTTP status: expected ${error.expectedStatus}, received ${error.actualStatus}.`,
      );
    if (startupCategory)
      console.error(`Next.js startup category: ${startupCategory}.`);
    if (childExit)
      console.error(
        `Next.js process exit (exit code: ${Number.isInteger(childExit.code) ? childExit.code : 'unavailable'}; phase observed: ${childExit.phase}; category: ${childExit.category ?? 'process exit'}).`,
      );
    if (cleanup === 'not required')
      console.error('Cleanup: not required; no test schema was created.');
    process.exitCode = 1;
  });
module.exports = {
  containerIssues,
  startupErrorCategory,
  expectStatus,
  probeRejectedOrigin,
};
