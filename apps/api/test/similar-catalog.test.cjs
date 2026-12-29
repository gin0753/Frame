const { test } = require('node:test');
const assert = require('node:assert/strict');
const { TmdbAdapter } = require('../dist/catalog/tmdb/tmdb.adapter');
const { CatalogService } = require('../dist/catalog/catalog.service');
const { CatalogCoordinator } = require('../dist/catalog/catalog.coordinator');
const { catalogPolicy } = require('../dist/catalog/catalog.policy');
const {
  PreferenceSignalsService,
} = require('../dist/recommendations/preference-signals.service');
const {
  CandidateGenerationService,
} = require('../dist/recommendations/candidate-generation.service');
const imageConfig = {
  images: {
    secure_base_url: 'https://image.tmdb.org/t/p/',
    poster_sizes: ['w500'],
    backdrop_sizes: ['w1280'],
  },
};
const raw = (id) => ({
  id,
  title: `Film ${id}`,
  vote_count: 0,
  genre_ids: [35],
  adult: false,
  video: false,
});
const page = (items) => ({
  page: 1,
  results: items,
  total_pages: items.length ? 1 : 0,
  total_results: items.length,
});
const json = (body) =>
  new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json' },
  });

test('Similar uses only the approved endpoint, validates IDs, normalizes MovieSummary and retains no completed pages', async () => {
  const paths = [];
  const adapter = new TmdbAdapter({
    config: { enabled: true, token: 'synthetic-token' },
    fetch: async (input) => {
      const url = new URL(input);
      paths.push(url.pathname);
      assert.equal(url.searchParams.get('language'), 'en-US');
      return json(
        url.pathname.endsWith('/configuration') ? imageConfig : page([raw(42)]),
      );
    },
  });
  const coordinator = new CatalogCoordinator(catalogPolicy({}));
  try {
    const catalog = new CatalogService(adapter, coordinator);
    const result = await catalog.similar(10);
    assert.equal(result.items[0].id, 42);
    assert.equal(result.items[0].attribution.provider, 'tmdb');
    await catalog.similar(10);
    assert.equal(
      paths.filter((path) => path.endsWith('/10/similar')).length,
      2,
    );
    assert.ok(!paths.some((path) => path.includes('recommendations')));
    for (const id of [0, -1, 1.2, 2147483648])
      assert.throws(
        () => adapter.similar(id),
        (error) => error.category === 'INVALID_REQUEST',
      );
  } finally {
    coordinator.onModuleDestroy();
  }
});

test('candidate-only Catalog policy rejects confirmed unsuitable pages without changing ordinary catalog output', async () => {
  for (const flag of ['adult', 'video']) {
    const adapter = new TmdbAdapter({
      config: { enabled: true, token: 'synthetic-token' },
      fetch: async (url) =>
        json(
          String(url).includes('/configuration')
            ? imageConfig
            : page([{ ...raw(42), [flag]: true }]),
        ),
    });
    const coordinator = new CatalogCoordinator(catalogPolicy({}));
    try {
      const catalog = new CatalogService(adapter, coordinator);
      await assert.rejects(() => catalog.similar(10), { status: 502 });
      await assert.rejects(() => catalog.popular(1, undefined, true), {
        status: 502,
      });
      assert.equal((await catalog.popular(1)).items.length, 1);
    } finally {
      coordinator.onModuleDestroy();
    }
  }
});

test('real Catalog dependency calls keep the full signal/candidate pipeline below 40 outbound attempts', async () => {
  const requests = [];
  const adapter = new TmdbAdapter({
    config: { enabled: true, token: 'synthetic-token' },
    fetch: async (input) => {
      const url = new URL(input);
      requests.push(url);
      if (url.pathname.endsWith('/configuration')) return json(imageConfig);
      if (url.pathname.endsWith('/genre/movie/list'))
        return json({
          genres: [18, 28, 35, 878].map((id) => ({ id, name: `Genre ${id}` })),
        });
      const detail = url.pathname.match(/^\/3\/movie\/(\d+)$/);
      if (detail)
        return json({
          ...raw(Number(detail[1])),
          genres: [{ id: 35, name: 'Comedy' }],
        });
      assert.equal(url.searchParams.get('page') ?? '1', '1');
      assert.ok(!url.pathname.includes('/recommendations'));
      return json(page(Array.from({ length: 20 }, (_, i) => raw(1000 + i))));
    },
  });
  const coordinator = new CatalogCoordinator(catalogPolicy({}));
  const rows = Array.from({ length: 8 }, (_, i) => ({
    tmdbMovieId: i + 1,
    score: 10,
    updatedAt: new Date('2026-12-18T00:00:00Z'),
  }));
  const tx = {
    user: {
      findFirst: async () => ({
        id: 'owner',
        preferredGenreIds: [18, 28, 878],
      }),
    },
    libraryEntry: { findMany: async () => [] },
    rating: {
      findMany: async (query) =>
        query.where.tmdbMovieId || query.where.score?.lte ? [] : rows,
    },
  };
  const db = { client: { $transaction: async (work) => work(tx) } };
  try {
    const catalog = new CatalogService(adapter, coordinator);
    const service = new CandidateGenerationService(
      new PreferenceSignalsService(db, catalog),
      catalog,
      db,
    );
    const result = await service.generate('owner');
    assert.equal(result.sourceOperations, 9);
    assert.equal(result.seeds.length, 3);
    assert.equal(
      requests.filter((url) => /^\/3\/movie\/\d+$/.test(url.pathname)).length,
      8,
      'only signal movies get details',
    );
    assert.equal(
      requests.filter((url) => url.pathname.endsWith('/similar')).length,
      3,
    );
    assert.equal(
      requests.filter((url) => url.pathname.endsWith('/discover/movie')).length,
      4,
    );
    assert.ok(requests.length <= 39, `outbound attempts: ${requests.length}`);
    assert.equal(result.partial, false);
    assert.equal(result.items.length, 20);
  } finally {
    coordinator.onModuleDestroy();
  }
});

test('Similar forwards pages two and three and separates coordinated page identities', async () => {
  const requested = [];
  const adapter = new TmdbAdapter({
    config: { enabled: true, token: 'synthetic-token' },
    fetch: async (input) => {
      const url = new URL(input);
      if (url.pathname.endsWith('/configuration')) return json(imageConfig);
      const sourcePage = Number(url.searchParams.get('page'));
      requested.push(sourcePage);
      return json({
        page: sourcePage,
        results: [raw(40 + sourcePage)],
        total_pages: 3,
        total_results: 60,
      });
    },
  });
  const coordinator = new CatalogCoordinator(catalogPolicy({}));
  try {
    const catalog = new CatalogService(adapter, coordinator);
    const results = await Promise.all([
      catalog.similar(10, undefined, 2),
      catalog.similar(10, undefined, 3),
    ]);
    assert.deepEqual(
      results.map((result) => result.page),
      [2, 3],
    );
    assert.deepEqual(
      results.map((result) => result.items[0].id),
      [42, 43],
    );
    assert.deepEqual(requested.sort(), [2, 3]);
    for (const page of [0, 4, 1.5])
      assert.throws(
        () => adapter.similar(10, { page }),
        (error) => error.category === 'INVALID_REQUEST',
      );
  } finally {
    coordinator.onModuleDestroy();
  }
});
