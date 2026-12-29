const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../dist/main');
const { AuthService } = require('../dist/auth/auth.service');
const { DatabaseService } = require('../dist/database/database.service');
const { CatalogService } = require('../dist/catalog/catalog.service');
const {
  PreferenceSignalsService,
} = require('../dist/recommendations/preference-signals.service');
const {
  CandidateGenerationService,
} = require('../dist/recommendations/candidate-generation.service');
const {
  calculateGenreAffinity,
} = require('../dist/recommendations/genre-affinity');
const {
  CatalogUnavailableException,
} = require('../dist/common/catalog-unavailable.exception');
const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'test@example.invalid',
  displayName: 'Test',
  avatarUrl: null,
  authentication: { providers: ['password'], canChangePassword: true },
};
const movie = (id) => ({
  id,
  source: 'tmdb',
  title: `Film ${id}`,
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
test('client cancellation stops orchestration and removes request/response listeners', async () => {
  const { EventEmitter } = require('node:events');
  const {
    RecommendationsController,
  } = require('../dist/recommendations/recommendations.controller');
  let signal;
  const controller = new RecommendationsController({
    generate: async (_id, active) => {
      signal = active;
      return new Promise(() => {});
    },
  });
  const request = Object.assign(new EventEmitter(), { frameUser: user });
  const response = new EventEmitter();
  const pending = controller.read(request, { limit: '12' }, response);
  request.emit('aborted');
  await assert.rejects(() => pending, { status: 503, reason: 'cancelled' });
  assert.equal(signal.aborted, true);
  assert.equal(request.listenerCount('aborted'), 0);
  assert.equal(response.listenerCount('close'), 0);
});

test(
  'real recommendation HTTP guards and orchestration: limits, privacy, exclusions, partial/empty/unavailable and production gate',
  { timeout: 20000 },
  async () => {
    const previous = { ...process.env };
    Object.assign(process.env, {
      NODE_ENV: 'test',
      FRAME_LIBRARY_ISOLATED_TEST_MODE: 'true',
      DATABASE_URL:
        'postgresql://frame_test:synthetic@127.0.0.1:5434/frame_test?schema=frame_test_http',
      TMDB_ENABLED: 'false',
    });
    let app, server;
    try {
      app = await createApp();
      let owner = user.id,
        excluded = [1],
        failEligibility = false,
        providerFailure = false,
        partial = false,
        empty = false,
        badResponse = false;
      let preferenceProfile = calculateGenreAffinity([], [], new Map(), null);
      app.get(AuthService).currentSession = async (token) => {
        if (token !== 'valid')
          throw Object.assign(
            new (require('@nestjs/common').UnauthorizedException)(),
          );
        return { user: { ...user, id: owner }, sessionId: 'session' };
      };
      const tx = {
        user: { findFirst: async () => ({ id: owner }) },
        libraryEntry: {
          findMany: async (query) => {
            assert.equal(query.where.userId, owner);
            if (failEligibility) throw new Error('private database error');
            return excluded.map((tmdbMovieId) => ({ tmdbMovieId }));
          },
        },
        rating: {
          findMany: async (query) => {
            assert.equal(query.where.userId, owner);
            return [];
          },
        },
      };
      app.get(DatabaseService).client.$transaction = async (work) => work(tx);
      const preferences = app.get(PreferenceSignalsService);
      preferences.read = async (id) => {
        assert.equal(id, owner);
        return {
          profile: preferenceProfile,
          signals: [],
          movies: new Map(),
          partial,
          metadataAttempts: 0,
        };
      };
      const catalog = app.get(CatalogService);
      let listReads = 0;
      catalog.trending = async () => {
        listReads++;
        if (providerFailure) throw new CatalogUnavailableException(503);
        return {
          items: empty
            ? []
            : Array.from({ length: 20 }, (_, i) => ({
                ...movie(i + 1),
                ...(badResponse ? { title: null } : {}),
              })),
        };
      };
      let requestedPopularPage = 0;
      catalog.popular = async (page) => {
        requestedPopularPage = page;
        listReads++;
        if (providerFailure || partial)
          throw new CatalogUnavailableException(502);
        return { items: page > 1 ? [movie(100 + page)] : [], totalPages: 3 };
      };
      catalog.discover = async () => ({ items: [] });
      await app.listen(0, '127.0.0.1');
      server = app.getHttpServer();
      const origin = await app.getUrl();
      console.log(
        JSON.stringify({
          event: 'owned_test_server',
          pid: process.pid,
          startTime: new Date(
            Date.now() - process.uptime() * 1000,
          ).toISOString(),
          command: process.argv.join(' '),
          origin,
          ownership: 'test process, no launcher children',
        }),
      );
      const read = (query = '', expected = owner, cookie = 'valid') =>
        fetch(`${origin}/api/v1/me/recommendations${query}`, {
          headers: {
            cookie: `frame_session=${cookie}`,
            'x-frame-expected-user-id': expected,
          },
        });
      const check = (response, status) => {
        assert.equal(response.status, status);
        assert.equal(
          response.headers.get('cache-control'),
          'private, no-store',
        );
      };
      check(await read('', owner, 'invalid'), 401);
      check(await read('', '22222222-2222-4222-8222-222222222222'), 401);
      for (const query of [
        '?sourcePage=0',
        '?sourcePage=4',
        '?sourcePage=2&sourcePage=3',
        '?limit=0',
        '?limit=25',
        '?limit=01',
        '?limit=12&limit=1',
        '?userId=other',
        '?excludeIds=1,1',
        '?excludeIds=0',
        '?excludeIds=2147483648',
        '?excludeIds=1&excludeIds=2',
        `?excludeIds=${Array.from({ length: 73 }, (_, i) => i + 1).join(',')}`,
      ])
        check(await read(query), 400);
      const standard = await read();
      check(standard, 200);
      const result = await standard.json();
      assert.equal(result.limit, 12);
      assert.equal(result.items.length, 12);
      assert.ok(
        result.items.every(
          (item) => item.movie.id !== 1 && item.reason.code === 'TRENDING',
        ),
      );
      assert.equal(result.mode, 'generic');
      const fresh = await (await read('?limit=24&excludeIds=2,3')).json();
      assert.deepEqual(
        fresh.items.map((item) => item.movie.id),
        Array.from({ length: 17 }, (_, i) => i + 4),
      );
      const allIds = Array.from({ length: 20 }, (_, i) => i + 1).join(',');
      const beforeExhaustion = listReads;
      const exhausted = await read(`?limit=24&excludeIds=${allIds}`);
      check(exhausted, 200);
      assert.deepEqual((await exhausted.json()).items, []);
      assert.equal(
        listReads - beforeExhaustion,
        2,
        'exhaustion never adds source pages or refill requests',
      );
      const pageTwo = await (
        await read(`?limit=24&sourcePage=2&excludeIds=${allIds}`)
      ).json();
      assert.equal(requestedPopularPage, 2);
      assert.deepEqual(
        pageTwo.items.map((item) => item.movie.id),
        [102],
      );
      assert.equal(pageTwo.nextSourcePage, 3);
      const pageThree = await (
        await read(`?limit=24&sourcePage=3&excludeIds=${allIds}`)
      ).json();
      assert.equal(pageThree.nextSourcePage, null);
      partial = true;
      const incomplete = await (
        await read(`?limit=24&excludeIds=${allIds}`)
      ).json();
      assert.equal(incomplete.completeness, 'partial');
      assert.deepEqual(incomplete.items, []);
      partial = false;
      const limited = await read('?limit=1');
      check(limited, 200);
      assert.equal((await limited.json()).items.length, 1);
      preferenceProfile = calculateGenreAffinity([18], [], new Map(), null);
      const personalized = await (await read()).json();
      assert.equal(personalized.mode, 'personalized');
      assert.equal(personalized.items[0].reason.code, 'EXPLICIT_GENRE');
      preferenceProfile = calculateGenreAffinity(
        [],
        [
          {
            tmdbMovieId: 99,
            kind: 'rating',
            weight: -4,
            updatedAt: new Date(),
          },
        ],
        new Map([[99, { ...movie(99), genreIds: [18] }]]),
        null,
      );
      const negative = await (await read()).json();
      assert.equal(negative.mode, 'negative_only');
      assert.equal(negative.items[0].reason.code, 'TRENDING');
      preferenceProfile = calculateGenreAffinity([], [], new Map(), null);
      badResponse = true;
      check(await read(), 500);
      badResponse = false;
      owner = '22222222-2222-4222-8222-222222222222';
      excluded = [2];
      const other = await (await read('?limit=24')).json();
      assert.ok(other.items.some((item) => item.movie.id === 1));
      assert.ok(!other.items.some((item) => item.movie.id === 2));
      partial = true;
      empty = true;
      const partialEmpty = await (await read()).json();
      assert.deepEqual(partialEmpty.items, []);
      assert.equal(partialEmpty.completeness, 'partial');
      partial = false;
      const completeEmpty = await (await read()).json();
      assert.equal(completeEmpty.completeness, 'complete');
      providerFailure = true;
      check(await read(), 503);
      providerFailure = false;
      empty = false;
      failEligibility = true;
      check(await read(), 503);
      failEligibility = false;
      process.env.NODE_ENV = 'production';
      process.env.FRAME_LIBRARY_PRODUCTION_ENABLED = 'true';
      check(await read(), 503);
      process.env.NODE_ENV = 'test';
      process.env.FRAME_LIBRARY_ISOLATED_TEST_MODE = 'false';
      check(await read(), 503);
      process.env.FRAME_LIBRARY_ISOLATED_TEST_MODE = 'true';
      const generate = app.get(CandidateGenerationService).generate;
      app.get(CandidateGenerationService).generate = async (_id, signal) => {
        await new Promise((resolve) =>
          signal.addEventListener('abort', resolve, { once: true }),
        );
        throw new CatalogUnavailableException(503);
      };
      check(await read(), 503);
      app.get(CandidateGenerationService).generate = generate;
    } finally {
      await app?.close();
      if (server) assert.equal(server.listening, false);
      for (const key of Object.keys(process.env))
        if (!(key in previous)) delete process.env[key];
      Object.assign(process.env, previous);
    }
  },
);
