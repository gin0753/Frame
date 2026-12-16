const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, createHash } = require('node:crypto');
const { UsersService } = require('../dist/users/users.service');
const { UsersModule } = require('../dist/users/users.module');
const { MutationGuard } = require('../dist/auth/mutation.guard');
const { Prisma } = require('../dist/generated/prisma/client');
const { createApp } = require('../dist/main');
const { NestFactory } = require('@nestjs/core');
const { DatabaseService } = require('../dist/database/database.service');
const { authResponseSchema } = require('@frame/contracts');
const base = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'fan@example.com',
  displayName: 'Fan',
  passwordHash: 'private',
  deletedAt: null,
  identities: [],
};
test('account intent precondition rejects a changed cookie identity before work or rate accounting', () => {
  for (const policy of ['profile', 'password-change']) {
    const guard = new MutationGuard(
      { origin: 'http://localhost:3000' },
      { get: () => policy },
    );
    const call = (expected) =>
      guard.canActivate({
        getHandler: () => ({}),
        switchToHttp: () => ({
          getRequest: () => ({
            frameUser: { id: base.id },
            socket: { remoteAddress: 'local' },
            is: () => true,
            get: (key) =>
              ({
                origin: 'http://localhost:3000',
                'x-frame-client': 'web',
                'x-frame-user': expected,
              })[key],
          }),
        }),
      });
    assert.throws(() => call('22222222-2222-4222-8222-222222222222'), {
      status: 401,
    });
    assert.equal(guard.attempts.size, 0);
    assert.equal(call(base.id), true);
    assert.equal(
      call(undefined),
      true,
      'legacy current-cookie API semantics remain compatible',
    );
  }
});

test('UsersService writes only the active authenticated user name and reads confirmed state', async () => {
  for (const passwordHash of ['private', null]) {
    const user = {
      ...base,
      passwordHash,
      identities: passwordHash ? [] : [{ provider: 'google' }],
    };
    let writes = 0;
    const service = new UsersService({
      client: {
        user: {
          updateMany: async ({ where, data }) => {
            assert.deepEqual(where, {
              id: base.id,
              deletedAt: null,
              displayName: { not: 'New Fan' },
            });
            assert.deepEqual(data, { displayName: 'New Fan' });
            if (user.displayName === data.displayName) return { count: 0 };
            user.displayName = data.displayName;
            writes++;
            return { count: 1 };
          },
          findFirst: async ({ where, select }) => {
            assert.deepEqual(where, { id: base.id, deletedAt: null });
            assert.deepEqual(select.identities, {
              select: { provider: true, avatarUrl: true },
            });
            return user;
          },
        },
      },
    });
    const result = await service.updateProfile(base.id, {
      displayName: 'New Fan',
    });
    assert.equal(result.displayName, 'New Fan');
    assert.deepEqual(result.authentication, {
      providers: [passwordHash ? 'password' : 'google'],
      canChangePassword: Boolean(passwordHash),
    });
    assert.equal(
      (await service.updateProfile(base.id, { displayName: 'New Fan' }))
        .displayName,
      'New Fan',
    );
    assert.equal(writes, 1);
    assert.deepEqual(authResponseSchema.parse({ user: result }), {
      user: result,
    });
    assert.doesNotMatch(
      JSON.stringify(result),
      /private|passwordHash|subject|tokenHash/,
    );
  }
});

test('UsersService rejects missing/ineligible users and does not return a pre-write snapshot', async () => {
  const service = new UsersService({
    client: {
      user: {
        updateMany: async () => ({ count: 0 }),
        findFirst: async () => null,
      },
    },
  });
  await assert.rejects(service.updateProfile(base.id, { displayName: 'New' }), {
    status: 401,
  });
  const concurrent = new UsersService({
    client: {
      user: {
        updateMany: async () => ({ count: 0 }),
        findFirst: async () => ({ ...base, displayName: 'Concurrent winner' }),
      },
    },
  });
  assert.equal(
    (await concurrent.updateProfile(base.id, { displayName: 'Fan' }))
      .displayName,
    'Concurrent winner',
  );
});

