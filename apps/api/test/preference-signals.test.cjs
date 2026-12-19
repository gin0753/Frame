const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  PreferenceSignalsService,
} = require('../dist/recommendations/preference-signals.service');
const {
  effectiveSignals,
  sampleSignals,
} = require('../dist/recommendations/genre-affinity');
const {
  CatalogUnavailableException,
  MovieNotFoundException,
} = require('../dist/common/catalog-unavailable.exception');
const date = new Date('2026-12-18T00:00:00Z');
const ratings = Array.from({ length: 12 }, (_, i) => ({
  tmdbMovieId: i + 1,
  score: i === 0 ? 1 : 10,
  updatedAt: date,
}));
const metadata = (id) => ({ id, title: `Film ${id}`, genreIds: [18] });

function fixture({
  preferences = [878],
  rows = ratings,
  entries = [],
  catalog = {},
  active = true,
} = {}) {
  const reads = [];
  const tx = {
    user: {
      findFirst: async (query) => {
        reads.push(query);
        return active ? { preferredGenreIds: preferences } : null;
      },
    },
    rating: {
      findMany: async (query) => {
        reads.push(query);
        let found = rows.filter((row) =>
          query.where.tmdbMovieId
            ? query.where.tmdbMovieId.in.includes(row.tmdbMovieId)
            : query.where.score.gte
              ? row.score >= query.where.score.gte
              : row.score <= query.where.score.lte,
        );
        found = found.sort(
          (a, b) =>
            (query.where.score?.lte ? a.score - b.score : b.score - a.score) ||
            a.tmdbMovieId - b.tmdbMovieId,
        );
        return found.slice(0, query.take ?? found.length);
      },
    },
    libraryEntry: {
      findMany: async (query) => {
        reads.push(query);
        return entries
          .filter((row) =>
            ['isFavorite', 'inWatchlist', 'isWatched'].every(
              (flag) =>
                query.where[flag] === undefined ||
                query.where[flag] === row[flag],
            ),
          )
          .slice(0, query.take);
      },
    },
  };
  const service = new PreferenceSignalsService(
    {
      client: {
        $transaction: async (work, options) => {
          assert.equal(options.isolationLevel, 'RepeatableRead');
          return work(tx);
        },
      },
    },
    {
      genres: async () => ({ items: [{ id: 18 }, { id: 878 }] }),
      detail: async (id) => metadata(id),
      ...catalog,
    },
  );
  return { service, reads };
}

test('bounded account-scoped reads, deterministic sample and request-local metadata reuse', async () => {
  let requests = 0,
    active = 0,
    max = 0;
  const { service, reads } = fixture({
    catalog: {
      detail: async (id) => {
        requests++;
        active++;
        max = Math.max(max, active);
        await new Promise((resolve) => setTimeout(resolve, 2 * (10 - id)));
        active--;
        return metadata(id);
      },
    },
  });
  const first = await service.read('owner', {
    movies: new Map([[1, metadata(1)]]),
  });
  assert.equal(first.signals.length, 8);
  assert.equal(first.metadataAttempts, 7);
  assert.equal(requests, 7);
  assert.ok(max <= 3);
  assert.equal(first.partial, false);
  assert.ok(
    reads.every(
      (query) => query.where.userId === 'owner' || query.where.id === 'owner',
    ),
  );
  assert.ok(
    reads
      .filter((query) => query.take !== undefined)
      .every((query) => query.take === 8),
  );
  const second = await service.read('owner', {
    movies: first.movies,
    genreIds: new Set([18, 878]),
  });
  assert.deepEqual(second.profile, first.profile);
  assert.deepEqual(second.movies, first.movies);
  assert.deepEqual(
    [...first.movies.keys()],
    [...first.movies.keys()].sort((a, b) => a - b),
  );
  assert.equal(second.metadataAttempts, 0);
  assert.equal(requests, 7);
});

