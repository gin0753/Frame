const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  rankingComponents,
  rankingWeights,
  recommendationReason,
  rankRecommendations,
} = require('../dist/recommendations/recommendation-ranking');
const {
  calculateGenreAffinity,
  effectiveSignals,
} = require('../dist/recommendations/genre-affinity');
const {
  mergeCandidates,
} = require('../dist/recommendations/candidate-sources');

const movie = (id, changes = {}) => ({
  id,
  source: 'tmdb',
  title: `Film ${id}`,
  genreIds: [],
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
  ...changes,
});
const candidate = (id, sources = [], changes = {}) => ({
  movie: movie(id, changes),
  sources,
});
const seed = (id, kind = 'rating', weight = 6, title = `Seed ${id}`) => ({
  tmdbMovieId: id,
  kind,
  weight,
  title,
});
const profile = (explicit = [], ratings = []) => {
  const signals = effectiveSignals(
    ratings.map(([id, score]) => ({
      tmdbMovieId: id,
      score,
      updatedAt: new Date('2026-12-18T00:00:00Z'),
    })),
    [],
  );
  return calculateGenreAffinity(
    explicit,
    signals,
    new Map(
      ratings.map(([id, _score, genres]) => [
        id,
        movie(id, { genreIds: genres }),
      ]),
    ),
    null,
  );
};
const empty = profile();
const input = (items, changes = {}) => ({
  items,
  profile: empty,
  seeds: [],
  partial: false,
  sourceOperations: 0,
  ...changes,
});
const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);
const reason = (film, preference = empty, seeds = []) =>
  recommendationReason(film, rankingComponents(film, preference, seeds));

const ids = (result) => result.items.map((item) => item.movie.id);
test('exclusions are applied after full-pool scoring and before selection without refilling or weakening eligibility', () => {
  const fixture = explorationInput([
    related(101),
    related(102),
    related(103),
    broad(201),
    broad(202),
  ]);
  const excluded = new Set([1, 101]);
  const before = structuredClone(fixture);
  const result = rankRecommendations(fixture, 12, excluded);
  assert.deepEqual(ids(result), [2, 3, 4, 5, 6, 7, 8, 9, 102, 103, 201, 202]);
  assert.deepEqual(fixture, before);
  assert.deepEqual(rankRecommendations(fixture, 12, excluded), result);
  assert.deepEqual(
    rankRecommendations(
      fixture,
      24,
      new Set(fixture.items.map((item) => item.movie.id)),
    ).items,
    [],
  );
  const relatedOnly = input([candidate(1), related(101)], {
    seeds: [seed(1000)],
  });
  const removed = rankRecommendations(relatedOnly, 12, new Set([101]));
  assert.equal(
    removed.mode,
    'personalized',
    'full-pool R activation survives post-score exclusion',
  );
  assert.deepEqual(removed.items[0].reason, { code: 'GENERIC' });
});
const dominantPool = () =>
  Array.from({ length: 30 }, (_, i) =>
    candidate(i + 1, [], { genreIds: [18] }),
  );
const related = (id, changes = {}) =>
  candidate(id, [{ kind: 'similar', seedMovieId: 1000, position: 1 }], {
    genreIds: [28],
    ...changes,
  });
const broad = (id, changes = {}) =>
  candidate(id, [{ kind: 'popular', position: 1 }], {
    genreIds: [35],
    ...changes,
  });
const explorationInput = (extras, changes = {}) =>
  input([...dominantPool(), ...extras], {
    profile: profile([18]),
    seeds: [seed(1000)],
    ...changes,
  });

const explicitPool = (selected = [12, 28, 80]) =>
  input(
    [
      ...Array.from({ length: 40 }, (_, i) =>
        candidate(
          i + 1,
          [{ kind: 'discover', genreId: 28, position: (i % 20) + 1 }],
          { genreIds: [28], voteAverage: 8, voteCount: 500 },
        ),
      ),
      ...Array.from({ length: 12 }, (_, i) =>
        candidate(
          101 + i,
          [{ kind: 'discover', genreId: 12, position: i + 1 }],
          { genreIds: [12], voteAverage: 8, voteCount: 500 },
        ),
      ),
      ...Array.from({ length: 12 }, (_, i) =>
        candidate(
          201 + i,
          [{ kind: 'discover', genreId: 80, position: i + 1 }],
          { genreIds: [80], voteAverage: 8, voteCount: 500 },
        ),
      ),
    ],
    { profile: profile(selected, [[2000, 10, [28]]]) },
  );
const coverage = (items, genreId) =>
  items.filter((item) => item.movie.genreIds.includes(genreId)).length;

