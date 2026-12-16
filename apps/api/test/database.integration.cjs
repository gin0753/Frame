const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const { spawnSync, fork } = require('node:child_process');
const { once } = require('node:events');
const { createServer } = require('node:net');
const { resolve } = require('node:path');
const { setTimeout: pause } = require('node:timers/promises');
const { Pool } = require('pg');
const {
  healthResponseSchema,
  readinessResponseSchema,
  apiErrorSchema,
} = require('@frame/contracts');
const { get } = require('node:http');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('../dist/generated/prisma/client');
const { createApp } = require('../dist/main');
const { DatabaseService } = require('../dist/database/database.service');
const { LibraryService } = require('../dist/library/library.service');
const {
  localEnvironment,
  testTarget,
  compose,
} = require('../scripts/database.cjs');

// Fresh HTTP sockets: long Docker operations must not reuse expired keep-alives.
function request(url) {
  return new Promise((resolve, reject) => {
    const req = get(url, { agent: false }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('error', reject);
      res.on('end', () =>
        resolve({
          status: res.statusCode,
          headers: { get: (name) => res.headers[name] },
          text: async () => body,
          json: async () => JSON.parse(body),
        }),
      );
    });
    req.setTimeout(4000, () =>
      req.destroy(new Error('HTTP readiness deadline exceeded')),
    );
    req.on('error', reject);
  });
}

async function eventuallyReady(origin) {
  const deadline = Date.now() + 10000;
  let response;
  do {
    response = await request(`${origin}/api/v1/ready`);
    if (response.status === 200) return response;
    assert.equal(response.status, 503);
    await pause(100);
  } while (Date.now() < deadline);
  assert.fail('Database did not become ready within ten seconds');
}

