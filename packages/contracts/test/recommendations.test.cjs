const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkOpenApi } = require('../scripts/openapi.cjs');
const {
  recommendationQuerySchema: query,
  recommendationResponseSchema: response,
  recommendationReasonSchema: reason,
} = require('@frame/contracts');
test('recommendation query is strict with default 12 and range 1–24', () => {
  assert.deepEqual(query.parse({}), { sourcePage: '1', limit: '12' });
  for (const limit of ['1', '12', '24'])
    assert.equal(query.safeParse({ limit }).success, true);
  for (const limit of ['0', '25', '01', '1.5', '', 12, ['12']])
    assert.equal(query.safeParse({ limit }).success, false);
  assert.equal(query.safeParse({ userId: 'other' }).success, false);
});
test('optional exclusions allow up to 72 unique movie IDs and reject malformed/unbounded inputs', () => {
  for (const excludeIds of [
    '',
    '2147483647',
    '3,1',
    Array.from({ length: 72 }, (_, i) => i + 1).join(','),
  ])
    assert.equal(query.safeParse({ excludeIds }).success, true);
  for (const excludeIds of [
    '0',
    '-1',
    '01',
    '1,1',
    '1,',
    '1,,2',
    '1.5',
    '1e3',
    '1, 2',
    '2147483648',
    ['1', '2'],
    Array.from({ length: 73 }, (_, i) => i + 1).join(','),
  ])
    assert.equal(
      query.safeParse({ excludeIds }).success,
      false,
      String(excludeIds),
    );
});

test('recommendation responses and evidence variants reject leaks and malformed items', () => {
  const empty = {
    items: [],
    limit: 12,
    mode: 'generic',
    completeness: 'partial',
    nextSourcePage: 1,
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
  const exclusions = operation.parameters.find((p) => p.name === 'excludeIds');
  assert.equal(exclusions.required, false);
  assert.equal(exclusions.schema.maxLength, 791);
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

test('source pages and continuation are strictly bounded, without changing the 72-ID ceiling', () => {
  for (const sourcePage of ['1', '2', '3'])
    assert.equal(query.parse({ sourcePage }).sourcePage, sourcePage);
  for (const sourcePage of ['0', '4', '01', '1.5', 2, ['2']])
    assert.equal(query.safeParse({ sourcePage }).success, false);
  const empty = {
    items: [],
    limit: 24,
    mode: 'generic',
    completeness: 'complete',
  };
  for (const nextSourcePage of [null, 1, 2, 3])
    assert.equal(
      response.safeParse({ ...empty, nextSourcePage }).success,
      true,
    );
  for (const nextSourcePage of [0, 4, '2', undefined])
    assert.equal(
      response.safeParse({ ...empty, nextSourcePage }).success,
      false,
    );
});