test('concentration measures actual output when equal C2 affinities would target a different genre', () => {
  const fixture = explicitPool();
  fixture.items = [
    ...Array.from({ length: 30 }, (_, i) =>
      candidate(i + 1, [], {
        genreIds: i < 2 ? [28, 80] : i === 7 ? [12] : [28],
        voteAverage: i < 8 ? 9 : 8,
        voteCount: 1000,
      }),
    ),
    ...Array.from({ length: 8 }, (_, i) =>
      candidate(101 + i, [], {
        genreIds: [12],
        voteAverage: 7.5,
        voteCount: 1000,
      }),
    ),
    ...Array.from({ length: 8 }, (_, i) =>
      candidate(201 + i, [], {
        genreIds: [80],
        voteAverage: 7.3,
        voteCount: 1000,
      }),
    ),
  ];
  assert.equal(fixture.profile.genres.find((g) => g.genreId === 12).hybrid, 1);
  const result = rankRecommendations(fixture, 12);
  assert.deepEqual(
    [28, 12, 80].map((id) => coverage(result.items, id)),
    [7, 5, 2],
  );
  for (const id of [1, 2, 3, 4, 5, 6, 7, 8])
    assert.ok(ids(result).includes(id), 'protected eight remain selected');
});

test('overlapping metadata cannot shift excess concentration to another genre and repeated tags count once', () => {
  const fixture = explicitPool();
  fixture.items = [
    ...Array.from({ length: 20 }, (_, i) =>
      candidate(i + 1, [], {
        genreIds: i < 4 ? [28, 12, 12] : [28],
        voteAverage: 8,
        voteCount: 500,
      }),
    ),
    ...Array.from({ length: 5 }, (_, i) =>
      candidate(101 + i, [], {
        genreIds: [12, 80],
        voteAverage: 8,
        voteCount: 500,
      }),
    ),
    candidate(201, [], { genreIds: [80], voteAverage: 8, voteCount: 500 }),
  ];
  const result = rankRecommendations(fixture, 12);
  assert.deepEqual(
    [28, 12, 80].map((id) => coverage(result.items, id)),
    [8, 7, 4],
  );
  assert.ok(ids(result).includes(201));
  assert.ok(
    !ids(result).includes(104),
    'prefer a lower-scoring safe alternative over moving excess to Adventure',
  );
  assert.deepEqual(
    rankRecommendations(
      {
        ...fixture,
        items: fixture.items.map((item) => ({
          ...item,
          movie: { ...item.movie, genreIds: [...new Set(item.movie.genreIds)] },
        })),
      },
      12,
    ),
    {
      ...result,
      items: result.items.map((item) => ({
        ...item,
        movie: { ...item.movie, genreIds: [...new Set(item.movie.genreIds)] },
      })),
    },
  );
});

test('8+2+2 source opportunities use the actual provisional dominant genre, not equal-affinity ID ties', () => {
  const fixture = explicitPool([12, 28]);
  fixture.seeds = [seed(1000)];
  fixture.items = fixture.items.filter((item) => item.movie.id < 100);
  fixture.items.push(
    related(301, { genreIds: [28] }),
    related(302, { genreIds: [80] }),
    {
      ...related(303, { genreIds: [80] }),
      sources: [{ kind: 'similar', seedMovieId: 1000, position: 20 }],
    },
    broad(401, { genreIds: [12] }),
    broad(402, { genreIds: [12] }),
  );
  const result = rankRecommendations(fixture, 12);
  assert.ok([301, 302, 303, 401, 402].every((id) => ids(result).includes(id)));
  assert.equal(coverage(result.items, 28), 8);
  for (const id of [302, 303])
    assert.equal(
      result.items.find((item) => item.movie.id === id).reason.code,
      'HIGH_RATING_SEED',
    );
});

test('explicit diversity counters strong behavioral concentration using Discover-only alternatives in each full batch', () => {
  const fixture = explicitPool();
  assert.equal(fixture.profile.genres.find((g) => g.genreId === 28).hybrid, 1);
  assert.equal(fixture.profile.genres.find((g) => g.genreId === 80).hybrid, 1);
  const result = rankRecommendations(fixture, 24);
  assert.deepEqual(
    ids(result),
    [
      1, 2, 3, 4, 5, 6, 7, 8, 101, 102, 201, 202, 9, 10, 11, 12, 13, 14, 15, 16,
      103, 104, 203, 204,
    ],
  );
  for (const batch of [result.items.slice(0, 12), result.items.slice(12)]) {
    assert.deepEqual(
      [28, 12, 80].map((id) => coverage(batch, id)),
      [8, 2, 2],
    );
    assert.ok(
      batch.every(
        (item) =>
          item.reason.code === 'EXPLICIT_GENRE' &&
          item.movie.genreIds.includes(item.reason.genreId),
      ),
    );
  }
});

test('zero explicit preferences preserve behavioral/generic ordering; a sole explicit interest is not diluted with unrelated Discover films', () => {
  for (const selected of [[], [28]]) {
    const fixture = explicitPool(selected);
    assert.deepEqual(
      ids(rankRecommendations(fixture, 24)),
      Array.from({ length: 24 }, (_, i) => i + 1),
    );
  }
  const generic = { ...explicitPool(), profile: empty };
  assert.deepEqual(
    ids(rankRecommendations(generic, 24)),
    Array.from({ length: 24 }, (_, i) => i + 1),
  );
});

