const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AuthConfig } = require('../dist/auth/auth.config');
const { createApp } = require('../dist/main');
const { AuthService } = require('../dist/auth/auth.service');
const { DatabaseService } = require('../dist/database/database.service');
const { createHash } = require('node:crypto');
const argon2 = require('argon2');
test('a failed dummy credential initialization fails that login but does not poison later independent attempts', async () => {
  const password = 'synthetic recovery password';
  const user = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'recovery@example.test',
    displayName: 'Recovery',
    deletedAt: null,
    passwordHash: await argon2.hash(password),
    identities: [],
  };
  const tx = {
    $queryRaw: async (strings) =>
      strings[0].includes('set_config') ? [] : [{ id: user.id }],
    user: { findFirst: async () => user },
    session: { create: async () => ({}) },
  };
  const service = new AuthService({
    client: {
      user: { findUnique: async () => user },
      $transaction: async (work) => work(tx),
    },
  });
  const failed = Promise.reject(
    new Error('private native initialization error'),
  );
  failed.catch(() => {});
  service.dummy = failed; // Test-only injection of an already rejected initialization.
  await assert.rejects(service.login({ email: user.email, password }), {
    status: 503,
  });
  assert.equal(service.dummy, undefined);
  assert.equal(
    (await service.login({ email: user.email, password })).user.id,
    user.id,
  );
  assert.equal(service.running, 0);
});
test('unavailability diagnostics contain only fixed classifications and allowlisted codes', async () => {
  const original = console.warn,
    entries = [];
  console.warn = (line) => entries.push(JSON.parse(line));
  try {
    for (const code of ['P2028', 'sensitive-not-a-code']) {
      const service = new AuthService({
        client: {
          user: {
            findUnique: async () => {
              throw {
                code,
                message: 'private-password-token-query',
                meta: { password: 'never-log-me' },
              };
            },
          },
        },
      });
      await assert.rejects(
        service.login({
          email: 'private@example.test',
          password: 'private-password-token-query',
        }),
        { status: 503 },
      );
    }
    assert.deepEqual(entries, [
      {
        event: 'auth_unavailable',
        operation: 'login',
        reason: 'transaction_timeout',
        code: 'P2028',
      },
      {
        event: 'auth_unavailable',
        operation: 'login',
        reason: 'database_or_operation',
      },
    ]);
  } finally {
    console.warn = original;
  }
});

test('auth configuration requires safe production origin, cookie mode and database', () => {
  const names = [
    'NODE_ENV',
    'FRAME_WEB_ORIGIN',
    'FRAME_AUTH_COOKIE_MODE',
    'DATABASE_URL',
  ];
  const previous = Object.fromEntries(
    names.map((name) => [name, process.env[name]]),
  );
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.FRAME_WEB_ORIGIN;
    delete process.env.FRAME_AUTH_COOKIE_MODE;
    delete process.env.DATABASE_URL;
    assert.throws(() => new AuthConfig());
    process.env.FRAME_WEB_ORIGIN = 'http://example.com';
    process.env.FRAME_AUTH_COOKIE_MODE = 'secure';
    process.env.DATABASE_URL = 'postgresql://localhost/db';
    assert.throws(() => new AuthConfig());
    process.env.FRAME_WEB_ORIGIN = 'https://example.com';
    process.env.FRAME_AUTH_COOKIE_MODE = 'local';
    assert.throws(() => new AuthConfig());
    process.env.FRAME_AUTH_COOKIE_MODE = 'secure';
    assert.equal(new AuthConfig().cookie, '__Host-frame_session');
    process.env.NODE_ENV = 'development';
    process.env.FRAME_WEB_ORIGIN = 'http://example.com';
    process.env.FRAME_AUTH_COOKIE_MODE = 'local';
    assert.throws(() => new AuthConfig());
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});

test('concurrent logins create independent session digests', async () => {
  const password = 'test password';
  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
  const user = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'test@example.com',
    displayName: 'Test',
    deletedAt: null,
    passwordHash,
    identities: [],
  };
  const sessions = [];
  const tx = {
    $queryRaw: async (strings) =>
      strings[0].includes('set_config') ? [] : [{ id: user.id }],
    user: { findFirst: async () => user },
    session: { create: async ({ data }) => sessions.push(data) },
  };
  const service = new AuthService({
    client: {
      user: { findUnique: async () => user },
      $transaction: async (work) => work(tx),
    },
  });
  const start = Date.now();
  const results = await Promise.all([
    service.login({ email: user.email, password }),
    service.login({ email: user.email, password }),
  ]);
  assert.notEqual(results[0].token, results[1].token);
  assert.equal(sessions.length, 2);
  for (let i = 0; i < 2; i++) {
    assert.equal(Buffer.from(results[i].token, 'base64url').length, 32);
    assert.ok(
      sessions.some(
        (session) =>
          session.tokenHash ===
          createHash('sha256').update(results[i].token).digest('hex'),
      ),
    );
    assert.ok(sessions[i].expiresAt.getTime() >= start + 7 * 86400000);
    assert.ok(sessions[i].expiresAt.getTime() <= Date.now() + 7 * 86400000);
  }
});

