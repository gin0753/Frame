const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ServiceUnavailableException } = require('@nestjs/common');
const { EmailActionService } = require('../dist/auth/email-action.service');
const { safeError } = require('../dist/common/safe-exception.filter');
const { MutationGuard } = require('../dist/auth/mutation.guard');
const { performance } = require('node:perf_hooks');
function fixture() {
  const user = {
    id: 'synthetic',
    passwordHash: 'synthetic hash',
    emailVerifiedAt: null,
  };
  const calls = { send: 0, cleanup: 0, publish: 0 };
  const tx = {
    registrationTransaction: { deleteMany: async () => ({ count: 0 }) },
    $queryRaw: async () => [{ id: user.id }],
    user: { findUniqueOrThrow: async () => user },
    emailActionToken: {
      deleteMany: async () => {
        calls.cleanup++;
        throw new Error('synthetic cleanup fault');
      },
      upsert: async () => {
        calls.publish++;
      },
    },
    $executeRaw: async () => 0,
  };
  const client = {
    user: {
      findUnique: async () => ({ id: user.id }),
      create: async () => user,
      findUniqueOrThrow: async () => user,
    },
    emailActionToken: { findUnique: async () => null },
    $transaction: async (work) => work(tx),
  };
  const mail = {
    available: true,
    mode: 'mailpit',
    send: async () => {
      calls.send++;
    },
  };
  const service = new EmailActionService(
    { client, schema: 'public' },
    { hashPassword: async () => 'synthetic' },
    mail,
  );
  const diagnostics = [];
  service.logger.warn = (value) => diagnostics.push(value);
  return { service, client, tx, mail, user, calls, diagnostics };
}
test('only a database-confirmed verified duplicate becomes a typed registration conflict', async () => {
  const f = fixture();
  const input = { email: 'synthetic@example.test', displayName: 'Synthetic' };
  f.client.user.create = async () => {
    throw { code: 'P2002' };
  };
  f.client.user.findUnique = async () => ({ emailVerifiedAt: new Date() });
  await assert.rejects(f.service.register(input), {
    status: 409,
    code: 'EMAIL_ALREADY_REGISTERED',
  });
  assert.deepEqual(f.calls, { send: 0, cleanup: 0, publish: 0 });
  f.client.user.create = async () => {
    throw { code: 'P2003' };
  };
  await assert.rejects(f.service.register(input), { code: 'P2003' });
});

