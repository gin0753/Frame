const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MutationGuard } = require('../dist/auth/mutation.guard');
const {
  communityAdministrator,
  CommunityAdministratorGuard,
} = require('../dist/community/moderation.guard');
const id = '11111111-1111-4111-8111-111111111111';
test('administrator configuration fails closed and requires verified active users', async () => {
  const previous = process.env.FRAME_COMMUNITY_ADMIN_USER_IDS;
  try {
    for (const raw of ['', id + ',broken', id + ',']) {
      process.env.FRAME_COMMUNITY_ADMIN_USER_IDS = raw;
      assert.equal(communityAdministrator(id), false);
    }
    process.env.FRAME_COMMUNITY_ADMIN_USER_IDS = id;
    assert.equal(communityAdministrator(id), true);
    const request = { frameUser: { id } },
      context = { switchToHttp: () => ({ getRequest: () => request }) };
    let actor = {
      emailVerifiedAt: null,
      emailVerificationRequired: false,
      deletedAt: null,
    };
    const guard = new CommunityAdministratorGuard({
      client: { user: { findUnique: async () => actor } },
    });
    await assert.rejects(
      guard.canActivate(context),
      (error) => error.getStatus() === 403,
    );
    actor = { ...actor, emailVerifiedAt: new Date() };
    assert.equal(await guard.canActivate(context), true);
    actor = { ...actor, deletedAt: new Date() };
    await assert.rejects(
      guard.canActivate(context),
      (error) => error.getStatus() === 403,
    );
  } finally {
    if (previous === undefined)
      delete process.env.FRAME_COMMUNITY_ADMIN_USER_IDS;
    else process.env.FRAME_COMMUNITY_ADMIN_USER_IDS = previous;
  }
});
test('report and moderation limits bound accounts and raw addresses with mutation protections', () => {
  const origin = 'http://localhost:3000';
  let policy = 'community-report';
  const guard = new MutationGuard({ origin }, { get: () => policy });
  const request = (user = id, address = '127.0.0.1') => ({
    frameUser: { id: user },
    socket: { remoteAddress: address },
    body: {},
    get: (name) =>
      ({
        origin: origin,
        'x-frame-client': 'web',
        'x-forwarded-for': Math.random().toString(),
      })[name],
    is: () => true,
  });
  const context = (req) => ({
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => ({}),
  });
  const limited = (fn) =>
    assert.throws(fn, (error) => error.getStatus() === 429);
  for (let i = 0; i < 5; i++) guard.canActivate(context(request()));
  limited(() => guard.canActivate(context(request())));
  guard.attempts.clear();
  for (let i = 0; i < 20; i++) guard.canActivate(context(request('user' + i)));
  limited(() => guard.canActivate(context(request('new-user'))));
  guard.attempts.clear();
  policy = 'community-moderation';
  for (let i = 0; i < 30; i++) guard.canActivate(context(request()));
  limited(() => guard.canActivate(context(request())));
  guard.attempts.clear();
  for (let i = 0; i < 90; i++) guard.canActivate(context(request('admin' + i)));
  limited(() => guard.canActivate(context(request('new-admin'))));
  const bad = request();
  bad.get = () => undefined;
  assert.throws(
    () => guard.canActivate(context(bad)),
    (error) => error.getStatus() === 403,
  );
});