test('neutral rating override is retrieved even outside positive/negative shortlists', async () => {
  const entries = [
    {
      tmdbMovieId: 99,
      isFavorite: true,
      inWatchlist: true,
      isWatched: true,
      updatedAt: date,
    },
  ];
  const { service, reads } = fixture({
    rows: [{ tmdbMovieId: 99, score: 5, updatedAt: date }],
    entries,
  });
  const result = await service.read('owner');
  assert.deepEqual(result.signals, []);
  assert.equal(result.profile.hasBehavior, false);
  assert.ok(reads.some((q) => q.where.tmdbMovieId?.in.includes(99)));
});

test('provider failures are partial, confirmed missing movies are neutral, no unbounded refill', async () => {
  const { service } = fixture({
    catalog: {
      genres: async () => {
        throw new CatalogUnavailableException(503);
      },
      detail: async (id) => {
        if (id === 1) throw new MovieNotFoundException();
        throw new CatalogUnavailableException(502);
      },
    },
  });
  const result = await service.read('owner');
  assert.equal(result.partial, true);
  assert.equal(result.metadataAttempts, 8);
  assert.equal(result.profile.hasBehavior, false);
  assert.equal(result.profile.genres[0].hybrid, 1);
  const removed = await fixture({
    preferences: [],
    rows: [ratings[0]],
    catalog: {
      detail: async () => {
        throw new MovieNotFoundException();
      },
    },
  }).service.read('owner');
  assert.equal(removed.partial, false);
  assert.equal(removed.profile.mode, 'generic');
});

test('enrichment cutoff cancels work, bounds attempts and rejects late metadata publication', async () => {
  const observed = [];
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const { service } = fixture({
    catalog: {
      detail: async (id, signal) => {
        observed.push(signal);
        await pending;
        return metadata(id);
      },
    },
  });
  const started = performance.now();
  const result = await service.read('owner');
  assert.ok(performance.now() - started < 2500);
  assert.equal(result.partial, true);
  assert.equal(result.metadataAttempts, 3);
  assert.ok(observed.every((signal) => signal.aborted));
  assert.equal(result.movies.size, 0);
  release();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(result.movies.size, 0);
});

test('caller cancellation, no signals, inactive accounts and unexpected faults fail safely', async () => {
  const controller = new AbortController();
  controller.abort();
  const cancelled = await fixture().service.read('owner', {
    signal: controller.signal,
  });
  assert.equal(cancelled.partial, true);
  assert.equal(cancelled.metadataAttempts, 0);
  const empty = await fixture({
    preferences: [],
    rows: [],
    catalog: {
      genres: () => assert.fail('no dictionary request'),
      detail: () => assert.fail('no detail request'),
    },
  }).service.read('owner');
  assert.equal(empty.profile.mode, 'generic');
  assert.equal(empty.metadataAttempts, 0);
  await assert.rejects(() => fixture({ active: false }).service.read('owner'), {
    status: 401,
  });
  await assert.rejects(
    () => new PreferenceSignalsService({}, {}).read('owner'),
    { status: 503 },
  );
  await assert.rejects(
    () =>
      fixture({
        catalog: {
          genres: async () => {
            throw new Error('unexpected');
          },
        },
      }).service.read('owner'),
    /unexpected/,
  );
});

test('enrichment follows the pure sample order and never calls Similar or candidate providers', async () => {
  const calls = [];
  const { service } = fixture({
    preferences: [],
    catalog: {
      detail: async (id) => {
        calls.push(id);
        return metadata(id);
      },
    },
  });
  await service.read('owner');
  const bounded = [
    ...ratings.filter((r) => r.score >= 6).slice(0, 8),
    ...ratings.filter((r) => r.score <= 4),
  ];
  assert.deepEqual(
    calls,
    sampleSignals(effectiveSignals(bounded, [])).map((s) => s.tmdbMovieId),
  );
});
