const { test } = require('node:test');
const assert = require('node:assert/strict');
const { generateOpenApi } = require('../scripts/openapi.cjs');
const {
  libraryPatchSchema,
  libraryMembershipsQuerySchema,
  libraryCollectionQuerySchema,
} = require('../dist');

test('collection query validates supported global controls', () => {
  assert.equal(
    libraryCollectionQuerySchema.safeParse({
      collection: 'watchlist',
      q: 'film',
      genreId: '7',
      sort: 'title',
    }).success,
    true,
  );
  for (const value of [
    { collection: 'favorites', sort: 'viewed' },
    { collection: 'watched', genreId: '01' },
    { collection: 'watched', sort: 'unknown' },
    { collection: 'watched', unexpected: 'x' },
  ])
    assert.equal(libraryCollectionQuerySchema.safeParse(value).success, false);
});

test('library operations document session security and private responses', () => {
  const document = generateOpenApi();
  for (const [path, method] of [
    ['/api/v1/me/library', 'get'],
    ['/api/v1/me/library/memberships', 'get'],
    ['/api/v1/me/library/{tmdbMovieId}', 'patch'],
  ]) {
    const operation = document.paths[path][method];
    assert.deepEqual(operation.security, [{ SessionCookie: [] }]);
    assert.equal(
      operation.responses[200].headers['Cache-Control'].schema.const,
      'private, no-store',
    );
  }
});

test('library patches validate explicit fields and calendar dates', () => {
  for (const value of [
    { inWatchlist: true },
    { isFavorite: false },
    { isWatched: true },
    { viewedOn: null },
    { isWatched: true, viewedOn: '2020-02-29' },
  ])
    assert.equal(libraryPatchSchema.safeParse(value).success, true);
  for (const value of [
    {},
    { userId: 'other' },
    { isFavorite: null },
    { viewedOn: '2021-02-29' },
    { viewedOn: '9999-01-01' },
    { isWatched: false, viewedOn: '2020-02-29' },
  ])
    assert.equal(libraryPatchSchema.safeParse(value).success, false);
});

test('membership query accepts a bounded list of strict int32 IDs', () => {
  for (const ids of ['1', '1,1,2147483647', Array(100).fill('42').join(',')])
    assert.equal(
      libraryMembershipsQuerySchema.safeParse({ ids }).success,
      true,
    );
  for (const ids of [
    '',
    '01',
    '2147483648',
    '1,',
    Array(101).fill('42').join(','),
  ])
    assert.equal(
      libraryMembershipsQuerySchema.safeParse({ ids }).success,
      false,
    );
});
