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
