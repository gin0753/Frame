const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { parseEnv } = require('node:util');

test(
  'isolated PostgreSQL bulk membership updates preserve ownership, independence, atomicity and write ordering',
  { timeout: 30000 },
  async () => {
    const previous = { ...process.env };
    const env = parseEnv(
      readFileSync(resolve(__dirname, '../../../.env.library.local'), 'utf8'),
    );
    const url = new URL(env.DATABASE_URL);
    assert.equal(url.hostname, '127.0.0.1');
    assert.equal(url.pathname, '/frame_dev');
    assert.match(
      url.searchParams.get('schema'),
      /^frame_library_dev_[a-f0-9]{32}$/,
    );
    Object.assign(process.env, env);
    const { DatabaseService } = require('../dist/database/database.service');
    const { LibraryService } = require('../dist/library/library.service');
    const db = new DatabaseService();
    const otherDb = new DatabaseService();
    const owners = [];
    try {
      const [identity] = await db.client
        .$queryRaw`SELECT (SELECT oid::int FROM pg_database WHERE datname = current_database()) AS database_oid, (SELECT oid::int FROM pg_namespace WHERE nspname = ${db.schema}) AS schema_oid`;
      assert.equal(
        `${identity.database_oid}:${identity.schema_oid}`,
        env.FRAME_LIBRARY_DEV_ATTESTATION,
      );
      for (let i = 0; i < 2; i++)
        owners.push(
          await db.client.user.create({
            data: {
              email: `bulk-${randomUUID()}@example.invalid`,
              displayName: 'Bulk verification',
            },
          }),
        );
      const owner = owners[0].id,
        other = owners[1].id;
      const service = new LibraryService(db),
        parallel = new LibraryService(otherDb);
      await db.client.libraryEntry.createMany({
        data: Array.from({ length: 125 }, (_, i) => ({
          userId: owner,
          tmdbMovieId: i + 1,
          inWatchlist: true,
          isFavorite: true,
          isWatched: true,
          viewedOn: new Date('2020-02-29T00:00:00Z'),
        })),
      });
      await service.patch(other, 1, { inWatchlist: true });
      assert.deepEqual(
        await service.remove(owner, {
          collection: 'watchlist',
          scope: 'selected',
          movieIds: [1, 2, 2, 999],
        }),
        { removedCount: 2 },
      );
      let row = (await service.memberships(owner, [1])).items[0];
      assert.equal(row.inWatchlist, false);
      assert.equal(row.isFavorite, true);
      assert.equal(row.isWatched, true);
      assert.equal(row.viewedOn, '2020-02-29');
      assert.equal(
        (await service.memberships(other, [1])).items[0].inWatchlist,
        true,
      );
      assert.deepEqual(
        await service.remove(owner, { collection: 'watchlist', scope: 'all' }),
        { removedCount: 123 },
      );
      assert.equal((await service.collection(owner, 'watchlist', 1)).total, 0);
      assert.equal(
        (await service.collection(owner, 'favorites', 7)).total,
        125,
      );
      assert.deepEqual(
        await service.remove(owner, { collection: 'watched', scope: 'all' }),
        { removedCount: 125 },
      );
      assert.equal(
        await db.client.libraryEntry.count({
          where: { userId: owner, viewedOn: { not: null } },
        }),
        0,
      );
      assert.equal(
        await db.client.libraryEntry.count({
          where: { userId: owner, isFavorite: true },
        }),
        125,
      );
      const failing = new LibraryService({
        client: {
          $transaction: (operation) =>
            db.client.$transaction(async (tx) =>
              operation({
                $queryRaw: tx.$queryRaw.bind(tx),
                libraryEntry: {
                  updateMany: async (args) => {
                    await tx.libraryEntry.updateMany(args);
                    throw new Error('Injected rollback');
                  },
                },
              }),
            ),
        },
      });
      await assert.rejects(
        failing.remove(owner, { collection: 'favorites', scope: 'all' }),
        /Injected rollback/,
      );
      assert.equal(
        await db.client.libraryEntry.count({
          where: { userId: owner, isFavorite: true },
        }),
        125,
      );
      let release, entered;
      const gate = new Promise((resolve) => (release = resolve)),
        locked = new Promise((resolve) => (entered = resolve));
      const held = new LibraryService({
        client: {
          $transaction: (operation) =>
            db.client.$transaction(async (tx) =>
              operation({
                $queryRaw: tx.$queryRaw.bind(tx),
                libraryEntry: {
                  createMany: async (args) => {
                    entered();
                    await gate;
                    return tx.libraryEntry.createMany(args);
                  },
                  updateMany: tx.libraryEntry.updateMany.bind(tx.libraryEntry),
                  findUniqueOrThrow: tx.libraryEntry.findUniqueOrThrow.bind(
                    tx.libraryEntry,
                  ),
                },
              }),
            ),
        },
      });
      const inserting = held.patch(owner, 200, { inWatchlist: true });
      await locked;
      let completed = false;
      const clearing = parallel
        .remove(owner, { collection: 'watchlist', scope: 'all' })
        .then((result) => {
          completed = true;
          return result;
        });
      // Yield to the competing transaction while its owner lock is held.
      await new Promise((resolve) => setTimeout(resolve, 50));
      assert.equal(completed, false);
      release();
      await inserting;
      assert.deepEqual(await clearing, { removedCount: 1 });
      assert.equal(
        (await service.memberships(owner, [200])).items[0].inWatchlist,
        false,
      );
      await Promise.all([
        service.remove(owner, { collection: 'favorites', scope: 'all' }),
        parallel.patch(owner, 1, { isWatched: true, viewedOn: '2020-01-01' }),
      ]);
      row = (await service.memberships(owner, [1])).items[0];
      assert.equal(row.isFavorite, false);
      assert.equal(row.isWatched, true);
      assert.equal(row.viewedOn, '2020-01-01');
      assert.equal(
        await db.client.libraryEntry.count({
          where: { userId: owner, tmdbMovieId: 200 },
        }),
        1,
        'all-false records follow existing PATCH retention',
      );
    } finally {
      for (const owner of owners)
        await db.client.user.delete({ where: { id: owner.id } });
      await db.onApplicationShutdown();
      await otherDb.onApplicationShutdown();
      for (const key of Object.keys(process.env))
        if (!(key in previous)) delete process.env[key];
      Object.assign(process.env, previous);
    }
  },
);
