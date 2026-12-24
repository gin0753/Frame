const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  CandidateGenerationService,
} = require('../dist/recommendations/candidate-generation.service');
const {
  candidateSources,
  selectSeeds,
  mergeCandidates,
} = require('../dist/recommendations/candidate-sources');
const {
  calculateGenreAffinity,
} = require('../dist/recommendations/genre-affinity');
const {
  CatalogUnavailableException,
} = require('../dist/common/catalog-unavailable.exception');
const date = new Date('2026-12-18T00:00:00Z');
const movie = (id, title = `Film ${id}`) => ({
  id,
  source: 'tmdb',
  title,
  genreIds: [18],
  releaseDate: null,
  posterUrl: null,
  backdropUrl: null,
  overview: null,
  voteAverage: null,
  voteCount: 0,
  externalUrl: `https://www.themoviedb.org/movie/${id}`,
  attribution: {
    provider: 'tmdb',
    sourceUrl: `https://www.themoviedb.org/movie/${id}`,
  },
});
const history = (overrides = {}) => ({
  profile: calculateGenreAffinity([], [], new Map(), null),
  signals: [],
  movies: new Map(),
  partial: false,
  metadataAttempts: 0,
  ...overrides,
});
const signal = (id, kind, weight) => ({
  tmdbMovieId: id,
  kind,
  weight,
  updatedAt: date,
});
const genre = (genreId, explicit, behavior, hybrid) => ({
  genreId,
  explicit,
  behavior,
  hybrid,
});

function fixture({
  preferences = history(),
  catalog = {},
  excluded = [],
  failure = false,
  active = true,
} = {}) {
  const calls = [],
    queries = [];
  let ratingBatches = 0;
  const tx = {
    user: {
      findFirst: async (query) => {
        queries.push(query);
        return active ? { id: 'owner' } : null;
      },
    },
    libraryEntry: {
      findMany: async (query) => {
        queries.push(query);
        return excluded
          .filter((id) => query.where.tmdbMovieId.in.includes(id))
          .map((tmdbMovieId) => ({ tmdbMovieId }));
      },
    },
    rating: {
      findMany: async (query) => {
        queries.push(query);
        ratingBatches++;
        if (failure === true || (failure === 'later' && ratingBatches === 2))
          throw new Error('private-db-error');
        return [];
      },
    },
  };
  const db = {
    client: {
      $transaction: async (work, options) => {
        assert.equal(options.isolationLevel, 'RepeatableRead');
        return work(tx);
      },
    },
  };
  const source =
    (kind) =>
    async (...args) => {
      calls.push({ kind, args });
      return { items: [movie(100)] };
    };
  const service = new CandidateGenerationService(
    {
      read: async (id) => {
        assert.equal(id, 'owner');
        return preferences;
      },
    },
    {
      discover: source('discover'),
      similar: source('similar'),
      trending: source('trending'),
      popular: source('popular'),
      ...catalog,
    },
    db,
  );
  return { service, calls, queries };
}

test('Discover covers all selected genres, deduplicates overlap and takes only positive behavior within four sources', () => {
  const preferences = history({
    profile: {
      genres: [
        genre(878, 1, 0.1, 0.64),
        genre(18, 1, 0, 0.6),
        genre(28, 1, -0.1, 0.56),
        genre(35, 0, 0.9, 0.36),
        genre(14, 0, 0.5, 0.2),
        genre(99, 0, -0.2, -0.08),
      ],
    },
  });
  assert.deepEqual(
    candidateSources(preferences, [])
      .filter((s) => s.kind === 'discover')
      .map((s) => s.genreId),
    [878, 18, 28, 35],
  );
  assert.deepEqual(
    candidateSources(
      history({ profile: { genres: [genre(99, 0, -0.2, -0.2)] } }),
      [],
    ),
    [{ kind: 'trending' }, { kind: 'popular' }],
  );
});

