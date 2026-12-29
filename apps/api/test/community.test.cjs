const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  CommunityProductionGuard,
  OptionalSessionGuard,
} = require('../dist/community/community.controller');
const { LibraryIdentityGuard } = require('../dist/library/library.controller');

test('community viewer reads require the matching expected account and unscoped reads stay public', async () => {
  const a = '11111111-1111-4111-8111-111111111111';
  const b = '22222222-2222-4222-8222-222222222222';
  let expected,
    calls = 0;
  const request = { get: () => expected, headers: {} };
  const context = { switchToHttp: () => ({ getRequest: () => request }) };
  const guard = new OptionalSessionGuard(
    {
      canActivate: async () => {
        calls++;
        request.frameUser = { id: a };
      },
    },
    new LibraryIdentityGuard(),
  );
  assert.equal(await guard.canActivate(context), true);
  assert.equal(calls, 0);
  assert.equal(request.frameUser, undefined);
  expected = b;
  request.headers['x-frame-expected-user-id'] = b;
  await assert.rejects(guard.canActivate(context), { status: 401 });
  expected = a;
  request.headers['x-frame-expected-user-id'] = a;
  assert.equal(await guard.canActivate(context), true);
});
const {
  communityReviewInputSchema,
  communityListQuerySchema,
} = require('@frame/contracts');

test('community inputs enforce rating, length, pagination and normalization', () => {
  assert.deepEqual(
    communityReviewInputSchema.parse({
      rating: 10,
      body: ' text ',
      spoiler: false,
    }),
    { rating: 10, body: 'text', spoiler: false },
  );
  for (const rating of [0, 11, 1.5])
    assert.equal(
      communityReviewInputSchema.safeParse({
        rating,
        body: 'x',
        spoiler: false,
      }).success,
      false,
    );
  assert.equal(
    communityReviewInputSchema.safeParse({
      rating: 1,
      body: ' '.repeat(10),
      spoiler: false,
    }).success,
    false,
  );
  assert.equal(
    communityReviewInputSchema.safeParse({
      rating: 1,
      body: 'x'.repeat(5001),
      spoiler: false,
    }).success,
    false,
  );
  assert.equal(
    communityListQuerySchema.safeParse({ limit: '11' }).success,
    false,
  );
  assert.equal(
    communityListQuerySchema.safeParse({ sort: 'invalid' }).success,
    false,
  );
});
test('community is unavailable in production with no override', () => {
  const old = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    assert.throws(() => new CommunityProductionGuard().canActivate(), {
      status: 503,
    });
  } finally {
    if (old === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = old;
  }
});
