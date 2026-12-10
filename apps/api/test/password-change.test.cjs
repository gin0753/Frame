const { test } = require('node:test');
const assert = require('node:assert/strict');
const argon2 = require('argon2');
const { AuthService } = require('../dist/auth/auth.service');
const { MutationGuard } = require('../dist/auth/mutation.guard');
const { Prisma } = require('../dist/generated/prisma/client');
const { UsersController } = require('../dist/users/users.controller');
const input = {
  currentPassword: 'old password value',
  newPassword: 'new password value',
};

test('controller clears the configured secure cookie only after confirmed commit and never on failure', async () => {
  const calls = [];
  let commit;
  const pending = new Promise((resolve) => {
    commit = resolve;
  });
  const controller = new UsersController(
    {},
    {
      changePassword: async (user, session, body) => {
        assert.equal(user, 'user');
        assert.equal(session, 'session');
        assert.equal(body, input);
        await pending;
      },
    },
    { cookie: '__Host-frame_session', secure: true },
  );
  const request = { frameUser: { id: 'user' }, frameSessionId: 'session' };
  const response = { clearCookie: (...args) => calls.push(args) };
  const result = controller.changePassword(request, input, response);
  assert.equal(calls.length, 0);
  commit();
  assert.equal(await result, undefined);
  assert.deepEqual(calls, [
    [
      '__Host-frame_session',
      { httpOnly: true, secure: true, sameSite: 'lax', path: '/' },
    ],
  ]);
  controller.auth.changePassword = async () => {
    throw new Error('commit failed');
  };
  await assert.rejects(controller.changePassword(request, input, response));
  assert.equal(calls.length, 1);
});

test('password change shares bounded password work with login/registration and releases capacity on failure', async () => {
  const hash = await argon2.hash(input.currentPassword);
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let reservations = 0;
  let ready;
  const allReady = new Promise((resolve) => {
    ready = resolve;
  });
  const verify = argon2.verify;
  const service = new AuthService({
    client: {
      user: {
        findUnique: async () => ({ passwordHash: hash, deletedAt: null }),
      },
    },
  });
  argon2.verify = async () => {
    if (++reservations === 4) ready();
    await gate;
    return false;
  };
  const pending = Array.from({ length: 4 }, () =>
    service.changePassword('user', 'session', input).catch((error) => error),
  );
  try {
    await allReady;
    assert.equal(service.running, 4);
    await assert.rejects(service.changePassword('user', 'session', input), {
      status: 503,
    });
    await assert.rejects(
      service.register({
        email: 'test@example.com',
        displayName: 'Test',
        password: input.newPassword,
      }),
      { status: 503 },
    );
    await assert.rejects(
      service.login({
        email: 'test@example.com',
        password: input.currentPassword,
      }),
      { status: 503 },
    );
  } finally {
    release();
    await Promise.all(pending);
    argon2.verify = verify;
  }
  assert.equal(service.running, 0);
  assert.equal(reservations, 4);
});