test('seeds obey rating eligibility and precedence, stable ties and limited same-tier diversity', () => {
  const preferences = history({
    signals: [
      signal(9, 'favorite', 4),
      signal(1, 'rating', 6),
      signal(2, 'rating', 6),
      signal(3, 'rating', 6),
      signal(4, 'rating', 2),
      signal(5, 'rating', 0),
      signal(6, 'rating', -4),
      signal(7, 'watchlist', 1.5),
      signal(8, 'watched', 0.5),
    ],
    movies: new Map([
      [1, movie(1)],
      [2, movie(2)],
      [3, { ...movie(3), genreIds: [878] }],
    ]),
  });
  assert.deepEqual(
    selectSeeds(preferences).map((s) => s.tmdbMovieId),
    [1, 3, 2],
  );
  assert.deepEqual(
    selectSeeds({
      ...preferences,
      signals: [...preferences.signals].reverse(),
    }),
    selectSeeds(preferences),
  );
  const sparse = selectSeeds(
    history({ signals: [signal(9, 'favorite', 4), signal(2, 'rating', 4)] }),
  );
  assert.deepEqual(
    sparse.map((s) => [s.tmdbMovieId, s.title]),
    [
      [2, null],
      [9, null],
    ],
  );
});

test('candidate merging retains actual distinct source positions and deterministic summary precedence', () => {
  const merged = mergeCandidates([
    {
      source: { kind: 'discover', genreId: 18 },
      items: [movie(1, 'Discover title'), movie(1), movie(2)],
    },
    {
      source: { kind: 'similar', seedMovieId: 10 },
      items: [movie(1, 'Similar title')],
    },
    { source: { kind: 'similar', seedMovieId: 11 }, items: [movie(1)] },
    { source: { kind: 'trending' }, items: [movie(2), movie(1)] },
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].movie.title, 'Discover title');
  assert.deepEqual(merged[0].sources, [
    { kind: 'discover', genreId: 18, position: 1 },
    { kind: 'similar', seedMovieId: 10, position: 1 },
    { kind: 'similar', seedMovieId: 11, position: 1 },
    { kind: 'trending', position: 2 },
  ]);
  assert.equal(merged[1].sources[0].position, 3);
});

test('cold start makes only broad page-one calls, with no extra detail/provider methods', async () => {
  const { service, calls, queries } = fixture();
  const result = await service.generate('owner');
  assert.equal(result.sourceOperations, 2);
  assert.equal(result.partial, false);
  assert.equal(result.items.length, 1);
  assert.deepEqual(
    calls.map((c) => c.kind),
    ['trending', 'popular'],
  );
  assert.equal(calls[0].args[0], 'day');
  assert.equal(calls[1].args[0], 1);
  assert.ok(
    queries.every((q) => q.where.userId === 'owner' || q.where.id === 'owner'),
  );
});

test('maximum plan is nine list operations, 180 raw entries and complete batched eligibility', async () => {
  const preferences = history({
    profile: {
      genres: [18, 28, 35, 878, 14].map((id) =>
        genre(id, id === 14 ? 0 : 1, 1, 1),
      ),
    },
    signals: [1, 2, 3].map((id) => signal(id, 'rating', 6)),
  });
  let active = 0,
    maximum = 0,
    serial = 0;
  const read = async () => {
    const base = ++serial * 1000;
    active++;
    maximum = Math.max(maximum, active);
    await new Promise((resolve) => setTimeout(resolve, 2));
    active--;
    return { items: Array.from({ length: 20 }, (_, i) => movie(base + i)) };
  };
  const { service, queries } = fixture({
    preferences,
    catalog: { discover: read, similar: read, trending: read, popular: read },
  });
  const result = await service.generate('owner');
  assert.equal(result.sourceOperations, 9);
  assert.equal(result.items.length, 180);
  assert.ok(maximum <= 3);
  const batches = queries.filter((q) => q.where.tmdbMovieId);
  assert.deepEqual(
    batches.map((q) => q.where.tmdbMovieId.in.length),
    [100, 100, 80, 80],
  );
  const laterFailure = fixture({
    preferences,
    failure: 'later',
    catalog: { discover: read, similar: read, trending: read, popular: read },
  });
  await assert.rejects(() => laterFailure.service.generate('owner'), {
    status: 503,
  });
});