test('UsersService maps recognized database unavailability but preserves unexpected faults', async () => {
  await assert.rejects(
    new UsersService({}).updateProfile(base.id, { displayName: 'New' }),
    { status: 503 },
  );
  for (const code of ['P1001', 'P2024']) {
    const error = new Prisma.PrismaClientKnownRequestError(
      'private dependency detail',
      { code, clientVersion: 'test' },
    );
    const service = new UsersService({
      client: {
        user: {
          updateMany: async () => {
            throw error;
          },
        },
      },
    });
    await assert.rejects(
      service.updateProfile(base.id, { displayName: 'New' }),
      { status: 503 },
    );
  }
  const error = new Error('private unexpected detail');
  const service = new UsersService({
    client: {
      user: {
        updateMany: async () => {
          throw error;
        },
      },
    },
  });
  await assert.rejects(
    service.updateProfile(base.id, { displayName: 'New' }),
    (actual) => actual === error,
  );
});

test('profile limits independently bound accounts and socket addresses, expire, and isolate auth quotas', () => {
  const now = Date.now;
  let clock = 100000;
  Date.now = () => clock;
  try {
    let policy = 'profile';
    const guard = new MutationGuard(
      { origin: 'http://localhost:3000' },
      { get: () => policy },
    );
    const call = (id, address) =>
      guard.canActivate({
        getHandler: () => ({}),
        switchToHttp: () => ({
          getRequest: () => ({
            frameUser: id ? { id } : undefined,
            socket: { remoteAddress: address },
            get: (key) =>
              ({ origin: 'http://localhost:3000', 'x-frame-client': 'web' })[
                key
              ],
            is: () => true,
          }),
        }),
      });
    for (let i = 0; i < 10; i++)
      assert.equal(call('account', `address-${i}`), true);
    assert.throws(() => call('account', 'fresh-address'), { status: 429 });
    for (let i = 0; i < 30; i++)
      assert.equal(call(`account-${i}`, 'shared-address'), true);
    assert.throws(() => call('another-account', 'shared-address'), {
      status: 429,
    });
    assert.throws(() => call(undefined, 'source'), { status: 401 });
    clock += 60000;
    assert.equal(call('account', 'shared-address'), true);
    policy = 'login';
    for (let i = 0; i < 5; i++)
      assert.equal(call('account', 'shared-address'), true);
    assert.throws(() => call('account', 'shared-address'), { status: 429 });
    policy = 'register';
    assert.equal(call('account', 'shared-address'), true);
    policy = 'profile';
    assert.equal(call('account', 'shared-address'), true);
    assert.ok(guard.attempts.size < 10, 'expired entries are cleaned');
  } finally {
    Date.now = now;
  }
});