test('two explicit interests use the best alternatives and reduce dominant concentration as far as the protected eight allow', () => {
  const fixture = explicitPool([28, 80]);
  const result = rankRecommendations(fixture, 24);
  for (const batch of [result.items.slice(0, 12), result.items.slice(12)]) {
    assert.deepEqual(
      [28, 80].map((id) => coverage(batch, id)),
      [8, 4],
    );
  }
  assert.deepEqual(ids(result).slice(8, 12), [201, 202, 203, 204]);
});

test('the soft seven-of-twelve target is reached when the protected eight leave room', () => {
  const fixture = explicitPool();
  fixture.profile = profile(
    [12, 28, 80],
    [
      [2000, 10, [28, 12]],
      [2001, 10, [28, 12, 80]],
      [2002, 6, [28]],
    ],
  );
  for (const item of fixture.items)
    item.movie.voteAverage =
      item.movie.id <= 7 || item.movie.id === 101
        ? 10
        : item.movie.genreIds.includes(28)
          ? 8
          : 7;
  const result = rankRecommendations(fixture, 12);
  assert.equal(coverage(result.items, 28), 7);
  assert.ok(coverage(result.items, 12) >= 2 && coverage(result.items, 80) >= 2);
  for (const id of [1, 2, 3, 4, 5, 6, 7, 101])
    assert.ok(ids(result).includes(id));
});

test('full multi-genre metadata counts overlap once per interest without requiring separate films or relying on reason labels', () => {
  const fixture = explicitPool();
  fixture.items = fixture.items.filter((item) => item.movie.id < 100);
  fixture.items.push(
    ...[101, 102].map((id) =>
      candidate(id, [], {
        genreIds: [12, 80, 80],
        voteAverage: 8,
        voteCount: 500,
      }),
    ),
  );
  const result = rankRecommendations(fixture, 12);
  assert.deepEqual(
    [28, 12, 80].map((id) => coverage(result.items, id)),
    [10, 2, 2],
  );
  assert.equal(
    result.items.filter(
      (item) =>
        item.reason.code === 'EXPLICIT_GENRE' && item.reason.genreId === 80,
    ).length,
    0,
  );
  assert.equal(new Set(ids(result)).size, 12);
});

test('scarcity, poor quality, missing metadata and negative-affinity conflicts remain soft fallbacks, not promotion mandates', () => {
  const fixture = explicitPool();
  fixture.profile = profile(
    [12, 28, 80],
    [
      [2000, 10, [28]],
      [2001, 1, [53]],
    ],
  );
  fixture.items = fixture.items.filter((item) => item.movie.id < 100);
  fixture.items.push(
    candidate(101, [], { genreIds: [12], voteAverage: 5, voteCount: 1000 }),
    candidate(102, [], { genreIds: [12, 53], voteAverage: 8, voteCount: 500 }),
    candidate(103),
    candidate(201, [], { genreIds: [80], voteAverage: 8, voteCount: 500 }),
  );
  assert.ok(
    rankingComponents(
      fixture.items.find((item) => item.movie.id === 102),
      fixture.profile,
      [],
    ).matchingGenres.some((g) => g.hybrid < 0),
  );
  const result = rankRecommendations(fixture, 12);
  assert.deepEqual(
    [28, 12, 80].map((id) => coverage(result.items, id)),
    [11, 0, 1],
  );
  assert.ok(!ids(result).some((id) => [101, 102, 103].includes(id)));
  assert.equal(result.items.length, 12);
});

test('explicit coverage retains achieved related/broad opportunities, with overlapping evidence covering both', () => {
  const fixture = explicitPool();
  fixture.seeds = [seed(1000)];
  fixture.items.push(
    ...[301, 302].map((id) => related(id, { genreIds: [80] })),
    ...[401, 402].map((id) => broad(id, { genreIds: [12] })),
  );
  const result = rankRecommendations(fixture, 12);
  assert.ok([301, 302, 401, 402].every((id) => ids(result).includes(id)));
  assert.deepEqual(
    [28, 12, 80].map((id) => coverage(result.items, id)),
    [7, 3, 2],
  );
  fixture.items = fixture.items.filter((item) => item.movie.id < 100);
  fixture.items.push(
    ...[301, 302].map((id) => ({
      ...related(id, { genreIds: [12, 80] }),
      sources: [...related(id).sources, { kind: 'popular', position: 1 }],
    })),
  );
  const overlap = rankRecommendations(fixture, 12);
  assert.deepEqual(
    [28, 12, 80].map((id) => coverage(overlap.items, id)),
    [10, 2, 2],
  );
});