test('personalized provider failures retain broad fallback and propagate existing partial signals', async () => {
  const preferences = history({
    partial: true,
    profile: { genres: [genre(18, 1, 0, 1)] },
    signals: [signal(1, 'rating', 6)],
  });
  const fail = async () => {
    throw new CatalogUnavailableException(502);
  };
  const { service } = fixture({
    preferences,
    catalog: {
      discover: fail,
      similar: fail,
      trending: async () => ({ items: [] }),
    },
  });
  const result = await service.generate('owner');
  assert.equal(result.partial, true);
  assert.equal(result.items.length, 1);
  assert.deepEqual(result.items[0].sources, [
    { kind: 'popular', position: 1, sourcePage: 1 },
  ]);
  const allFailed = fixture({ catalog: { trending: fail, popular: fail } });
  await assert.rejects(() => allFailed.service.generate('owner'), {
    status: 503,
  });
  const empty = await fixture({
    catalog: {
      trending: async () => ({ items: [] }),
      popular: async () => ({ items: [] }),
    },
  }).service.generate('owner');
  assert.deepEqual(empty.items, []);
  assert.equal(empty.partial, false);
});

test('eligibility and account removal fail closed', async () => {
  assert.deepEqual(
    (await fixture({ excluded: [100] }).service.generate('owner')).items,
    [],
  );
  await assert.rejects(
    () => fixture({ failure: true }).service.generate('owner'),
    { status: 503 },
  );
  await assert.rejects(
    () => fixture({ active: false }).service.generate('owner'),
    { status: 401 },
  );
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    () => fixture().service.generate('owner', controller.signal),
    { status: 503 },
  );
});

test('deadline preserves completed fallback, aborts pending reads and rejects late publication', async () => {
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const observed = [];
  const { service } = fixture({
    preferences: history({ profile: { genres: [genre(18, 1, 0, 1)] } }),
    catalog: {
      discover: async (_query, signal) => {
        observed.push(signal);
        await pending;
        return { items: [movie(999)] };
      },
    },
  });
  const result = await service.generate('owner');
  assert.equal(result.partial, true);
  assert.equal(result.items.length, 1);
  assert.ok(observed.every((s) => s.aborted));
  release();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(result.items.length, 1);
  assert.ok(!result.items.some((c) => c.movie.id === 999));
});

test('source windows 1?3 replace source pages, preserve Trending page one, provenance and operation bounds', async () => {
  const preferences = history({
    profile: { genres: [genre(18, 1, 0, 1)] },
    signals: [signal(7, 'rating', 6)],
  });
  for (const sourcePage of [1, 2, 3]) {
    const loaded = [];
    const page =
      (kind) =>
      async (...args) => {
        loaded.push({ kind, args });
        return { items: [movie(100)], totalPages: 500 };
      };
    const { service } = fixture({
      preferences,
      catalog: {
        discover: page('discover'),
        similar: page('similar'),
        trending: page('trending'),
        popular: page('popular'),
      },
    });
    const result = await service.generate('owner', undefined, sourcePage);
    assert.equal(result.sourceOperations, 4);
    assert.equal(result.hasNextSourcePage, sourcePage < 3);
    assert.equal(
      loaded.find((x) => x.kind === 'discover').args[0].page,
      String(sourcePage),
    );
    assert.equal(loaded.find((x) => x.kind === 'similar').args[2], sourcePage);
    assert.equal(loaded.find((x) => x.kind === 'popular').args[0], sourcePage);
    assert.equal(loaded.find((x) => x.kind === 'trending').args[0], 'day');
    assert.equal(loaded.find((x) => x.kind === 'trending').args.length, 3);
    assert.equal(result.items.length, 1);
    for (const source of result.items[0].sources) {
      assert.equal(
        source.sourcePage,
        source.kind === 'trending' ? 1 : sourcePage,
      );
      assert.equal(source.position, 1);
    }
  }
  await assert.rejects(
    () => fixture().service.generate('owner', undefined, 4),
    RangeError,
  );
});
