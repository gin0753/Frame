const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const { Pool } = require('pg');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');

test(
  'isolated candidate eligibility checks the full pool with account isolation and fresh exclusions',
  { timeout: 60000 },
  async () => {
    const old = { ...process.env };
    localEnvironment();
    const target = testTarget(
      process.env.TEST_DATABASE_URL,
      process.env.TEST_DATABASE_URL,
    );
    const schema = `frame_test_${randomUUID().replaceAll('-', '')}`;
    const admin = new Pool({ connectionString: target.href, max: 1 });
    const url = new URL(target);
    url.searchParams.set('schema', schema);
    let database;
    try {
      await admin.query(`CREATE SCHEMA "${schema}"`);
      const migration = spawnSync(
        process.execPath,
        [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
        {
          cwd: resolve(__dirname, '..'),
          env: { ...process.env, DATABASE_URL: url.href },
          encoding: 'utf8',
          timeout: 30000,
        },
      );
      assert.equal(migration.status, 0, 'isolated migration failed');
      process.env.DATABASE_URL = url.href;
      const { DatabaseService } = require('../dist/database/database.service');
      const {
        PreferenceSignalsService,
      } = require('../dist/recommendations/preference-signals.service');
      const {
        CandidateGenerationService,
      } = require('../dist/recommendations/candidate-generation.service');
      database = new DatabaseService();
      const db = database.client;
      const first = await db.user.create({
        data: {
          email: randomUUID() + '@example.invalid',
          displayName: 'First',
        },
      });
      const second = await db.user.create({
        data: {
          email: randomUUID() + '@example.invalid',
          displayName: 'Second',
        },
      });
      await db.rating.createMany({
        data: [
          { userId: first.id, tmdbMovieId: 1, score: 5 },
          { userId: first.id, tmdbMovieId: 2, score: 1 },
          { userId: first.id, tmdbMovieId: 3, score: 10 },
          { userId: second.id, tmdbMovieId: 8, score: 8 },
        ],
      });
      await db.libraryEntry.createMany({
        data: [
          { userId: first.id, tmdbMovieId: 4, isFavorite: true },
          { userId: first.id, tmdbMovieId: 5, inWatchlist: true },
          { userId: first.id, tmdbMovieId: 6, isWatched: true },
          { userId: first.id, tmdbMovieId: 10 },
          { userId: second.id, tmdbMovieId: 8, isWatched: true },
        ],
      });
      await db.review.create({
        data: {
          userId: first.id,
          tmdbMovieId: 9,
          body: 'A private review does not exclude a movie.',
        },
      });
      let inserted = false;
      const items = Array.from({ length: 12 }, (_, i) => ({
        id: i + 1,
        title: `Film ${i + 1}`,
        genreIds: [18],
        releaseDate: i === 10 ? '2099-01-01' : null,
        posterUrl: null,
        backdropUrl: null,
      }));
      const page = async () => ({ items });
      const catalog = {
        genres: async () => ({ items: [{ id: 18, name: 'Drama' }] }),
        detail: async (id) => items.find((movie) => movie.id === id),
        discover: page,
        similar: page,
        popular: page,
        trending: async () => {
          if (!inserted) {
            inserted = true;
            await db.libraryEntry.create({
              data: { userId: first.id, tmdbMovieId: 12, isWatched: true },
            });
          }
          return { items };
        },
      };
      const service = new CandidateGenerationService(
        new PreferenceSignalsService(database, catalog),
        catalog,
        database,
      );
      const a = await service.generate(first.id);
      assert.deepEqual(
        a.items.map((candidate) => candidate.movie.id),
        [7, 8, 9, 10, 11],
      );
      assert.equal(a.partial, false);
      assert.ok(
        a.items.every((candidate) => candidate.movie.posterUrl === null),
      );
      assert.equal(
        a.items.find((candidate) => candidate.movie.id === 11).movie
          .releaseDate,
        '2099-01-01',
      );
      const b = await service.generate(second.id);
      assert.ok(!b.items.some((candidate) => candidate.movie.id === 8));
      assert.ok(b.items.some((candidate) => candidate.movie.id === 12));
      assert.ok(b.items.some((candidate) => candidate.movie.id === 1));
    } finally {
      try {
        await database?.onApplicationShutdown();
      } finally {
        try {
          await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        } finally {
          await admin.end();
          for (const key of Object.keys(process.env))
            if (!(key in old)) delete process.env[key];
          Object.assign(process.env, old);
        }
      }
    }
  },
);
