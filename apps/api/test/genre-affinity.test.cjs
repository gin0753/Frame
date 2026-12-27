const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  effectiveSignals,
  sampleSignals,
  calculateGenreAffinity,
} = require('../dist/recommendations/genre-affinity');
const date = new Date('2026-12-18T00:00:00Z');
const rating = (tmdbMovieId, score, updatedAt = date) => ({
  tmdbMovieId,
  score,
  updatedAt,
});
const entry = (tmdbMovieId, flags = {}) => ({
  tmdbMovieId,
  isFavorite: false,
  inWatchlist: false,
  isWatched: false,
  updatedAt: date,
  ...flags,
});
const movies = (...items) =>
  new Map(
    items.map(([id, genreIds]) => [id, { id, title: `Film ${id}`, genreIds }]),
  );
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);
const valid = new Set([18, 28, 878]);

test('rating weights and precedence include neutral and negative overrides without double counting', () => {
  const ratings = Array.from({ length: 10 }, (_, i) => rating(i + 1, i + 1));
  const entries = ratings.map((r) =>
    entry(r.tmdbMovieId, {
      isFavorite: true,
      inWatchlist: true,
      isWatched: true,
    }),
  );
  const signals = effectiveSignals(
    [...ratings, ...ratings],
    [...entries, ...entries],
  );
  assert.equal(signals.length, 10);
  assert.deepEqual(
    signals.map((s) => s.weight),
    [-4, -3, -2, -1, 0, 1, 2, 4, 5, 6],
  );
  assert.ok(signals.every((s) => s.kind === 'rating'));
  assert.deepEqual(
    effectiveSignals(
      [],
      [
        entry(1, { isFavorite: true, inWatchlist: true, isWatched: true }),
        entry(2, { inWatchlist: true, isWatched: true }),
        entry(3, { isWatched: true }),
        entry(4),
      ],
    ).map((s) => [s.kind, s.weight]),
    [
      ['favorite', 4],
      ['watchlist', 1.5],
      ['watched', 0.5],
    ],
  );
  assert.equal(
    effectiveSignals([], [entries[0]])[0].kind,
    'favorite',
    'deleting a rating exposes the Favorite',
  );
});

test('eight-film sampling interleaves meaningful categories with stable strength/time/ID ordering', () => {
  const ratings = [
    rating(9, 10),
    rating(1, 10),
    rating(2, 9),
    rating(3, 8),
    rating(4, 1),
    rating(5, 4),
    rating(6, 5),
  ];
  const entries = [
    entry(7, { isFavorite: true }),
    entry(8, { inWatchlist: true }),
    entry(10, { isWatched: true }),
    entry(11, { isFavorite: true }),
  ];
  const signals = effectiveSignals(ratings, entries);
  const sample = sampleSignals(signals);
  assert.deepEqual(
    sample.map((s) => s.tmdbMovieId),
    [1, 4, 7, 8, 10, 9, 5, 11],
  );
  assert.deepEqual(
    sampleSignals(
      effectiveSignals([...ratings].reverse(), [...entries].reverse()),
    ),
    sample,
  );
  assert.ok(!sample.some((s) => s.tmdbMovieId === 6));
  const newer = effectiveSignals(
    [rating(1, 10), rating(2, 10, new Date('2026-12-19T00:00:00Z'))],
    [],
  );
  assert.equal(sampleSignals(newer)[0].tmdbMovieId, 2);
});

test('equal distinct-genre allocation and exact positive/negative normalization', () => {
  const signals = effectiveSignals(
    [rating(1, 10), rating(2, 1)],
    [entry(3, { inWatchlist: true })],
  );
  const result = calculateGenreAffinity(
    [],
    signals,
    movies([1, [18, 28, 18]], [2, [18]], [3, [878]]),
    valid,
  );
  assert.equal(result.positiveTotal, 7.5);
  assert.equal(result.negativeTotal, 4);
  const [drama, action, scifi] = result.genres;
  close(drama.positive, 3 / 7.5);
  close(drama.behavior, 3 / 7.5 - (0.25 * 4) / 11.5);
  close(action.behavior, 3 / 7.5);
  close(scifi.behavior, 1.5 / 7.5);
  assert.equal(
    drama.hybrid,
    drama.behavior,
    'behavior is full strength without explicit genres',
  );
});