test('Users HTTP applies real Nest guards, strict input, private errors and canonical output', async (t) => {
  const previous = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  let app;
  try {
    // Test-only: DI failures must throw so disposable resources reach finally cleanup.
    const create = NestFactory.create;
    NestFactory.create = function (root, options) {
      return create.call(this, root, { ...options, abortOnError: false });
    };
    try {
      app = await createApp();
    } finally {
      NestFactory.create = create;
    }
    const user = { ...base };
    const token = randomBytes(32).toString('base64url');
    const digest = createHash('sha256').update(token).digest('hex');
    let session = { expiresAt: new Date(Date.now() + 60000) },
      mode = 'normal';
    let writes = 0;
    app.get(DatabaseService).client = {
      session: {
        findFirst: async ({ where }) =>
          session &&
          where.tokenHash === digest &&
          session.expiresAt > where.expiresAt.gt &&
          !user.deletedAt
            ? { user }
            : null,
      },
      user: {
        updateMany: async ({ where, data }) => {
          if (mode === 'unexpected') throw new Error('private database detail');
          if (mode === 'unavailable')
            throw new Prisma.PrismaClientKnownRequestError('private outage', {
              code: 'P1001',
              clientVersion: 'test',
            });
          if (mode === 'delete-before-write') user.deletedAt = new Date();
          if (
            where.id === user.id &&
            !user.deletedAt &&
            user.displayName !== data.displayName
          ) {
            user.displayName = data.displayName;
            writes++;
          }
          return { count: 1 };
        },
        findFirst: async () => (user.deletedAt ? null : user),
      },
      $disconnect: async () => {},
    };
    await app.listen(0, '127.0.0.1');
    const origin = await app.getUrl();
    const send = (body = { displayName: '  New Fan  ' }, overrides = {}) =>
      fetch(origin + '/api/v1/me', {
        method: 'PATCH',
        headers: {
          cookie: `frame_session=${token}`,
          origin: 'http://localhost:3000',
          'content-type': 'application/json',
          'x-frame-client': 'web',
          ...overrides,
        },
        body: JSON.stringify(body),
      });
    const error = async (response, status, code) => {
      assert.equal(response.status, status);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      assert.equal(response.headers.get('set-cookie'), null);
      const body = await response.json();
      assert.equal(body.error.code, code);
      assert.equal(body.error.requestId, response.headers.get('x-request-id'));
      assert.doesNotMatch(
        JSON.stringify(body),
        /private database|private outage|passwordHash|Prisma/,
      );
    };
    await t.test('session failures precede mutation access', async () => {
      await error(
        await send(undefined, { cookie: '' }),
        401,
        'UNAUTHENTICATED',
      );
      await error(
        await send(undefined, { cookie: 'frame_session=invalid' }),
        401,
        'UNAUTHENTICATED',
      );
      session.expiresAt = new Date(0);
      await error(await send(), 401, 'UNAUTHENTICATED');
      session = null;
      await error(await send(), 401, 'UNAUTHENTICATED');
      session = { expiresAt: new Date(Date.now() + 60000) };
      user.deletedAt = new Date();
      await error(await send(), 401, 'UNAUTHENTICATED');
      user.deletedAt = null;
      assert.equal(writes, 0);
    });
    await t.test(
      'mutation protection and unknown fields fail closed',
      async () => {
        for (const headers of [
          { origin: 'https://evil.invalid' },
          { 'x-frame-client': '' },
          { 'content-type': 'text/plain' },
        ])
          await error(await send(undefined, headers), 403, 'FORBIDDEN');
        await error(await send({ displayName: ' ' }), 400, 'VALIDATION_ERROR');
        await error(
          await send({ displayName: 'New', userId: 'victim' }),
          400,
          'VALIDATION_ERROR',
        );
        assert.equal(writes, 0);
      },
    );
    await t.test(
      'successful canonical mutation is private and does not issue a cookie',
      async () => {
        const response = await send();
        assert.equal(response.status, 200);
        assert.equal(
          response.headers.get('cache-control'),
          'private, no-store',
        );
        assert.equal(response.headers.get('set-cookie'), null);
        const body = authResponseSchema.parse(await response.json());
        assert.equal(body.user.displayName, 'New Fan');
        assert.deepEqual(body.user.authentication, {
          providers: ['password'],
          canChangePassword: true,
        });
      },
    );
    await t.test(
      'dependency failures and internal errors remain distinct',
      async () => {
        mode = 'unavailable';
        await error(await send(), 503, 'HTTP_ERROR');
        mode = 'unexpected';
        await error(await send(), 500, 'INTERNAL_ERROR');
        mode = 'delete-before-write';
        await error(await send(), 401, 'UNAUTHENTICATED');
      },
    );
    await t.test(
      'HTTP enforces independent account/address limits and fixed-window recovery',
      async () => {
        mode = 'normal';
        user.deletedAt = null;
        const limiter = app
          .select(UsersModule)
          .get(MutationGuard, { strict: true });
        limiter.attempts.clear();
        for (let i = 0; i < 10; i++) assert.equal((await send()).status, 200);
        await error(await send(), 429, 'RATE_LIMITED');
        const now = Date.now;
        try {
          const recovered = now() + 60001;
          Date.now = () => recovered;
          assert.equal((await send()).status, 200);
        } finally {
          Date.now = now;
        }
        limiter.attempts.clear();
        for (let i = 0; i < 30; i++) {
          user.id = `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`;
          assert.equal((await send()).status, 200);
        }
        user.id = base.id;
        await error(
          await send(undefined, { 'x-forwarded-for': '203.0.113.77' }),
          429,
          'RATE_LIMITED',
        );
      },
    );
  } finally {
    await app?.close();
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  }
});
