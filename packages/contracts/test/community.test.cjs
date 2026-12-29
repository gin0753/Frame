const { test } = require('node:test');
const assert = require('node:assert/strict');
const { generateOpenApi } = require('../scripts/openapi.cjs');

test('community OpenAPI identifies optional reads and protected mutations', () => {
  const paths = generateOpenApi().paths;
  const reviews = paths['/api/v1/movies/{tmdbMovieId}/community/reviews'];
  assert.deepEqual(reviews.get.security, [{}, { SessionCookie: [] }]);
  assert.deepEqual(reviews.post.security, [{ SessionCookie: [] }]);
  assert.equal(
    reviews.get.responses[200].headers['Cache-Control'].schema.const,
    'private, no-store',
  );
  const remove = paths['/api/v1/community/reviews/{reviewId}'].delete;
  assert.deepEqual(remove.security, [{ SessionCookie: [] }]);
  assert.ok(remove.requestBody.content['application/json']);
});

test('discussion contracts reject nested replies, validate boundaries and distinguish deleted parents', () => {
  const c = require('../dist/index.js');
  assert.equal(
    c.communityReplyInputSchema.safeParse({ body: ' x ', spoiler: false }).data
      .body,
    'x',
  );
  for (const body of ['', ' ', 'x'.repeat(1001)])
    assert.equal(
      c.communityReplyInputSchema.safeParse({ body, spoiler: false }).success,
      false,
    );
  assert.equal(
    c.communityReplyInputSchema.safeParse({
      body: 'x',
      spoiler: false,
      parentReplyId: 'nested',
    }).success,
    false,
  );
  assert.equal(
    c.communityReplyListQuerySchema.safeParse({ sort: 'top' }).success,
    false,
  );
  const paths = generateOpenApi().paths;
  assert.deepEqual(
    paths['/api/v1/community/reviews/{reviewId}/replies'].get.security,
    [{}, { SessionCookie: [] }],
  );
  assert.deepEqual(
    paths['/api/v1/community/reviews/{reviewId}/like'].put.security,
    [{ SessionCookie: [] }],
  );
  assert.ok(paths['/api/v1/community/replies/{replyId}'].delete);
  const deleted = {
    id: '11111111-1111-4111-8111-111111111111',
    state: 'DELETED',
    rating: null,
    body: null,
    authorName: null,
    spoiler: false,
    isOwn: false,
    isLiked: false,
    likeCount: 0,
    replyCount: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  assert.equal(c.communityReviewSchema.safeParse(deleted).success, true);
  assert.equal(
    c.communityReviewSchema.safeParse({
      ...deleted,
      authorName: 'Leaked author',
    }).success,
    false,
  );
});