test('explicit-only, combined, behavioral-only, negative-only and empty profiles use frozen hybrid rules', () => {
  const explicit = calculateGenreAffinity([878], [], new Map(), valid);
  assert.equal(explicit.genres[0].hybrid, 1);
  assert.equal(explicit.hasBehavior, false);
  const signals = effectiveSignals([rating(1, 10)], []);
  const combined = calculateGenreAffinity(
    [878],
    signals,
    movies([1, [18]]),
    valid,
  );
  assert.deepEqual(
    combined.genres.map((g) => [g.genreId, g.hybrid]),
    [
      [18, 0],
      [878, 1],
    ],
  );
  const behavior = calculateGenreAffinity(
    [],
    signals,
    movies([1, [18]]),
    valid,
  );
  assert.equal(behavior.genres[0].hybrid, 1);
  const negative = calculateGenreAffinity(
    [],
    effectiveSignals([rating(1, 4)], []),
    movies([1, [18]]),
    valid,
  );
  assert.equal(negative.mode, 'negative_only');
  assert.equal(
    negative.genres[0].hybrid,
    -0.0625,
    'negative-only uses the denominator floor of four',
  );
  const combinedNegative = calculateGenreAffinity(
    [18],
    effectiveSignals([rating(1, 1)], []),
    movies([1, [18]]),
    valid,
  );
  close(combinedNegative.genres[0].hybrid, 0.9);
  assert.equal(combinedNegative.mode, 'personalized');
  const empty = calculateGenreAffinity([], [], new Map(), valid);
  assert.equal(empty.mode, 'generic');
  assert.deepEqual(empty.genres, []);
});

test('C2 gives selected genres equal positive importance, preserves the existing negative contribution and retains raw behavior', () => {
  const signals = effectiveSignals(
    [rating(1, 10), rating(2, 1), rating(3, 1)],
    [],
  );
  const result = calculateGenreAffinity(
    [878, 18, 28],
    signals,
    movies([1, [28]], [2, [18]], [3, [99]]),
    null,
  );
  const byId = new Map(result.genres.map((genre) => [genre.genreId, genre]));
  assert.equal(byId.get(28).positive, 1);
  assert.equal(byId.get(878).positive, 0);
  assert.equal(byId.get(28).hybrid, 1);
  assert.equal(
    byId.get(878).hybrid,
    1,
    'positive history does not prioritize a selected genre',
  );
  for (const id of [18, 99])
    close(
      byId.get(id).hybrid,
      byId.get(id).explicit - 0.4 * byId.get(id).negative,
    );
  assert.ok(
    byId.get(99).hybrid < 0,
    'unselected negative genre remains negative',
  );
  assert.equal(
    byId.get(28).behavior,
    1,
    'raw behavioral affinity is retained for source discovery',
  );
  assert.deepEqual(
    calculateGenreAffinity(
      [28, 18, 878],
      [...signals].reverse(),
      movies([3, [99]], [1, [28]], [2, [18]]),
      null,
    ),
    result,
  );
});

test('missing/empty metadata and neutral ratings contribute nothing and do not dilute explicit preferences', () => {
  const signals = effectiveSignals(
    [rating(1, 10), rating(2, 1), rating(3, 5)],
    [],
  );
  const result = calculateGenreAffinity(
    [18],
    signals,
    movies([2, []], [3, [28]]),
    valid,
  );
  assert.equal(result.hasBehavior, false);
  assert.equal(result.positiveTotal, 0);
  assert.equal(result.negativeTotal, 0);
  assert.deepEqual(
    result.genres.map((g) => [g.genreId, g.hybrid]),
    [[18, 1]],
  );
});

test('invalid/confirmed retired genres are omitted while unknown dictionary preserves saved selections', () => {
  const signals = effectiveSignals([rating(1, 10)], []);
  const result = calculateGenreAffinity(
    [999, 18],
    signals,
    movies([1, [999, -1, 0, 1.5, 18, 18]]),
    valid,
  );
  assert.deepEqual(
    result.genres.map((g) => g.genreId),
    [18],
  );
  assert.equal(result.genres[0].hybrid, 1);
  assert.equal(
    calculateGenreAffinity([999], [], new Map(), valid).hasExplicit,
    false,
  );
  assert.equal(
    calculateGenreAffinity([999], [], new Map(), null).hasExplicit,
    true,
  );
});

test('affinities are deterministic across input and metadata completion ordering', () => {
  const signals = effectiveSignals(
    [rating(1, 9), rating(2, 8), rating(3, 2)],
    [entry(4, { isWatched: true })],
  );
  const metadata = movies(
    [1, [18, 28, 878]],
    [2, [18, 28]],
    [3, [28]],
    [4, [878]],
  );
  assert.deepEqual(
    calculateGenreAffinity([878, 18], signals, metadata, valid),
    calculateGenreAffinity(
      [18, 878],
      [...signals].reverse(),
      new Map([...metadata].reverse()),
      valid,
    ),
  );
});
