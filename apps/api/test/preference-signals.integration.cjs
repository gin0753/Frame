const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const { Pool } = require('pg');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');

test(
  'isolated preference signal persistence: owner isolation, rating overrides, fresh edits and deletion',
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
      database = new DatabaseService();
      const db = database.client;
      const first = await db.user.create({
        data: {
          email: randomUUID() + '@example.invalid',
          displayName: 'First',
          preferredGenreIds: [878],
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
          { userId: first.id, tmdbMovieId: 1, score: 10 },
          { userId: first.id, tmdbMovieId: 2, score: 5 },
          { userId: second.id, tmdbMovieId: 1, score: 1 },
        ],
      });
      await db.libraryEntry.createMany({
        data: [
          {
            userId: first.id,
            tmdbMovieId: 1,
            isFavorite: true,
            isWatched: true,
          },
          { userId: first.id, tmdbMovieId: 2, isFavorite: true },
          { userId: first.id, tmdbMovieId: 3, inWatchlist: true },
          { userId: first.id, tmdbMovieId: 4, isWatched: true },
          { userId: second.id, tmdbMovieId: 1, isFavorite: true },
        ],
      });
      const requests = [];
      const service = new PreferenceSignalsService(database, {
        genres: async () => ({ items: [{ id: 18 }, { id: 28 }, { id: 878 }] }),
        detail: async (id) => {
          requests.push(id);
          return { id, title: `Film ${id}`, genreIds: id === 1 ? [18] : [28] };
        },
      });
      const a = await service.read(first.id);
      assert.deepEqual(
        a.signals.map((s) => [s.tmdbMovieId, s.weight]),
        [
          [1, 6],
          [3, 1.5],
          [4, 0.5],
        ],
      );
      assert.equal(a.profile.positiveTotal, 8);
      assert.equal(a.profile.negativeTotal, 0);
      assert.ok(
        a.profile.genres.some((g) => g.genreId === 878 && g.hybrid === 0.6),
      );
      assert.ok(
        !requests.includes(2),
        'neutral-rated Favorite is never enriched',
      );
      const b = await service.read(second.id);
      assert.deepEqual(
        b.signals.map((s) => [s.tmdbMovieId, s.weight]),
        [[1, -4]],
      );
      assert.equal(b.profile.mode, 'negative_only');
      assert.deepEqual(
        b.profile.genres.map((g) => [g.genreId, g.hybrid]),
        [[18, -0.25]],
      );
      await db.rating.delete({
        where: { userId_tmdbMovieId: { userId: second.id, tmdbMovieId: 1 } },
      });
      assert.equal(
        (await service.read(second.id)).signals[0].weight,
        4,
        'deleting rating exposes Favorite on next read',
      );
      await db.user.update({
        where: { id: first.id },
        data: { preferredGenreIds: [28] },
      });
      assert.ok(
        !(await service.read(first.id)).profile.genres.some(
          (g) => g.genreId === 878,
        ),
      );
      await db.user.update({
        where: { id: second.id },
        data: { deletedAt: new Date() },
      });
      const before = requests.length;
      await assert.rejects(() => service.read(second.id), { status: 401 });
      await db.user.delete({ where: { id: first.id } });
      await assert.rejects(() => service.read(first.id), { status: 401 });
      assert.equal(requests.length, before);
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
