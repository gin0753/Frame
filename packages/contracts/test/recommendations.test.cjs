const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkOpenApi } = require('../scripts/openapi.cjs');
const {
  recommendationQuerySchema: query,
  recommendationResponseSchema: response,
  recommendationReasonSchema: reason,
} = require('@frame/contracts');
test('recommendation query is strict with default 12 and range 1–24', () => {
  assert.deepEqual(query.parse({}), { limit: '12' });
  for (const limit of ['1', '12', '24'])
    assert.equal(query.safeParse({ limit }).success, true);
  for (const limit of ['0', '25', '01', '1.5', '', 12, ['12']])
    assert.equal(query.safeParse({ limit }).success, false);
  assert.equal(query.safeParse({ userId: 'other' }).success, false);
});
test('recommendation responses and evidence variants reject leaks and malformed items', () => {
  const empty = {
    items: [],
    limit: 12,
    mode: 'generic',
    completeness: 'partial',
  };
  assert.deepEqual(response.parse(empty), empty);
  assert.equal(response.safeParse({ ...empty, score: 1 }).success, false);
  assert.equal(
    response.safeParse({ ...empty, mode: 'unavailable' }).success,
    false,
  );
  assert.equal(
    response.safeParse({
      ...empty,
      items: [{ movie: {}, reason: { code: 'GENERIC' } }],
    }).success,
    false,
  );
  assert.deepEqual(
    reason.parse({ code: 'HIGH_RATING_SEED', tmdbMovieId: 1, title: null }),
    { code: 'HIGH_RATING_SEED', tmdbMovieId: 1, title: null },
  );
  for (const value of [
    { code: 'EXPLICIT_GENRE' },
    { code: 'GENERIC', confidence: 0.99 },
    { code: 'FAVORITE_SEED', tmdbMovieId: 1, title: '' },
    { code: 'AI_MATCH' },
  ])
    assert.equal(reason.safeParse(value).success, false);
});
test('recommendation OpenAPI is authenticated, bounded and private on successes/errors', async () => {
  const doc = await checkOpenApi();
  const operation = doc.paths['/api/v1/me/recommendations'].get;
  assert.deepEqual(operation.security, [{ SessionCookie: [] }]);
  assert.ok(
    operation.parameters.some(
      (p) => p.name === 'limit' && p.schema.default === '12',
    ),
  );
  for (const value of Object.values(operation.responses))
    assert.equal(
      value.headers['Cache-Control'].schema.const,
      'private, no-store',
    );
});
