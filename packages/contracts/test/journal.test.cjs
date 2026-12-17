const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkOpenApi } = require('../scripts/openapi.cjs');
const c = require('@frame/contracts');
test('journal contracts enforce independent scores, Unicode text and supported history queries', async () => {
  for (const score of [1, 10])
    assert.equal(c.ratingInputSchema.safeParse({ score }).success, true);
  for (const score of [0, 11, 1.5, '8'])
    assert.equal(c.ratingInputSchema.safeParse({ score }).success, false);
  assert.equal(
    c.ratingInputSchema.safeParse({ score: 8, userId: 'x' }).success,
    false,
  );
  for (const id of ['0', '-1', '2147483648', '1.2'])
    assert.equal(
      c.movieParamsSchema.safeParse({ tmdbMovieId: id }).success,
      false,
    );
  for (const body of ['', '  \n  ', 'x'.repeat(5001), '\u0000', '\ud800'])
    assert.equal(c.reviewInputSchema.safeParse({ body }).success, false);
  assert.equal(
    c.reviewInputSchema.parse({ body: '  hello\nworld  ' }).body,
    'hello\nworld',
  );
  assert.equal(
    c.reviewInputSchema.safeParse({ body: '😀'.repeat(5000) }).success,
    true,
  );
  assert.equal(
    c.reviewInputSchema.safeParse({ body: '😀'.repeat(5001) }).success,
    false,
  );
  assert.equal(
    c.journalHistoryQuerySchema.safeParse({ page: '500', sort: 'score' })
      .success,
    true,
  );
  assert.equal(
    c.journalHistoryQuerySchema.safeParse({ page: '501' }).success,
    false,
  );
  assert.equal(
    c.reviewHistoryQuerySchema.safeParse({ sort: 'score' }).success,
    false,
  );
  assert.equal(
    c.journalHistoryQuerySchema.safeParse({ unknown: '1' }).success,
    false,
  );
  const document = await checkOpenApi();
  for (const path of [
    '/api/v1/me/journal/{tmdbMovieId}',
    '/api/v1/me/ratings',
    '/api/v1/me/ratings/{tmdbMovieId}',
    '/api/v1/me/reviews',
    '/api/v1/me/reviews/{tmdbMovieId}',
  ])
    assert.ok(document.paths[path]);
});
