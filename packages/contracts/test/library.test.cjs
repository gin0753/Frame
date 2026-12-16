const { test } = require('node:test');
const assert = require('node:assert/strict');
const { generateOpenApi } = require('../scripts/openapi.cjs');
const {
  libraryPatchSchema,
  libraryMembershipsQuerySchema,
  libraryCollectionQuerySchema,
  libraryIdentityHeadersSchema,
  libraryRemovalSchema,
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
    ['/api/v1/me/library/remove', 'post'],
  ]) {
    const operation = document.paths[path][method];
    assert.deepEqual(operation.security, [{ SessionCookie: [] }]);
    const header = operation.parameters.find(
      (parameter) =>
        parameter.in === 'header' &&
        parameter.name === 'x-frame-expected-user-id',
    );
    assert.equal(header.required, true);
    assert.match(header.description, /401 UNAUTHENTICATED/);
    assert.equal(
      operation.responses[200].headers['Cache-Control'].schema.const,
      'private, no-store',
    );
  }
});

test('bulk removal distinguishes a bounded selection from an unbounded whole collection', () => {
  assert.equal(
    libraryRemovalSchema.safeParse({ collection: 'watchlist', scope: 'all' })
      .success,
    true,
  );
  assert.equal(
    libraryRemovalSchema.safeParse({
      collection: 'watched',
      scope: 'selected',
      movieIds: [1, 2147483647],
    }).success,
    true,
  );
  for (const input of [
    { collection: 'other', scope: 'all' },
    { collection: 'favorites', scope: 'selected', movieIds: [] },
    {
      collection: 'favorites',
      scope: 'selected',
      movieIds: Array(101).fill(1),
    },
    { collection: 'watched', scope: 'selected', movieIds: [0] },
    { collection: 'watched', scope: 'selected', movieIds: [1.5] },
    { collection: 'watched', scope: 'selected', movieIds: [2147483648] },
    { collection: 'watchlist', scope: 'all', movieIds: [1] },
    { collection: 'watchlist', scope: 'all', q: 'a' },
  ])
    assert.equal(libraryRemovalSchema.safeParse(input).success, false);
});

test('Library identity header requires a UUID and permits ordinary HTTP headers', () => {
  for (const input of [
    {},
    { 'x-frame-expected-user-id': 'owner' },
    { 'x-frame-expected-user-id': ['11111111-1111-4111-8111-111111111111'] },
  ])
    assert.equal(libraryIdentityHeadersSchema.safeParse(input).success, false);
  assert.equal(
    libraryIdentityHeadersSchema.safeParse({
      'x-frame-expected-user-id': '11111111-1111-4111-8111-111111111111',
      cookie: 'opaque',
    }).success,
    true,
  );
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