test('verification and hashing finish outside transactions; all writes use one transaction client', async () => {
  const hash = await argon2.hash(input.currentPassword);
  let updated,
    revoked = false,
    statements = [],
    transactions = 0;
  const tx = {
    $queryRaw: async (parts) => {
      statements.push(parts.join('?'));
      return parts[0].includes('set_config') ? [] : [{ id: 'id' }];
    },
    user: {
      findFirst: async ({ where }) => {
        assert.equal(where.passwordHash, hash);
        return { id: 'id' };
      },
      update: async ({ data }) => {
        assert.equal(
          await argon2.verify(data.passwordHash, input.newPassword),
          true,
        );
        updated = data;
      },
    },
    session: {
      deleteMany: async ({ where }) => {
        assert.deepEqual(where, { userId: 'user' });
        revoked = true;
      },
    },
  };
  const service = new AuthService({
    schema: 'isolated',
    client: {
      user: {
        findUnique: async () => ({ passwordHash: hash, deletedAt: null }),
      },
      $transaction: async (work, options) => {
        transactions++;
        assert.equal(service.running, 0);
        assert.equal(options.isolationLevel, 'ReadCommitted');
        return work(tx);
      },
    },
  });
  await assert.rejects(
    service.changePassword('user', 'session', {
      ...input,
      currentPassword: 'wrong',
    }),
    (error) =>
      error.status === 400 && error.code === 'INVALID_CURRENT_PASSWORD',
  );
  await assert.rejects(
    service.changePassword('user', 'session', {
      currentPassword: input.currentPassword,
      newPassword: input.currentPassword,
    }),
    (error) => error.status === 400 && error.code === 'PASSWORD_UNCHANGED',
  );
  assert.equal(transactions, 0);
  await service.changePassword('user', 'session', input);
  assert.equal(transactions, 1);
  assert.equal(revoked, true);
  assert.deepEqual(Object.keys(updated), ['passwordHash']);
  assert.ok(
    statements[1].includes('"User"') && statements[1].includes('FOR UPDATE'),
  );
  assert.ok(
    statements[2].includes('"Session"') && statements[2].includes('FOR UPDATE'),
  );
  assert.ok(
    statements[3].includes('clock_timestamp()') &&
      !statements[3].includes('FOR UPDATE'),
  );
});

test('password change rejects Google-only, invalidated accounts and sessions; unexpected faults are not 503', async () => {
  for (const record of [
    null,
    { deletedAt: new Date(), passwordHash: 'hash' },
    { deletedAt: null, passwordHash: null },
  ]) {
    const service = new AuthService({
      client: { user: { findUnique: async () => record } },
    });
    await assert.rejects(service.changePassword('user', 'session', input), {
      status: record && !record.deletedAt ? 403 : 401,
    });
  }
  for (const error of [
    new Error('private internal detail'),
    new Prisma.PrismaClientKnownRequestError('private outage', {
      code: 'P1001',
      clientVersion: 'test',
    }),
  ]) {
    const service = new AuthService({
      client: {
        user: {
          findUnique: async () => {
            throw error;
          },
        },
      },
    });
    await assert.rejects(
      service.changePassword('user', 'session', input),
      (actual) =>
        error.code === 'P1001' ? actual.status === 503 : actual === error,
    );
  }
});

test('password-change rate limits are independent, expire, and remain fail-closed at capacity', () => {
  let policy = 'password-change',
    now = 100000;
  const clock = Date.now;
  Date.now = () => now;
  const guard = new MutationGuard(
    { origin: 'http://localhost:3000' },
    { get: () => policy },
  );
  const call = (id, address) =>
    guard.canActivate({
      getHandler: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          frameUser: { id },
          socket: { remoteAddress: address },
          get: (key) =>
            ({ origin: 'http://localhost:3000', 'x-frame-client': 'web' })[key],
          is: () => true,
        }),
      }),
    });
  try {
    for (let i = 0; i < 5; i++) assert.equal(call('same', `source-${i}`), true);
    assert.throws(() => call('same', 'new-source'), { status: 429 });
    for (let i = 0; i < 20; i++)
      assert.equal(call(`user-${i}`, 'shared-source'), true);
    assert.throws(() => call('new-user', 'shared-source'), { status: 429 });
    policy = 'profile';
    assert.equal(call('same', 'shared-source'), true);
    policy = 'login';
    assert.equal(call('same', 'shared-source'), true);
    policy = 'register';
    assert.equal(call('same', 'shared-source'), true);
    policy = 'password-change';
    now += 60000;
    assert.equal(call('same', 'shared-source'), true);
    for (let i = guard.attempts.size; i < 10000; i++)
      guard.attempts.set(`seed-${i}`, { count: 0, until: now + 60000 });
    assert.throws(() => call('brand-new', 'brand-new'), { status: 429 });
    assert.equal(guard.attempts.size, 10000);
    assert.ok(guard.attempts.has('password-change:account:same'));
  } finally {
    Date.now = clock;
  }
});