test('delivery plus cleanup failure cannot mask the generic acknowledgement or touch existing tokens', async () => {
  const f = fixture();
  f.mail.send = async () => {
    throw new ServiceUnavailableException('private provider detail');
  };
  const started = performance.now();
  assert.deepEqual(await f.service.request('synthetic@example.test', 'reset'), {
    status: 'accepted',
  });
  assert.ok(performance.now() - started >= 2450);
  assert.deepEqual(f.calls, { send: 0, cleanup: 0, publish: 0 });
  assert.deepEqual(f.diagnostics, [
    {
      event: 'email_action_unavailable',
      operation: 'request',
      reason: 'delivery',
    },
  ]);
});
test('registration response floor includes account creation instead of adding another 2.5 seconds', async (t) => {
  const f = fixture();
  let now = 0,
    finished = false;
  t.mock.method(performance, 'now', () => now);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  f.client.user.create = async () => {
    now += 700;
    return 'synthetic';
  };
  const pending = f.service
    .register({
      email: 'synthetic@example.test',
      password: 'synthetic',
      displayName: 'Synthetic',
    })
    .then(() => {
      finished = true;
    });
  await new Promise(setImmediate);
  t.mock.timers.tick(1799);
  await Promise.resolve();
  assert.equal(finished, false);
  t.mock.timers.tick(1);
  await new Promise(setImmediate);
  assert.equal(
    finished,
    true,
    'remaining response floor is 1800ms after 700ms of setup',
  );
  await pending;
  assert.equal(f.calls.send, 1);
  assert.equal(f.calls.publish, 1);
});
test('sanitized email diagnostics remain visible when Nest application logging is disabled', () => {
  const { Logger } = require('@nestjs/common');
  const service = new EmailActionService({}, {}, {});
  const original = console.warn;
  const messages = [];
  try {
    Logger.overrideLogger(false);
    console.warn = (value) => messages.push(value);
    service.logger.warn({
      event: 'email_action_unavailable',
      operation: 'request',
      reason: 'delivery',
    });
    assert.deepEqual(
      messages.map((value) => JSON.parse(value)),
      [
        {
          event: 'email_action_unavailable',
          operation: 'request',
          reason: 'delivery',
        },
      ],
    );
  } finally {
    console.warn = original;
  }
});
test('unknown and ineligible accounts share acknowledgement and response floor without sending', async () => {
  const f = fixture();
  f.client.user.findUnique = async () => null;
  const started = performance.now();
  assert.deepEqual(await f.service.request('unknown@example.test', 'reset'), {
    status: 'accepted',
  });
  assert.ok(performance.now() - started >= 2450);
  assert.equal(f.calls.send, 0);
  f.client.user.findUnique = async () => ({ id: f.user.id });
  f.user.passwordHash = null;
  assert.deepEqual(await f.service.request('google@example.test', 'reset'), {
    status: 'accepted',
  });
  assert.equal(f.calls.send, 0);
});
test('initial lookup infrastructure failure is sanitized and classified, not leaked', async () => {
  const f = fixture();
  f.client.user.findUnique = async () => {
    throw Object.assign(new Error('private database detail'), {
      code: 'P2024',
    });
  };
  await assert.rejects(
    f.service.request('synthetic@example.test', 'reset'),
    (error) =>
      safeError(error).statusCode === 503 && !error.message.includes('private'),
  );
  assert.deepEqual(f.diagnostics, [
    {
      event: 'email_action_unavailable',
      operation: 'request',
      reason: 'database',
      code: 'P2024',
    },
  ]);
});
test('registration, consumption and status map only expected infrastructure errors', async () => {
  const f = fixture();
  const fault = () => {
    throw Object.assign(new Error('private detail'), { code: 'ECONNREFUSED' });
  };
  f.client.user.create = fault;
  f.client.emailActionToken.findUnique = fault;
  f.client.user.findUniqueOrThrow = fault;
  for (const work of [
    () =>
      f.service.register({
        email: 'synthetic@example.test',
        password: 'synthetic',
        displayName: 'Synthetic',
      }),
    () => f.service.consume('a'.repeat(43), 'reset', 'synthetic'),
    () => f.service.status('synthetic'),
  ])
    await assert.rejects(work(), { status: 503 });
  const bug = new TypeError('synthetic programming defect');
  f.client.user.create = () => {
    throw bug;
  };
  await assert.rejects(
    f.service.register({}),
    (error) => error === bug && safeError(error).statusCode === 500,
  );
  const constraint = Object.assign(new Error('constraint'), { code: 'P2003' });
  f.client.emailActionToken.findUnique = () => {
    throw constraint;
  };
  await assert.rejects(
    f.service.consume('a'.repeat(43), 'reset', 'synthetic'),
    (error) => error === constraint && safeError(error).statusCode === 500,
  );
  const misuse = Object.assign(new Error('transaction misuse'), {
    code: 'P2028',
    meta: { error: 'Invalid transaction handle' },
  });
  f.client.emailActionToken.findUnique = () => {
    throw misuse;
  };
  await assert.rejects(
    f.service.consume('a'.repeat(43), 'reset', 'synthetic'),
    (error) => error === misuse,
  );
  f.client.emailActionToken.findUnique = () => {
    throw Object.assign(new Error('private'), {
      code: 'P2028',
      meta: { error: 'A query cannot be executed on an expired transaction.' },
    });
  };
  await assert.rejects(
    f.service.consume('a'.repeat(43), 'reset', 'synthetic'),
    { status: 503 },
  );
});
test('credential changes during delivery prevent publication without retaining a user lock', async () => {
  const f = fixture();
  f.mail.send = async () => {
    f.user.passwordHash = 'replacement hash';
  };
  await f.service.request('synthetic@example.test', 'reset');
  assert.equal(f.calls.publish, 0);
});
test('unexpected delivery programming errors remain genuine sanitized internal errors', async () => {
  const f = fixture();
  const bug = new TypeError('synthetic programming defect');
  f.mail.send = async () => {
    throw bug;
  };
  await assert.rejects(
    f.service.request('synthetic@example.test', 'reset'),
    (error) => error === bug && safeError(error).statusCode === 500,
  );
  assert.equal(f.calls.publish, 0);
  assert.deepEqual(f.diagnostics, []);
});
test('shared Resend request budget is reserved before lookup regardless of eligibility', async () => {
  const f = fixture();
  f.mail.mode = 'resend';
  f.service.budget = { count: 89, until: Date.now() + 60000 };
  f.client.user.findUnique = async () => null;
  await f.service.request('unknown@example.test', 'verify');
  await assert.rejects(f.service.request('synthetic@example.test', 'reset'), {
    status: 429,
  });
  await assert.rejects(f.service.request('unknown@example.test', 'verify'), {
    status: 429,
  });
  assert.equal(f.calls.send, 0);
});
test('mailbox throttling spans verification, recovery and registration', () => {
  let policy = 'email-verify';
  const guard = new MutationGuard(
    { origin: 'http://localhost:3000' },
    { get: () => policy },
  );
  const request = {
    body: { email: 'synthetic@example.test' },
    socket: { remoteAddress: '127.0.0.1' },
    get: (name) =>
      name === 'origin'
        ? 'http://localhost:3000'
        : name === 'x-frame-client'
          ? 'web'
          : undefined,
    is: () => true,
  };
  const context = {
    getHandler: () => null,
    switchToHttp: () => ({ getRequest: () => request }),
  };
  for (const value of ['email-verify', 'email-reset']) {
    policy = value;
    for (let n = 0; n < 3; n++) assert.equal(guard.canActivate(context), true);
  }
  policy = 'register';
  request.body = {
    email: ' Synthetic@EXAMPLE.test ',
    displayName: 'Synthetic',
    password: 'synthetic',
  };
  assert.throws(() => guard.canActivate(context), { status: 429 });
});
