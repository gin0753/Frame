const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Module, UnauthorizedException } = require('@nestjs/common');
const { createApp } = require('../dist/main');
const { SessionGuard } = require('../dist/auth/session.guard');
const { AuthService } = require('../dist/auth/auth.service');
const { AuthConfig } = require('../dist/auth/auth.config');
const { MutationGuard } = require('../dist/auth/mutation.guard');
const { DatabaseService } = require('../dist/database/database.service');
const { LibraryService } = require('../dist/library/library.service');
const {
  LibraryCollectionService,
} = require('../dist/library/library-collection.service');
const {
  LibraryController,
  LibraryIdentityGuard,
  LibraryIsolationGuard,
} = require('../dist/library/library.controller');

test('HTTP Library identity preconditions precede every private read and write', async () => {
  const previous = { ...process.env };
  Object.assign(process.env, {
    NODE_ENV: 'test',
    FRAME_LIBRARY_ISOLATED_TEST_MODE: 'true',
    DATABASE_URL: 'postgresql://frame_test@127.0.0.1/frame_test',
  });
  const a = '11111111-1111-4111-8111-111111111111';
  const b = '22222222-2222-4222-8222-222222222222';
  const calls = [];
  const membership = {
    tmdbMovieId: 77,
    inWatchlist: false,
    isFavorite: true,
    isWatched: false,
    viewedOn: null,
  };
  class Root {}
  Module({
    controllers: [LibraryController],
    providers: [
      SessionGuard,
      LibraryIdentityGuard,
      LibraryIsolationGuard,
      MutationGuard,
      {
        provide: AuthConfig,
        useValue: { cookie: 'frame_session', origin: 'http://localhost:3000' },
      },
      {
        provide: AuthService,
        useValue: {
          currentSession: async (token) => {
            if (!['a', 'b', 'a-new-session'].includes(token))
              throw new UnauthorizedException();
            return { user: { id: token === 'b' ? b : a }, sessionId: token };
          },
        },
      },
      { provide: DatabaseService, useValue: {} },
      {
        provide: LibraryService,
        useValue: {
          memberships: async (owner) => {
            calls.push(['read', owner]);
            return { items: [membership] };
          },
          patch: async (owner) => {
            calls.push(['write', owner]);
            return membership;
          },
          remove: async (owner) => {
            calls.push(['remove', owner]);
            return { removedCount: 2 };
          },
        },
      },
      {
        provide: LibraryCollectionService,
        useValue: {
          collection: async (owner) => {
            calls.push(['collection', owner]);
            return { entries: [], page: 1, pageSize: 20, total: 0 };
          },
        },
      },
    ],
  })(Root);
  let app;
  try {
    app = await createApp(Root);
    await app.listen(0, '127.0.0.1');
    const origin = await app.getUrl();
    const send = (path, cookie, expected, method = 'GET') =>
      fetch(`${origin}/api/v1/me/library${path}`, {
        method,
        headers: {
          cookie: `frame_session=${cookie}`,
          ...(expected === undefined
            ? {}
            : { 'X-Frame-Expected-User-Id': expected }),
          ...(['PATCH', 'POST'].includes(method)
            ? {
                origin: 'http://localhost:3000',
                'x-frame-client': 'web',
                'content-type': 'application/json',
              }
            : {}),
        },
        ...(['PATCH', 'POST'].includes(method)
          ? {
              body: JSON.stringify(
                method === 'POST'
                  ? { collection: 'watchlist', scope: 'all' }
                  : { isFavorite: true },
              ),
            }
          : {}),
      });
    for (const [path, method] of [
      ['?collection=favorites', 'GET'],
      ['/memberships?ids=77', 'GET'],
      ['/77', 'PATCH'],
      ['/remove', 'POST'],
    ]) {
      for (const [cookie, expected, status, code] of [
        ['a', undefined, 400, 'VALIDATION_ERROR'],
        ['a', 'bad-id', 400, 'VALIDATION_ERROR'],
        ['b', a, 401, 'UNAUTHENTICATED'],
        ['expired', a, 401, 'UNAUTHENTICATED'],
      ]) {
        const before = calls.length;
        const response = await send(path, cookie, expected, method);
        assert.equal(response.status, status);
        assert.equal(
          response.headers.get('cache-control'),
          'private, no-store',
        );
        const body = await response.json();
        assert.equal(body.error.code, code);
        assert.equal(JSON.stringify(body).includes(a), false);
        assert.equal(JSON.stringify(body).includes(b), false);
        assert.equal(
          calls.length,
          before,
          'rejected preconditions must not call business services',
        );
      }
      // The expected account was captured before another tab replaced cookie A with B.
      const intent = { expected: a, path, method };
      assert.equal(
        (await send(intent.path, 'b', intent.expected, intent.method)).status,
        401,
      );
      assert.equal((await send(path, 'a', a, method)).status, 200);
      assert.equal(calls.at(-1)[1], a);
      assert.equal((await send(path, 'b', b, method)).status, 200);
      assert.equal(calls.at(-1)[1], b);
    }
    // Account binding deliberately cannot distinguish a new session for the same account.
    assert.equal(
      (await send('/memberships?ids=77', 'a-new-session', a)).status,
      200,
    );
  } finally {
    await app?.close();
    for (const key of Object.keys(process.env))
      if (!(key in previous)) delete process.env[key];
    Object.assign(process.env, previous);
  }
});