test('HTTP auth errors distinguish duplicate email from session uniqueness and outages', async () => {
  const password = 'twelve chars!';
  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
  const user = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'test@example.com',
    displayName: 'Test',
    deletedAt: null,
    passwordHash,
    identities: [],
  };
  const unique = { code: 'P2002', meta: { secret: 'sensitive-prisma-detail' } };
  let mode = 'duplicate';
  let app;
  let db;
  let saved;
  try {
    app = await createApp();
    db = app.get(DatabaseService);
    saved = db.client;
    db.client = {
      user: {
        findUnique: async ({ where }) => {
          assert.equal(where.email, 'test@example.com');
          if (mode === 'outage') throw new Error('sensitive-db-detail');
          return user;
        },
      },
      $transaction: async (work) =>
        work({
          $queryRaw: async (strings) =>
            strings[0].includes('set_config') ? [] : [{ id: user.id }],
          user: {
            create: async ({ data }) => {
              assert.equal(data.email, 'test@example.com');
              if (mode === 'duplicate') throw unique;
              return user;
            },
            findFirst: async () => user,
          },
          session: {
            create: async () => {
              throw unique;
            },
          },
        }),
    };
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    const send = async (path, body) =>
      fetch(base + '/api/v1/auth/' + path, {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'content-type': 'application/json',
          'x-frame-client': 'web',
        },
        body: JSON.stringify(body),
      });
    const register = {
      email: ' TEST@EXAMPLE.COM ',
      password,
      displayName: 'Test',
    };
    const login = { email: 'test@example.com', password };
    for (const [nextMode, path, body, status, code] of [
      ['duplicate', 'register', register, 409, 'CONFLICT'],
      ['session', 'register', register, 500, 'INTERNAL_ERROR'],
      ['session', 'login', login, 500, 'INTERNAL_ERROR'],
      ['outage', 'login', login, 503, 'HTTP_ERROR'],
    ]) {
      mode = nextMode;
      const response = await send(path, body);
      assert.equal(response.status, status);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      assert.equal(response.headers.get('set-cookie'), null);
      const result = await response.json();
      assert.equal(result.error.code, code);
      assert.deepEqual(Object.keys(result.error).sort(), [
        'code',
        'message',
        'requestId',
      ]);
      assert.doesNotMatch(
        JSON.stringify(result),
        /P2002|sensitive|twelve chars|tokenHash|Prisma/,
      );
    }
  } finally {
    if (db) db.client = saved;
    await app?.close();
  }
});

test('matched auth handlers share limits across route aliases and private errors stay private', async () => {
  const names = [
    'NODE_ENV',
    'FRAME_WEB_ORIGIN',
    'FRAME_AUTH_COOKIE_MODE',
    'DATABASE_URL',
  ];
  const previous = Object.fromEntries(
    names.map((name) => [name, process.env[name]]),
  );
  let app;
  try {
    process.env.NODE_ENV = 'test';
    delete process.env.FRAME_WEB_ORIGIN;
    delete process.env.FRAME_AUTH_COOKIE_MODE;
    delete process.env.DATABASE_URL;
    app = await createApp();
    await app.listen(0, '127.0.0.1');
    const origin = await app.getUrl();
    const headers = {
      origin: 'http://localhost:3000',
      'content-type': 'application/json',
      'x-frame-client': 'web',
    };
    for (const [paths, body] of [
      [
        [
          'auth/login',
          'auth/login/',
          'AUTH/LOGIN',
          'auth/LOGIN/',
          'auth/login',
          'AUTH/login/',
        ],
        { email: 'test@example.com', password: 'test' },
      ],
      [
        [
          'auth/register',
          'auth/register/',
          'AUTH/REGISTER',
          'auth/REGISTER/',
          'auth/register',
          'AUTH/register/',
        ],
        {
          email: 'test@example.com',
          password: 'twelve chars!',
          displayName: 'Test',
        },
      ],
    ]) {
      const statuses = [];
      for (const path of paths) {
        const response = await fetch(`${origin}/api/v1/${path}`, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
        });
        statuses.push(response.status);
        assert.equal(
          response.headers.get('cache-control'),
          'private, no-store',
        );
      }
      assert.deepEqual(statuses, [503, 503, 503, 503, 503, 429]);
    }
    for (const path of ['me', 'me/', 'ME', 'ME/']) {
      const response = await fetch(`${origin}/api/v1/${path}`);
      assert.equal(response.status, 401);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      const body = await response.json();
      assert.deepEqual(Object.keys(body), ['error']);
      assert.deepEqual(Object.keys(body.error).sort(), [
        'code',
        'message',
        'requestId',
      ]);
    }
  } finally {
    await app?.close();
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});