// This suite is explicit, never part of the database-free unit test glob.
test('isolated real PostgreSQL foundation', { timeout: 180000 }, async (t) => {
  localEnvironment();
  const target = testTarget(
    process.env.TEST_DATABASE_URL,
    process.env.TEST_DATABASE_URL,
  );
  const schema = `frame_test_${randomUUID().replaceAll('-', '')}`;
  const application = schema;
  const admin = new Pool({
    connectionString: target.href,
    max: 1,
    connectionTimeoutMillis: 1000,
  });
  const url = new URL(target);
  url.searchParams.set('schema', schema);
  url.searchParams.set('application_name', application);
  const connectionString = url.href;
  const client = () =>
    new PrismaClient({
      adapter: new PrismaPg(
        {
          connectionString,
          max: 2,
          connectionTimeoutMillis: 1000,
          query_timeout: 1000,
        },
        { schema },
      ),
      log: [],
    });
  const prisma = (args) => {
    const result = spawnSync(
      process.execPath,
      [require.resolve('prisma/build/index.js'), ...args],
      {
        env: { ...process.env, DATABASE_URL: connectionString },
        encoding: 'utf8',
        timeout: 30000,
      },
    );
    // CLI diagnostics may contain configuration: never echo them on failure.
    assert.equal(
      result.status,
      0,
      `Prisma ${args.slice(0, 2).join(' ')} failed (diagnostics withheld)`,
    );
    return result.stdout;
  };
  let app;
  let first;
  let second;
  let stopped = false;
  const previous = process.env.DATABASE_URL;
  try {
    await t.test(
      'target is separate from development and PostgreSQL is reachable',
      async () => {
        assert.notEqual(target.href, process.env.DATABASE_URL);
        assert.equal(
          (await admin.query('SELECT current_database() AS name')).rows[0].name,
          'frame_test',
        );
        assert.match(
          (await admin.query('SHOW server_version')).rows[0].server_version,
          /^17\.11/,
        );
        await admin.query(`CREATE SCHEMA "${schema}"`);
      },
    );
    await t.test(
      'fresh migration, repeat deploy, tracked history and zero model drift',
      async () => {
        prisma(['migrate', 'deploy']);
        prisma(['migrate', 'deploy']);
        prisma(['migrate', 'status']);
        prisma([
          'migrate',
          'diff',
          '--from-config-datasource',
          '--to-schema',
          'prisma/schema.prisma',
          '--exit-code',
        ]);
        const history = await admin.query(
          `SELECT migration_name, finished_at, rolled_back_at FROM "${schema}"._prisma_migrations`,
        );
        assert.deepEqual(
          history.rows.map((migration) => migration.migration_name).sort(),
          [
            '20261026000000_foundation',
            '20261121000000_auth_sessions',
            '20261203000000_oauth_identity',
            '20261204000000_oauth_transactions',
            '20261209000000_google_avatar',
            '20261210000000_email_actions',
          ],
        );
        for (const migration of history.rows) {
          assert.ok(migration.finished_at);
          assert.equal(migration.rolled_back_at, null);
        }
        const checks = await admin.query(
          'SELECT conname FROM pg_constraint WHERE connamespace = $1::regnamespace AND contype = $2',
          [schema, 'c'],
        );
        assert.equal(checks.rowCount, 7); // Includes the new email-action purpose constraint.
        assert.ok(
          checks.rows.some(
            (row) => row.conname === 'EmailActionToken_purpose_check',
          ),
        );
      },
    );
    const email = `${schema}@example.invalid`;
    await t.test(
      'configured authentication failure keeps liveness and sanitizes readiness',
      async () => {
        const invalid = new URL(target);
        invalid.password = 'injected-database-secret';
        process.env.DATABASE_URL = invalid.href;
        let unavailable;
        try {
          unavailable = await createApp();
          await unavailable.listen(0, '127.0.0.1');
          const origin = await unavailable.getUrl();
          const response = await request(`${origin}/api/v1/ready`);
          assert.equal(response.status, 503);
          assert.equal(response.headers.get('cache-control'), 'no-store');
          const body = await response.text();
          assert.equal(
            apiErrorSchema.parse(JSON.parse(body)).error.code,
            'HTTP_ERROR',
          );
          assert.ok(!body.includes(invalid.password));
          assert.ok(!body.includes(invalid.href));
          assert.ok(
            !/Prisma|postgres|authentication|password|stack/i.test(body),
          );
          assert.equal((await request(`${origin}/api/v1/health`)).status, 200);
        } finally {
          await unavailable?.close();
        }
      },
    );
    await t.test(
      'real write/read, persistence across clients and database constraints',
      async () => {
        first = client();
        const user = await first.user.create({
          data: {
            email,
            passwordHash: 'test-only-no-auth',
            displayName: 'Integration fixture',
          },
        });
        await first.session.create({
          data: {
            userId: user.id,
            tokenHash: 'a'.repeat(64),
            expiresAt: new Date('2030-01-01'),
          },
        });
        await assert.rejects(
          first.session.create({
            data: {
              userId: user.id,
              tokenHash: 'a'.repeat(64),
              expiresAt: new Date('2030-01-01'),
            },
          }),
        );
        await assert.rejects(
          first.session.create({
            data: {
              userId: randomUUID(),
              tokenHash: 'b'.repeat(64),
              expiresAt: new Date('2030-01-01'),
            },
          }),
        );
        await assert.rejects(
          first.session.create({
            data: {
              userId: user.id,
              tokenHash: 'Z'.repeat(64),
              expiresAt: new Date('2030-01-01'),
            },
          }),
        );
        await first.rating.create({
          data: { userId: user.id, tmdbMovieId: 550, score: 8 },
        });
        await first.libraryEntry.create({
          data: { userId: user.id, tmdbMovieId: 550, isWatched: true },
        });
        await first.$disconnect();
        first = undefined;
        second = client();
        assert.equal((await second.rating.findFirstOrThrow()).score, 8);
        assert.equal(
          (await second.libraryEntry.findFirstOrThrow()).viewedOn,
          null,
        );
        await assert.rejects(
          second.user.create({
            data: { email, passwordHash: 'x', displayName: 'x' },
          }),
        );
        await assert.rejects(
          second.user.create({
            data: {
              email: 'UPPER@example.invalid',
              passwordHash: 'x',
              displayName: 'x',
            },
          }),
        );
        await assert.rejects(
          second.rating.create({
            data: { userId: user.id, tmdbMovieId: 551, score: 11 },
          }),
        );
        await assert.rejects(
          second.rating.create({
            data: { userId: randomUUID(), tmdbMovieId: 550, score: 8 },
          }),
        );
        await assert.rejects(
          second.rating.create({
            data: { userId: user.id, tmdbMovieId: 0, score: 8 },
          }),
        );
        await assert.rejects(
          second.rating.create({
            data: { userId: user.id, tmdbMovieId: 550, score: 8 },
          }),
        );
        await assert.rejects(
          second.libraryEntry.create({
            data: {
              userId: user.id,
              tmdbMovieId: 0,
              inWatchlist: true,
            },
          }),
        );
        await assert.rejects(
          second.libraryEntry.update({
            where: {
              userId_tmdbMovieId: { userId: user.id, tmdbMovieId: 550 },
            },
            data: { isWatched: false, viewedOn: new Date('2020-01-01') },
          }),
        );
        await second.user.delete({ where: { id: user.id } });
        assert.equal(await second.session.count(), 0);
        assert.equal(await second.rating.count(), 0);
        assert.equal(await second.libraryEntry.count(), 0);
        await second.$disconnect();
        second = undefined;
      },
    );
    await t.test(
      'library mutations serialize and preserve independent changes',
      async () => {
        first = client();
        second = client();
        const a = new LibraryService({ client: first });
        const b = new LibraryService({ client: second });
        const user = await first.user.create({
          data: { email: `library-${email}`, displayName: 'Library fixture' },
        });
        const key = {
          userId_tmdbMovieId: { userId: user.id, tmdbMovieId: 600 },
        };
        try {
          // Hold the first insertion uncommitted so both service operations overlap
          // on the unique index before either can perform its field update.
          const gate = await admin.connect();
          let writes;
          try {
            await gate.query('BEGIN');
            await gate.query(
              `INSERT INTO "${schema}"."LibraryEntry" (id, "userId", "tmdbMovieId", "updatedAt") VALUES ($1, $2, 600, now())`,
              [randomUUID(), user.id],
            );
            let settled = 0;
            writes = [
              a.patch(user.id, 600, { inWatchlist: true }),
              b.patch(user.id, 600, { isFavorite: true }),
            ].map((promise) =>
              promise.finally(() => {
                settled++;
              }),
            );
            await pause(100);
            assert.equal(settled, 0);
            await gate.query('COMMIT');
          } finally {
            await gate.query('ROLLBACK');
            gate.release();
          }
          await Promise.all(writes);
          let entry = await first.libraryEntry.findUniqueOrThrow({
            where: key,
          });
          assert.equal(entry.inWatchlist, true);
          assert.equal(entry.isFavorite, true);
          const lock = await admin.connect();
          try {
            await lock.query('BEGIN');
            await lock.query(
              `SELECT id FROM "${schema}"."LibraryEntry" WHERE "userId" = $1 AND "tmdbMovieId" = 600 FOR UPDATE`,
              [user.id],
            );
            const completed = [];
            let pending = 0;
            const sameField = [true, false].map((value) =>
              a.patch(user.id, 600, { isFavorite: value }).then((result) => {
                completed.push(result.isFavorite);
                pending++;
              }),
            );
            await pause(100);
            assert.equal(pending, 0);
            await lock.query('COMMIT');
            await Promise.all(sameField);
            assert.equal(
              (await first.libraryEntry.findUniqueOrThrow({ where: key }))
                .isFavorite,
              completed.at(-1),
            );
          } finally {
            await lock.query('ROLLBACK');
            lock.release();
          }
          await a.patch(user.id, 600, { isFavorite: true });
          const independentLock = await admin.connect();
          try {
            await independentLock.query('BEGIN');
            await independentLock.query(
              `SELECT id FROM "${schema}"."LibraryEntry" WHERE "userId" = $1 AND "tmdbMovieId" = 600 FOR UPDATE`,
              [user.id],
            );
            let settled = 0;
            const updates = [
              a.patch(user.id, 600, { inWatchlist: false }),
              b.patch(user.id, 600, { isFavorite: false }),
            ].map((p) =>
              p.finally(() => {
                settled++;
              }),
            );
            await pause(100);
            assert.equal(settled, 0);
            await independentLock.query('COMMIT');
            await Promise.all(updates);
            const updated = await first.libraryEntry.findUniqueOrThrow({
              where: key,
            });
            assert.equal(updated.inWatchlist, false);
            assert.equal(updated.isFavorite, false);
          } finally {
            await independentLock.query('ROLLBACK');
            independentLock.release();
          }
          await a.patch(user.id, 600, { inWatchlist: true, isFavorite: true });
          assert.equal(
            await first.libraryEntry.count({
              where: { userId: user.id, tmdbMovieId: 600 },
            }),
            1,
          );
          assert.equal((await a.collection(user.id, 'watchlist', 1)).total, 1);
          assert.equal((await a.collection(user.id, 'watched', 1)).total, 0);
          const other = await first.user.create({
            data: { email: `other-${email}`, displayName: 'Other fixture' },
          });
          try {
            const batch = await a.memberships(other.id, [600, 601, 600]);
            assert.deepEqual(
              batch.items,
              [600, 601].map((tmdbMovieId) => ({
                tmdbMovieId,
                inWatchlist: false,
                isFavorite: false,
                isWatched: false,
                viewedOn: null,
              })),
            );
            assert.equal(
              (await a.memberships(user.id, [600])).items[0].isFavorite,
              true,
            );
            assert.equal(
              (await a.collection(other.id, 'watchlist', 1)).total,
              0,
            );
          } finally {
            await first.user.delete({ where: { id: other.id } });
          }
          await assert.rejects(
            a.patch(user.id, 601, { viewedOn: '2020-01-01' }),
          );
          assert.equal(
            await first.libraryEntry.count({
              where: { userId: user.id, tmdbMovieId: 601 },
            }),
            0,
          );
          await a.patch(user.id, 600, {
            isWatched: true,
            viewedOn: '2020-01-01',
          });
          const dateLock = await admin.connect();
          let race;
          try {
            await dateLock.query('BEGIN');
            await dateLock.query(
              `SELECT id FROM "${schema}"."LibraryEntry" WHERE "userId" = $1 AND "tmdbMovieId" = 600 FOR UPDATE`,
              [user.id],
            );
            let settled = 0;
            race = Promise.allSettled(
              [
                a.patch(user.id, 600, { isWatched: false }),
                b.patch(user.id, 600, {
                  viewedOn: '2020-02-01',
                  inWatchlist: false,
                }),
              ].map((p) =>
                p.finally(() => {
                  settled++;
                }),
              ),
            );
            await pause(100);
            assert.equal(settled, 0);
            await dateLock.query('COMMIT');
          } finally {
            await dateLock.query('ROLLBACK');
            dateLock.release();
          }
          const raceResults = await race;
          entry = await first.libraryEntry.findUniqueOrThrow({ where: key });
          assert.ok(entry.isWatched || entry.viewedOn === null);
          assert.equal(entry.inWatchlist, raceResults[1].status === 'rejected');
          if (raceResults[1].status === 'rejected')
            assert.equal(raceResults[1].reason.status, 400);
          assert.equal(entry.isFavorite, true);
        } finally {
          await first.user.delete({ where: { id: user.id } });
          await first.$disconnect();
          await second.$disconnect();
          first = undefined;
          second = undefined;
        }
      },
    );
    await t.test(
      'library HTTP routes enforce sessions, isolation and strict contracts',
      async () => {
        const oldDb = process.env.DATABASE_URL;
        const oldMode = process.env.NODE_ENV;
        const oldGate = process.env.FRAME_LIBRARY_ISOLATED_TEST_MODE;
        process.env.DATABASE_URL = connectionString;
        process.env.NODE_ENV = 'test';
        process.env.FRAME_LIBRARY_ISOLATED_TEST_MODE = 'true';
        first = client();
        let server;
        try {
          const users = await Promise.all(
            ['one', 'two'].map((name) =>
              first.user.create({
                data: { email: `${name}-${email}`, displayName: name },
              }),
            ),
          );
          const tokens = users.map(() => randomBytes(32).toString('base64url'));
          await Promise.all(
            users.map((user, i) =>
              first.session.create({
                data: {
                  userId: user.id,
                  tokenHash: createHash('sha256')
                    .update(tokens[i])
                    .digest('hex'),
                  expiresAt: new Date(Date.now() + 600000),
                },
              }),
            ),
          );
          server = await createApp();
          await server.listen(0, '127.0.0.1');
          const origin = await server.getUrl();
          const call = (path, token, method = 'GET', body, extra = {}) =>
            fetch(`${origin}/api/v1/me/library${path}`, {
              method,
              headers: {
                ...(token ? { cookie: `frame_session=${token}` } : {}),
                ...(tokens.includes(token)
                  ? {
                      'X-Frame-Expected-User-Id':
                        users[tokens.indexOf(token)].id,
                    }
                  : {}),
                ...(method === 'PATCH'
                  ? {
                      origin: 'http://localhost:3000',
                      'x-frame-client': 'web',
                      'content-type': 'application/json',
                    }
                  : {}),
                ...extra,
              },
              ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            });
          let response = await call('?collection=watchlist', null);
          assert.equal(response.status, 401);
          assert.equal(
            response.headers.get('cache-control'),
            'private, no-store',
          );
          response = await call(
            '/77',
            tokens[0],
            'PATCH',
            { inWatchlist: true },
            { origin: 'http://invalid.local' },
          );
          assert.equal(response.status, 403);
          response = await call('/77', tokens[0], 'PATCH', {
            inWatchlist: true,
          });
          assert.equal(response.status, 200);
          assert.equal((await response.json()).inWatchlist, true);
          for (const path of ['?collection=watchlist', '/memberships?ids=77']) {
            const rejected = await call(path, tokens[1], 'GET', undefined, {
              'X-Frame-Expected-User-Id': users[0].id,
            });
            assert.equal(rejected.status, 401);
            assert.equal(
              rejected.headers.get('cache-control'),
              'private, no-store',
            );
            assert.equal((await rejected.json()).error.code, 'UNAUTHENTICATED');
          }
          response = await call(
            '/77',
            tokens[1],
            'PATCH',
            { isFavorite: true },
            { 'X-Frame-Expected-User-Id': users[0].id },
          );
          assert.equal(response.status, 401);
          assert.equal(
            await first.libraryEntry.count({ where: { userId: users[1].id } }),
            0,
          );
          assert.equal(
            (await (await call('?collection=watchlist', tokens[0])).json())
              .total,
            1,
          );
          assert.equal(
            (await (await call('?collection=watchlist', tokens[1])).json())
              .total,
            0,
          );
          assert.equal(
            (await (await call('/memberships?ids=77,77,78', tokens[1])).json())
              .items.length,
            2,
          );
          assert.equal(
            (await (await call('/memberships?ids=77', tokens[1])).json())
              .items[0].inWatchlist,
            false,
          );
          assert.equal(
            (await call('/77', tokens[1], 'PATCH', { isFavorite: true }))
              .status,
            200,
          );
          assert.equal(
            (await (await call('/memberships?ids=77', tokens[0])).json())
              .items[0].isFavorite,
            false,
          );
          for (const path of [
            '?collection=watchlist&page=0',
            '?collection=watchlist&sort=invalid',
            '/memberships?ids=01',
            '/memberships?ids=' + Array(101).fill('1').join(','),
          ])
            assert.equal((await call(path, tokens[0])).status, 400);
          for (const body of [
            {},
            { userId: users[1].id },
            { viewedOn: '2020-01-01' },
          ])
            assert.equal(
              (await call('/78', tokens[0], 'PATCH', body)).status,
              400,
            );
          assert.equal(
            (
              await call('/78', tokens[0], 'PATCH', {
                isWatched: true,
                viewedOn: '2020-01-01',
              })
            ).status,
            200,
          );
          assert.equal(
            (await call('/78', tokens[0], 'PATCH', { viewedOn: null })).status,
            200,
          );
          assert.equal(
            (await (await call('/memberships?ids=78', tokens[0])).json())
              .items[0].isWatched,
            true,
          );
          await first.libraryEntry.createMany({
            data: Array.from({ length: 20 }, (_, i) => ({
              userId: users[0].id,
              tmdbMovieId: 1000 + i,
              inWatchlist: true,
            })),
          });
          const pageOne = await (
            await call('?collection=watchlist&page=1', tokens[0])
          ).json();
          const pageTwo = await (
            await call('?collection=watchlist&page=2', tokens[0])
          ).json();
          assert.equal(pageOne.total, 21);
          assert.equal(pageOne.items.length, 20);
          assert.equal(pageTwo.items.length, 1);
          assert.equal(
            new Set(
              [...pageOne.items, ...pageTwo.items].map(
                (item) => item.tmdbMovieId,
              ),
            ).size,
            21,
          );
          const catalog = server.get(
            require('../dist/catalog/catalog.service').CatalogService,
          );
          catalog.detail = async (id) => ({
            id,
            source: 'tmdb',
            title: `Film ${id}`,
            releaseDate: '2020-01-01',
            posterUrl: null,
            backdropUrl: null,
            genreIds: [id === 77 ? 7 : 8],
            voteAverage: null,
            voteCount: 0,
            overview: null,
            externalUrl: `https://www.themoviedb.org/movie/${id}`,
            attribution: {
              provider: 'tmdb',
              sourceUrl: `https://www.themoviedb.org/movie/${id}`,
            },
          });
          const global = await call(
            '?collection=watchlist&genreId=7&sort=title',
            tokens[0],
          );
          assert.equal(global.status, 200);
          assert.equal((await global.json()).total, 1);
          assert.equal(
            (
              await (
                await call(
                  '?collection=watchlist&genreId=7&sort=title',
                  tokens[1],
                )
              ).json()
            ).total,
            0,
          );
          process.env.FRAME_LIBRARY_ISOLATED_TEST_MODE = 'false';
          assert.equal(
            (await call('?collection=watchlist', tokens[0])).status,
            503,
          );
          process.env.FRAME_LIBRARY_ISOLATED_TEST_MODE = 'true';
          process.env.NODE_ENV = 'production';
          assert.equal(
            (await call('?collection=watchlist', tokens[0])).status,
            503,
          );
        } finally {
          await server?.close();
          await first.$disconnect();
          first = undefined;
          if (oldDb === undefined) delete process.env.DATABASE_URL;
          else process.env.DATABASE_URL = oldDb;
          if (oldMode === undefined) delete process.env.NODE_ENV;
          else process.env.NODE_ENV = oldMode;
          if (oldGate === undefined)
            delete process.env.FRAME_LIBRARY_ISOLATED_TEST_MODE;
          else process.env.FRAME_LIBRARY_ISOLATED_TEST_MODE = oldGate;
        }
      },
    );
    await t.test(
      'Nest singleton, real readiness and exactly-once cleanup ownership',
      async () => {
        process.env.DATABASE_URL = connectionString;
        app = await createApp();
        await app.listen(0, '127.0.0.1');
        assert.equal(app.get(DatabaseService), app.get(DatabaseService));
        const ready = await eventuallyReady(await app.getUrl());
        assert.equal(ready.status, 200);
        assert.equal(ready.headers.get('cache-control'), 'no-store');
        assert.deepEqual(readinessResponseSchema.parse(await ready.json()), {
          status: 'ready',
          service: 'frame-api',
        });
        assert.ok(
          (
            await admin.query(
              'SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name = $1',
              [application],
            )
          ).rows[0].n > 0,
        );
      },
    );
    await t.test(
      'real database outage is bounded, sanitized and never cached as ready',
      async () => {
        // Close fixture client/admin sockets before stopping only the dedicated test server.
        await admin.end();
        compose(['stop', 'database-test']);
        stopped = true;
        const started = Date.now();
        const ready = await request(`${await app.getUrl()}/api/v1/ready`);
        assert.equal(ready.status, 503);
        assert.ok(Date.now() - started < 3000);
        const body = await ready.text();
        assert.equal(
          apiErrorSchema.parse(JSON.parse(body)).error.code,
          'HTTP_ERROR',
        );
        assert.ok(!body.includes(target.password));
        assert.ok(!/postgres|Prisma|password|DATABASE_URL|stack/i.test(body));
        const live = await request(`${await app.getUrl()}/api/v1/health`);
        assert.deepEqual(healthResponseSchema.parse(await live.json()), {
          status: 'ok',
          service: 'frame-api',
        });
        compose(['up', '-d', '--wait', 'database-test']);
        stopped = false;
        const readyAgain = await eventuallyReady(await app.getUrl());
        assert.equal(readyAgain.status, 200);
      },
    );
    await t.test('app.close releases all database connections', async () => {
      const database = app.get(DatabaseService);
      await app.close();
      app = undefined;
      assert.equal(
        database.onApplicationShutdown(),
        database.onApplicationShutdown(),
      );
      assert.equal(await database.isReady(), false);
      const observer = new Pool({
        connectionString: target.href,
        max: 1,
        connectionTimeoutMillis: 1000,
      });
      try {
        assert.equal(
          (
            await observer.query(
              'SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name = $1',
              [application],
            )
          ).rows[0].n,
          0,
        );
      } finally {
        await observer.end();
      }
    });
    await t.test(
      'existing shutdown path releases a real child-process database pool',
      async () => {
        const listener = createServer();
        listener.listen(0, '127.0.0.1');
        await once(listener, 'listening');
        const port = listener.address().port;
        await new Promise((resolve) => listener.close(resolve));
        const child = fork(
          resolve(__dirname, 'database-signal.fixture.cjs'),
          [],
          {
            env: {
              ...process.env,
              DATABASE_URL: connectionString,
              HOST: '127.0.0.1',
              PORT: String(port),
            },
            silent: true,
          },
        );
        let logs = '';
        let closed = 0;
        child.on('message', (message) => {
          if (message?.closed) closed = message.closed;
        });
        child.stdout.on('data', (data) => {
          logs += data;
        });
        child.stderr.on('data', (data) => {
          logs += data;
        });
        const observer = new Pool({
          connectionString: target.href,
          max: 1,
          connectionTimeoutMillis: 1000,
        });
        try {
          await once(child, 'message', { signal: AbortSignal.timeout(10000) });
          assert.equal(
            (await eventuallyReady(`http://127.0.0.1:${port}`)).status,
            200,
          );
          const exited = once(child, 'exit', {
            signal: AbortSignal.timeout(7000),
          });
          if (process.platform === 'win32') child.send('SIGTERM');
          else child.kill('SIGTERM');
          const [code, signal] = await exited;
          assert.equal(
            closed,
            1,
            'Nest must complete database cleanup exactly once before exit',
          );
          assert.ok(
            code === 0 ||
              signal === 'SIGTERM' ||
              (process.platform === 'win32' && code === 1),
          );
          assert.equal(
            (
              await observer.query(
                'SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name = $1',
                [application],
              )
            ).rows[0].n,
            0,
          );
          assert.ok(!logs.includes(target.password));
          assert.ok(!logs.includes(connectionString));
        } finally {
          if (child.exitCode === null && child.signalCode === null) {
            const exited = once(child, 'exit');
            child.kill('SIGKILL');
            await exited;
          }
          await observer.end();
        }
      },
    );
  } finally {
    await app?.close();
    await first?.$disconnect();
    await second?.$disconnect();
    if (!admin.ended) await admin.end();
    if (stopped) compose(['up', '-d', '--wait', 'database-test']);
    const cleanup = new Pool({
      connectionString: target.href,
      max: 1,
      connectionTimeoutMillis: 1000,
    });
    try {
      await cleanup.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await cleanup.end();
    }
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  }
});