test('explicit targets yield when all flexible slots are required for existing 8+2+2 opportunities', () => {
  const fixture = explicitPool();
  fixture.seeds = [seed(1000)];
  fixture.items.push(
    ...[301, 302].map((id) => related(id, { genreIds: [35] })),
    ...[401, 402].map((id) => broad(id, { genreIds: [35] })),
  );
  const result = rankRecommendations(fixture, 12);
  assert.ok([301, 302, 401, 402].every((id) => ids(result).includes(id)));
  assert.deepEqual(
    [28, 12, 80].map((id) => coverage(result.items, id)),
    [8, 0, 0],
  );
});

test('explicit diversity is deterministic, preserves input and prefix pagination, and applies New Selection exclusions before both batches', () => {
  const fixture = { ...explicitPool(), sourcePage: 2, hasNextSourcePage: true };
  const before = structuredClone(fixture);
  const first = rankRecommendations(fixture, 24);
  assert.deepEqual(
    rankRecommendations(fixture, 12).items,
    first.items.slice(0, 12),
  );
  const exclude = new Set(ids(first));
  const next = rankRecommendations(fixture, 24, exclude);
  assert.equal(next.items.length, 24);
  assert.ok(ids(next).every((id) => !exclude.has(id)));
  for (const batch of [next.items.slice(0, 12), next.items.slice(12)])
    assert.deepEqual(
      [28, 12, 80].map((id) => coverage(batch, id)),
      [8, 2, 2],
    );
  assert.deepEqual(
    rankRecommendations(
      {
        ...fixture,
        items: [...fixture.items].reverse(),
        profile: {
          ...fixture.profile,
          genres: [...fixture.profile.genres].reverse(),
        },
      },
      24,
      exclude,
    ),
    next,
  );
  assert.deepEqual(fixture, before);
  assert.equal(next.nextSourcePage, 2);
  assert.deepEqual(
    rankRecommendations(fixture, 11).items.map((i) => i.movie.id),
    Array.from({ length: 11 }, (_, i) => i + 1),
  );
});

test('8+2+2 protects eight per batch, promotes two related and two broad, and keeps displaced films available', () => {
  const fixture = explorationInput([
    ...[101, 102, 103, 104].map((id) => related(id)),
    ...[201, 202, 203, 204].map((id) => broad(id)),
  ]);
  const result = rankRecommendations(fixture, 24);
  assert.deepEqual(
    ids(result),
    [
      1, 2, 3, 4, 5, 6, 7, 8, 101, 102, 201, 202, 9, 10, 11, 12, 13, 14, 15, 16,
      103, 104, 203, 204,
    ],
  );
  assert.equal(new Set(ids(result)).size, 24);
  assert.deepEqual(
    rankRecommendations(
      { ...fixture, items: [...fixture.items].reverse() },
      24,
    ),
    result,
  );
  assert.deepEqual(rankRecommendations(fixture, 24), result);
  assert.deepEqual(
    ids(rankRecommendations(fixture, 12)),
    ids(result).slice(0, 12),
  );
  assert.equal(result.items[8].reason.code, 'HIGH_RATING_SEED');
  assert.equal(result.items[10].reason.code, 'POPULAR');
});

test('8+2+2 coverage is flexible: 10+1+1 occurs only when one suitable film per source is available', () => {
  for (const [relatedCount, broadCount] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
    [2, 2],
    [3, 3],
  ]) {
    const relatedIds = Array.from({ length: relatedCount }, (_, i) => 101 + i);
    const broadIds = Array.from({ length: broadCount }, (_, i) => 201 + i);
    const result = rankRecommendations(
      explorationInput([
        ...relatedIds.map((id) => related(id)),
        ...broadIds.map((id) => broad(id)),
      ]),
    );
    const promoted = [...relatedIds.slice(0, 2), ...broadIds.slice(0, 2)];
    assert.deepEqual(ids(result), [
      ...Array.from({ length: 12 - promoted.length }, (_, i) => i + 1),
      ...promoted,
    ]);
  }
});

test('behavioral-only personalization also permits the full 8+2+2 selection', () => {
  const result = rankRecommendations(
    explorationInput([related(101), related(102), broad(201), broad(202)], {
      profile: profile([], [[2000, 10, [18]]]),
    }),
  );
  assert.deepEqual(ids(result), [1, 2, 3, 4, 5, 6, 7, 8, 101, 102, 201, 202]);
});

test('overlapping source evidence satisfies both opportunities without duplicated movies or bonuses', () => {
  const both = [101, 102].map((id) => ({
    ...related(id),
    sources: [...related(id).sources, { kind: 'trending', position: 1 }],
  }));
  const result = rankRecommendations(
    explorationInput([...both, broad(201), broad(202)]),
  );
  assert.deepEqual(ids(result), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 101, 102]);
  assert.equal(result.items[10].reason.code, 'HIGH_RATING_SEED');
});

