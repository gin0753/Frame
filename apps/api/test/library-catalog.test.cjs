const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  LibraryCollectionService,
} = require('../dist/library/library-collection.service');
const {
  MovieNotFoundException,
  CatalogUnavailableException,
} = require('../dist/common/catalog-unavailable.exception');

const entry = (id) => ({
  id: String(id).padStart(3, '0'),
  tmdbMovieId: id,
  updatedAt: new Date('2020-01-01'),
  viewedOn: null,
});
const movie = (id) => ({
  id,
  source: 'tmdb',
  title: `Film ${String(100 - id).padStart(3, '0')}`,
  releaseDate: id % 2 ? '2020-01-01' : '2021-01-01',
  posterUrl: null,
  backdropUrl: null,
  genreIds: [id % 2 ? 1 : 2],
  voteAverage: null,
  voteCount: 0,
  overview: null,
  externalUrl: `https://www.themoviedb.org/movie/${id}`,
  attribution: {
    provider: 'tmdb',
    sourceUrl: `https://www.themoviedb.org/movie/${id}`,
  },
});
const query = (overrides = {}) => ({
  collection: 'watchlist',
  page: '1',
  sort: 'updated',
  ...overrides,
});

test('ordinary collection enriches only the page and preserves unavailable entries', async () => {
  const calls = [];
  const library = {
    collection: async (user, collection, page) => {
      assert.equal(user, 'owner');
      return {
        page,
        pageSize: 20,
        total: 30,
        entries: [entry(1), entry(2), entry(3)],
      };
    },
    candidates: () => assert.fail('unexpected global read'),
  };
  const catalog = {
    detail: async (id) => {
      calls.push(id);
      if (id === 2) throw new MovieNotFoundException();
      if (id === 3) throw new CatalogUnavailableException(503);
      return movie(id);
    },
  };
  const result = await new LibraryCollectionService(
    library,
    catalog,
  ).collection('owner', query());
  assert.deepEqual(calls, [1, 2, 3]);
  assert.deepEqual(
    result.entries.map((item) => item.catalogStatus),
    ['live', 'removed', 'unavailable'],
  );
  assert.equal(result.total, 30);
});

test('global metadata filtering and sorting happen before pagination with bounded concurrency', async () => {
  let active = 0,
    peak = 0;
  const candidates = Array.from({ length: 45 }, (_, i) => entry(i + 1));
  const library = {
    candidates: async (user) => {
      assert.equal(user, 'owner');
      return candidates;
    },
  };
  const catalog = {
    detail: async (id) => {
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active--;
      return movie(id);
    },
  };
  const service = new LibraryCollectionService(library, catalog);
  const first = await service.collection(
    'owner',
    query({ genreId: '2', sort: 'title' }),
  );
  const second = await service.collection(
    'owner',
    query({ genreId: '2', sort: 'title', page: '2' }),
  );
  assert.equal(first.total, 22);
  assert.equal(first.entries.length, 20);
  assert.equal(second.entries.length, 2);
  assert.deepEqual(
    [...first.entries, ...second.entries].map((item) => item.entry.tmdbMovieId),
    Array.from({ length: 22 }, (_, i) => 44 - i * 2),
  );
  assert.ok(peak <= 4);
  const release = await service.collection(
    'owner',
    query({ sort: 'release', q: 'Film' }),
  );
  assert.ok(
    release.entries.every((item) => item.movie.releaseDate === '2021-01-01'),
  );
});

test('global queries reject outages and budget overflow; removed movies sort last and cannot match metadata filters', async () => {
  let candidates = [entry(1), entry(2)];
  const library = { candidates: async () => candidates };
  const catalog = {
    detail: async (id) => {
      if (id === 2) throw new MovieNotFoundException();
      return movie(id);
    },
  };
  const service = new LibraryCollectionService(library, catalog);
  const result = await service.collection('owner', query({ sort: 'title' }));
  assert.equal(result.total, 2);
  assert.equal(result.entries[1].catalogStatus, 'removed');
  assert.equal(
    (await service.collection('owner', query({ q: 'film' }))).total,
    1,
  );
  catalog.detail = async () => {
    throw new CatalogUnavailableException(503);
  };
  await assert.rejects(service.collection('owner', query({ sort: 'title' })), {
    status: 503,
    reason: 'metadata_unavailable',
  });
  candidates = Array.from({ length: 101 }, (_, i) => entry(i + 1));
  await assert.rejects(service.collection('owner', query({ sort: 'title' })), {
    status: 503,
    reason: 'candidate_limit',
  });
});

test('deadline yields explicit unavailable metadata and never returns partial global totals', async () => {
  const library = {
    collection: async () => ({
      page: 1,
      pageSize: 20,
      total: 1,
      entries: [entry(1)],
    }),
    candidates: async () => [entry(1)],
  };
  const catalog = {
    detail: async (_id, signal) =>
      new Promise((_resolve, reject) =>
        signal.addEventListener(
          'abort',
          () => reject(new CatalogUnavailableException(503)),
          { once: true },
        ),
      ),
  };
  const service = new LibraryCollectionService(library, catalog);
  const result = await service.collection('owner', query());
  assert.equal(result.entries[0].catalogStatus, 'unavailable');
  await assert.rejects(service.collection('owner', query({ sort: 'title' })), {
    status: 503,
  });
});