test('qualifying protected films already cover opportunities under actual provisional genre counts', () => {
  const anchors = [
    related(101),
    related(102),
    broad(201, { genreIds: [28] }),
    broad(202, { genreIds: [28] }),
  ];
  const fixture = explorationInput(anchors, { profile: profile([28, 18]) });
  // The provisional twelve contain eight genre-18 films; genre-28 anchors
  // already lead on score and cover both source opportunities.
  const result = rankRecommendations(fixture);
  assert.deepEqual(ids(result), [101, 102, 201, 202, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.ok(
    result.items.every((item) => item.reason.code === 'EXPLICIT_GENRE'),
  );
  assert.deepEqual(
    rankRecommendations({ ...fixture, profile: profile([18, 28]) }),
    result,
  );
});

test('unsuitable source, genre, quality and negative-affinity evidence cannot be promoted', () => {
  const invalid = [
    related(101, { genreIds: [] }),
    related(102, { genreIds: [18, 28] }),
    related(103, { genreIds: [35], voteAverage: 5, voteCount: 100 }),
    related(104, { genreIds: [28] }),
    candidate(105, [{ kind: 'similar', seedMovieId: 9999, position: 1 }], {
      genreIds: [35],
    }),
    candidate(106, [{ kind: 'popular', position: 0 }], { genreIds: [35] }),
    candidate(107, [], { genreIds: [35], voteAverage: 9, voteCount: 100 }),
    broad(108, { genreIds: undefined }),
  ];
  const fixture = explorationInput(invalid, {
    profile: profile([18], [[2000, 1, [28]]]),
  });
  assert.deepEqual(
    ids(rankRecommendations(fixture)),
    // A dominant-genre film can still lead on its original score; it is not
    // eligible for promotion, but the amendment is not a global exclusion.
    [102, ...Array.from({ length: 11 }, (_, i) => i + 1)],
  );
});

test('scarce exploration fills from score order; partial and incomplete batches remain honest', () => {
  const fixture = explorationInput([related(101)], { partial: true });
  const result = rankRecommendations(fixture, 13);
  assert.deepEqual(ids(result), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 101, 12]);
  assert.equal(result.completeness, 'partial');
  assert.deepEqual(
    ids(rankRecommendations(fixture, 11)),
    Array.from({ length: 11 }, (_, i) => i + 1),
  );
  const sparse = {
    ...fixture,
    items: [...fixture.items.slice(0, 8), related(101)],
  };
  assert.deepEqual(
    ids(rankRecommendations(sparse, 24)),
    [1, 2, 3, 4, 5, 6, 7, 8, 101],
  );
});

test('generic and negative-only modes retain strict score ordering across complete batches', () => {
  for (const preference of [empty, profile([], [[2000, 1, [28]]])]) {
    const fixture = explorationInput([broad(201), broad(202)], {
      profile: preference,
      seeds: [],
    });
    const result = rankRecommendations(fixture, 24);
    assert.deepEqual(ids(result), [
      201,
      202,
      ...Array.from({ length: 22 }, (_, i) => i + 1),
    ]);
    assert.equal(result.mode, preference.mode);
  }
});

test('movie affinity uses max plus distinct-genre average, includes neutral genres and preserves negatives', () => {
  const selected = profile([18]);
  close(
    rankingComponents(
      candidate(1, [], { genreIds: [18, 28, 18] }),
      selected,
      [],
    ).G,
    0.875,
  );
  close(
    rankingComponents(
      candidate(1, [], { genreIds: [18, 28, 878] }),
      selected,
      [],
    ).G,
    0.75 + 0.25 / 3,
  );
  assert.equal(rankingComponents(candidate(1), selected, []).G, 0);
  assert.equal(
    rankingComponents(candidate(1, [], { genreIds: undefined }), selected, [])
      .G,
    0,
  );
  const negative = profile([], [[100, 1, [18]]]);
  assert.equal(
    rankingComponents(candidate(1, [], { genreIds: [18] }), negative, []).G,
    -0.25,
  );
  assert.equal(
    rankingComponents(candidate(1, [], { genreIds: [18, 28] }), negative, []).G,
    -0.03125,
  );
});

test('related relevance takes the maximum valid positive seed-position product, never a sum', () => {
  const seeds = [
    seed(100),
    seed(200, 'favorite', 4),
    seed(300, 'rating', 2),
    seed(400, 'favorite', 0),
  ];
  const film = candidate(1, [
    { kind: 'similar', seedMovieId: 100, position: 11 },
    { kind: 'similar', seedMovieId: 200, position: 1 },
    { kind: 'similar', seedMovieId: 200, position: 1 },
    { kind: 'similar', seedMovieId: 300, position: 1 },
    { kind: 'similar', seedMovieId: 400, position: 1 },
    { kind: 'similar', seedMovieId: 999, position: 1 },
  ]);
  const result = rankingComponents(film, empty, seeds);
  close(result.R, 4 / 6);
  assert.equal(result.relatedSeed.tmdbMovieId, 200);
  assert.equal(rankingComponents(candidate(1), empty, seeds).R, 0);
  for (const position of [0, -1, 1.5, 21, NaN])
    assert.equal(
      rankingComponents(
        candidate(1, [{ kind: 'similar', seedMovieId: 100, position }]),
        empty,
        seeds,
      ).R,
      0,
    );
  close(
    rankingComponents(
      candidate(1, [{ kind: 'similar', seedMovieId: 100, position: 20 }]),
      empty,
      seeds,
    ).R,
    0.05,
  );
});

test('audience quality uses the frozen prior and handles missing averages and zero votes', () => {
  const quality = (voteAverage, voteCount) =>
    rankingComponents(candidate(1, [], { voteAverage, voteCount }), empty, [])
      .Q;
  close(quality(8, 100), 0.7);
  close(quality(0, 100), 0.3);
  close(quality(10, 900), 0.96);
  assert.equal(quality(null, 5000), 0.6);
  assert.equal(quality(9, 0), 0.6);
});

test('popularity uses only broad source rank and favors Trending only on equal evidence', () => {
  const film = candidate(1, [
    { kind: 'discover', genreId: 18, position: 1 },
    { kind: 'similar', seedMovieId: 100, position: 1 },
    { kind: 'trending', position: 20 },
    { kind: 'popular', position: 2 },
  ]);
  const result = rankingComponents(film, empty, [seed(100)]);
  assert.equal(result.P, 0.95);
  assert.equal(result.broadSource, 'popular');
  const tie = candidate(1, [
    { kind: 'popular', position: 1 },
    { kind: 'trending', position: 1 },
  ]);
  assert.equal(rankingComponents(tie, empty, []).broadSource, 'trending');
  assert.equal(
    rankingComponents(
      candidate(1, [{ kind: 'discover', genreId: 18, position: 1 }]),
      empty,
      [],
    ).P,
    0,
  );
  assert.equal(
    rankingComponents(
      candidate(1, [{ kind: 'popular', position: 0 }]),
      empty,
      [],
    ).P,
    0,
  );
});

test('request-wide weights redistribute exactly across all inactive-feature combinations', () => {
  const cases = [
    [false, 0, 0, [0, 0, 1, 0]],
    [false, 0, 1, [0, 0, 0.75, 0.25]],
    [false, 1, 0, [0, 0.5, 0.5, 0]],
    [false, 1, 1, [0, 3 / 7, 3 / 7, 1 / 7]],
    [true, 0, 0, [0.8125, 0, 0.1875, 0]],
    [true, 0, 1, [13 / 17, 0, 3 / 17, 1 / 17]],
    [true, 1, 0, [13 / 19, 3 / 19, 3 / 19, 0]],
    [true, 1, 1, [0.65, 0.15, 0.15, 0.05]],
  ];
  for (const [hasGenre, R, P, expected] of cases) {
    const preference = hasGenre ? profile([18]) : empty;
    const components = {
      ...rankingComponents(candidate(1), preference, []),
      R,
      P,
    };
    const weights = rankingWeights(preference, [components]);
    ['G', 'R', 'Q', 'P'].forEach((key, index) =>
      close(weights[key], expected[index]),
    );
  }
  close(rankingWeights(profile([], [[100, 1, [18]]]), []).G, 0.8125);
});

test('worked full-model fixtures rank with the frozen weights and no per-candidate redistribution', () => {
  const selected = profile([18]);
  const seeds = [seed(100)];
  const first = candidate(
    10,
    [
      { kind: 'similar', seedMovieId: 100, position: 1 },
      { kind: 'trending', position: 1 },
    ],
    { genreIds: [18], voteAverage: 8, voteCount: 100 },
  );
  const second = candidate(
    20,
    [
      { kind: 'similar', seedMovieId: 100, position: 20 },
      { kind: 'popular', position: 20 },
    ],
    { genreIds: [18, 28] },
  );
  const third = candidate(30, [], { voteAverage: 10, voteCount: 10000 });
  const features = [first, second, third].map((film) =>
    rankingComponents(film, selected, seeds),
  );
  const weights = rankingWeights(selected, features);
  const score = (feature) =>
    ['G', 'R', 'Q', 'P'].reduce(
      (sum, key) => sum + weights[key] * feature[key],
      0,
    );
  close(score(features[0]), 0.955);
  close(score(features[1]), 0.66875);
  const result = rankRecommendations(
    input([third, second, first], { profile: selected, seeds }),
  );
  assert.deepEqual(
    result.items.map((item) => item.movie.id),
    [10, 20, 30],
  );
});

test('activation scans the complete eligible pool before limiting and related evidence can personalize a generic genre profile', () => {
  const plain = candidate(1, [], { voteAverage: 10, voteCount: 100 });
  const related = candidate(
    2,
    [{ kind: 'similar', seedMovieId: 100, position: 1 }],
    { voteAverage: 0, voteCount: 100000 },
  );
  const result = rankRecommendations(
    input([plain, related], { seeds: [seed(100)] }),
    1,
  );
  assert.equal(result.items[0].movie.id, 2);
  assert.equal(result.mode, 'personalized');
  assert.equal(result.items[0].reason.code, 'HIGH_RATING_SEED');
  const generic = rankRecommendations(input([plain], { seeds: [seed(100)] }));
  assert.equal(
    generic.mode,
    'generic',
    'a seed without candidate provenance is not personalization',
  );
});

test('negative-only profiles demote disliked genres and never fabricate positive reasons', () => {
  const preference = profile([], [[100, 1, [18]]]);
  const result = rankRecommendations(
    input([candidate(1, [], { genreIds: [18] }), candidate(2)], {
      profile: preference,
    }),
  );
  assert.equal(result.mode, 'negative_only');
  assert.deepEqual(
    result.items.map((item) => item.movie.id),
    [2, 1],
  );
  assert.ok(result.items.every((item) => item.reason.code === 'GENERIC'));
});

test('explicit genre reasons use real matches, equal C2 positive affinities and numeric genre-ID ties', () => {
  const film = candidate(
    1,
    [
      { kind: 'similar', seedMovieId: 100, position: 1 },
      { kind: 'trending', position: 1 },
    ],
    { genreIds: [878, 18], voteAverage: 9, voteCount: 1000 },
  );
  assert.deepEqual(reason(film, profile([18, 878]), [seed(100)]), {
    code: 'EXPLICIT_GENRE',
    genreId: 18,
  });
  assert.deepEqual(
    reason(film, profile([18, 878], [[200, 10, [878]]]), [seed(100)]),
    { code: 'EXPLICIT_GENRE', genreId: 18 },
  );
  assert.deepEqual(
    reason(
      candidate(1, [{ kind: 'discover', genreId: 18, position: 1 }], {
        genreIds: [28],
      }),
      profile([18]),
    ),
    { code: 'GENERIC' },
  );
});

test('related reasons use the best contributing R source and seed ID ties with honest missing titles', () => {
  const seeds = [seed(200), seed(100, 'favorite', 4, null)];
  const sources = [
    { kind: 'similar', seedMovieId: 200, position: 11 },
    { kind: 'similar', seedMovieId: 100, position: 6 },
    { kind: 'trending', position: 1 },
  ];
  const film = candidate(1, sources, {
    genreIds: [18],
    voteAverage: 9,
    voteCount: 1000,
  });
  const preference = profile([], [[300, 10, [18]]]);
  assert.deepEqual(reason(film, preference, seeds), {
    code: 'FAVORITE_SEED',
    tmdbMovieId: 100,
    title: null,
  });
  assert.deepEqual(
    reason(
      candidate(1, [{ kind: 'similar', seedMovieId: 200, position: 1 }]),
      empty,
      seeds,
    ),
    { code: 'HIGH_RATING_SEED', tmdbMovieId: 200, title: 'Seed 200' },
  );
});

test('positive inferred genre evidence precedes broad/quality reasons without claiming enjoyment from Watched', () => {
  const film = candidate(1, [{ kind: 'trending', position: 1 }], {
    genreIds: [878, 18],
    voteAverage: 9,
    voteCount: 1000,
  });
  assert.deepEqual(reason(film, profile([], [[100, 10, [18, 878]]])), {
    code: 'BEHAVIORAL_GENRE',
    genreId: 18,
  });
  const watched = effectiveSignals(
    [],
    [
      {
        tmdbMovieId: 100,
        isFavorite: false,
        inWatchlist: false,
        isWatched: true,
        updatedAt: new Date(),
      },
    ],
  );
  const watchedProfile = calculateGenreAffinity(
    [],
    watched,
    new Map([[100, movie(100, { genreIds: [18] })]]),
    null,
  );
  assert.deepEqual(reason(film, watchedProfile), {
    code: 'BEHAVIORAL_GENRE',
    genreId: 18,
  });
});

test('cold-start and fallback reasons follow best broad evidence, audience thresholds, then generic', () => {
  const quality = { voteAverage: 7, voteCount: 100 };
  assert.deepEqual(
    reason(
      candidate(
        1,
        [
          { kind: 'popular', position: 1 },
          { kind: 'trending', position: 1 },
        ],
        quality,
      ),
    ),
    { code: 'TRENDING' },
  );
  assert.deepEqual(
    reason(
      candidate(
        1,
        [
          { kind: 'trending', position: 20 },
          { kind: 'popular', position: 1 },
        ],
        quality,
      ),
    ),
    { code: 'POPULAR' },
  );
  assert.deepEqual(reason(candidate(1, [], quality)), {
    code: 'AUDIENCE_QUALITY',
  });
  assert.deepEqual(
    reason(candidate(1, [], { voteAverage: 9, voteCount: 99 })),
    { code: 'GENERIC' },
  );
  assert.deepEqual(
    reason(candidate(1, [], { voteAverage: 6.999, voteCount: 100 })),
    { code: 'GENERIC' },
  );
  assert.deepEqual(
    reason(candidate(1, [{ kind: 'similar', seedMovieId: 999, position: 1 }])),
    { code: 'GENERIC' },
  );
  assert.equal(
    rankRecommendations(
      input([candidate(1, [{ kind: 'trending', position: 1 }])]),
    ).mode,
    'generic',
  );
  const personalFallback = rankRecommendations(
    input([candidate(1)], { profile: profile([18]) }),
  );
  assert.equal(personalFallback.mode, 'personalized');
  assert.deepEqual(personalFallback.items[0].reason, { code: 'GENERIC' });
});

test('exact ties use numeric TMDB IDs while close unrounded scores retain their ordering', () => {
  assert.deepEqual(
    rankRecommendations(input([candidate(12), candidate(2)])).items.map(
      (item) => item.movie.id,
    ),
    [2, 12],
  );
  const closeScores = [
    candidate(1, [], { voteAverage: 7, voteCount: 100 }),
    candidate(2, [], { voteAverage: 7 + 1e-10, voteCount: 100 }),
  ];
  assert.deepEqual(
    rankRecommendations(input(closeScores)).items.map((item) => item.movie.id),
    [2, 1],
  );
});

test('limits, sparse/empty results and partial completeness preserve deterministic payloads without scores/provenance', () => {
  const items = Array.from({ length: 30 }, (_, index) => candidate(30 - index));
  assert.equal(rankRecommendations(input(items)).items.length, 12);
  assert.equal(rankRecommendations(input(items), 24).items.length, 24);
  const limited = rankRecommendations(input(items), 1);
  assert.equal(limited.items[0].movie.id, 1);
  assert.deepEqual(Object.keys(limited.items[0]), ['movie', 'reason']);
  assert.deepEqual(rankRecommendations(input([], { partial: true }), 24), {
    items: [],
    limit: 24,
    mode: 'generic',
    completeness: 'partial',
    nextSourcePage: 1,
  });
  assert.equal(rankRecommendations(input([candidate(1)])).items.length, 1);
  for (const value of [0, 25, -1, 1.5, NaN, Infinity, '12', null])
    assert.throws(() => rankRecommendations(input(items), value), RangeError);
});

test('existing merged provenance feeds ranking unchanged and input/per-source ordering does not change output', () => {
  const merged = mergeCandidates([
    {
      source: { kind: 'discover', genreId: 18 },
      items: [movie(1, { genreIds: [18] }), movie(2)],
    },
    {
      source: { kind: 'similar', seedMovieId: 100 },
      items: [movie(2), movie(1, { genreIds: [18] })],
    },
    {
      source: { kind: 'trending' },
      items: [movie(2), movie(1, { genreIds: [18] })],
    },
  ]);
  const original = input(merged, {
    profile: profile([18]),
    seeds: [seed(100)],
    partial: true,
  });
  const before = structuredClone(original);
  const frozen = (value) => {
    if (value && typeof value === 'object') {
      Object.values(value).forEach(frozen);
      Object.freeze(value);
    }
    return value;
  };
  const result = rankRecommendations(frozen(original));
  assert.deepEqual(original, before);
  const reordered = {
    ...before,
    items: [...before.items]
      .reverse()
      .map((item) => ({ ...item, sources: [...item.sources].reverse() })),
    seeds: [...before.seeds].reverse(),
    profile: {
      ...before.profile,
      genres: [...before.profile.genres].reverse(),
    },
  };
  assert.deepEqual(rankRecommendations(reordered), result);
});

test('continuation distinguishes unused candidates, unsearched pages, partial retries and bounded exhaustion', () => {
  const items = Array.from({ length: 30 }, (_, i) => candidate(i + 1));
  const pool = input(items, { sourcePage: 2, hasNextSourcePage: true });
  assert.equal(rankRecommendations(pool, 24).nextSourcePage, 2);
  const exclude = new Set(Array.from({ length: 24 }, (_, i) => i + 1));
  assert.equal(rankRecommendations(pool, 24, exclude).nextSourcePage, 3);
  assert.equal(
    rankRecommendations(
      { ...pool, sourcePage: 3, hasNextSourcePage: false },
      24,
      exclude,
    ).nextSourcePage,
    null,
  );
  assert.equal(
    rankRecommendations({ ...pool, items: [], partial: true }, 24)
      .nextSourcePage,
    2,
  );
  assert.equal(
    rankRecommendations({ ...pool, items: [], partial: false }, 24)
      .nextSourcePage,
    3,
  );
  const nextPage = {
    ...pool,
    items: pool.items.map((c) => ({
      ...c,
      sources: c.sources.map((s) => ({ ...s, sourcePage: 2 })),
    })),
  };
  assert.deepEqual(
    rankRecommendations(pool, 24).items,
    rankRecommendations(nextPage, 24).items,
  );
});
