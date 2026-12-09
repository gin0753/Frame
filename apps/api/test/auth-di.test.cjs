const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const argon2 = require('argon2');
const { Reflector } = require('@nestjs/core');
const { createApp } = require('../dist/main');
const { AuthConfig } = require('../dist/auth/auth.config');
const { AuthController } = require('../dist/auth/auth.controller');
const { AuthService } = require('../dist/auth/auth.service');
const { MutationGuard } = require('../dist/auth/mutation.guard');
const { SessionGuard } = require('../dist/auth/session.guard');
const { DatabaseService } = require('../dist/database/database.service');

// Exercise Nest's real container and HTTP pipeline with and without the inferred
// metadata omitted by the development transformer. No real database is used.
for (const inferredMetadata of [true, false]) {
  test(`auth DI and HTTP behavior with inferred metadata ${inferredMetadata}`, async (t) => {
    const classes = [AuthController, AuthService, MutationGuard, SessionGuard];
    const metadata = classes.map((type) =>
      Reflect.getOwnMetadata('design:paramtypes', type),
    );
    const names = [
      'NODE_ENV',
      'DATABASE_URL',
      'FRAME_WEB_ORIGIN',
      'FRAME_AUTH_COOKIE_MODE',
    ];
    const environment = names.map((name) => process.env[name]);
    let app;
    let database;
    let originalClient;
    try {
      process.env.NODE_ENV = 'test';
      delete process.env.DATABASE_URL;
      process.env.FRAME_WEB_ORIGIN = 'http://localhost:3000';
      process.env.FRAME_AUTH_COOKIE_MODE = 'local';
      if (!inferredMetadata) {
        for (const type of classes)
          Reflect.deleteMetadata('design:paramtypes', type);
      }
      app = await createApp();
      database = app.get(DatabaseService);
      originalClient = database.client;
      const service = app.get(AuthService);
      const config = app.get(AuthConfig);
      const controller = app.get(AuthController);
      const sessionGuard = app.get(SessionGuard);
      const mutationGuard = app.get(MutationGuard);
      assert.equal(service.db, database);
      assert.equal(controller.auth, service);
      assert.equal(controller.config, config);
      assert.equal(sessionGuard.auth, service);
      assert.equal(sessionGuard.config, config);
      assert.equal(mutationGuard.config, config);
      assert.equal(mutationGuard.reflector, app.get(Reflector));

      let lookupCount = 0;
      let mode = 'unknown';
      let sessionCreates = 0;
      const password = 'synthetic password';
      const user = {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'di-test@example.com',
        displayName: 'DI Test',
        passwordHash: await argon2.hash(password),
        deletedAt: null,
        identities: [],
      };
      const publicUser = {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        avatarUrl: null,
        authentication: { providers: ['password'], canChangePassword: true },
      };
      database.client = {
        session: {
          findFirst: async ({ where }) => {
            lookupCount++;
            assert.ok(where.expiresAt.gt instanceof Date);
            assert.equal(where.user.deletedAt, null);
            if (mode === 'outage') throw new Error('private database failure');
            // An expired record must be excluded by the supplied query predicate.
            if (mode === 'expired') {
              const expiresAt = new Date(Date.now() - 60000);
              return expiresAt > where.expiresAt.gt ? { user } : null;
            }
            return null;
          },
        },
        user: { findUnique: async () => user },
        $transaction: async (work) =>
          work({
            $queryRaw: async (strings) => strings[0].includes('set_config') ? [] : [{ id: user.id }],
            user: {
              create: async () => user,
              findFirst: async () => user,
            },
            session: {
              create: async () => {
                sessionCreates++;
              },
            },
          }),
      };
      await app.listen(0, '127.0.0.1');
      const origin = await app.getUrl();
      const me = (cookie) =>
        fetch(`${origin}/api/v1/me`, {
          headers: cookie ? { cookie } : {},
        });
      const expectError = async (response, status, code) => {
        assert.equal(response.status, status);
        assert.equal(
          response.headers.get('cache-control'),
          'private, no-store',
        );
        assert.equal(response.headers.get('set-cookie'), null);
        const body = await response.json();
        assert.equal(body.error.code, code);
        assert.equal(
          response.headers.get('x-request-id'),
          body.error.requestId,
        );
        assert.doesNotMatch(
          JSON.stringify(body),
          /private|TypeError|passwordHash|tokenHash/,
        );
      };
      await t.test(
        'missing and malformed cookies reject before database access',
        async () => {
          await expectError(await me(), 401, 'UNAUTHENTICATED');
          await expectError(
            await me('frame_session=malformed'),
            401,
            'UNAUTHENTICATED',
          );
          assert.equal(lookupCount, 0);
        },
      );
      const cookie = `frame_session=${randomBytes(32).toString('base64url')}`;
      await t.test(
        'unknown and expired sessions remain unauthenticated',
        async () => {
          await expectError(await me(cookie), 401, 'UNAUTHENTICATED');
          mode = 'expired';
          await expectError(await me(cookie), 401, 'UNAUTHENTICATED');
          assert.equal(lookupCount, 2);
        },
      );
      await t.test('database failures remain unavailable', async () => {
        mode = 'outage';
        await expectError(await me(cookie), 503, 'HTTP_ERROR');
      });
      await t.test(
        'unexpected guard errors remain internal errors',
        async () => {
          const current = service.currentSession;
          try {
            service.currentSession = async () => {
              throw new TypeError('private internal failure');
            };
            await expectError(await me(), 500, 'INTERNAL_ERROR');
          } finally {
            service.currentSession = current;
          }
        },
      );
      await t.test(
        'registration and login use the injected service and preserve cookie and CSRF behavior',
        async () => {
          for (const [path, status] of [
            ['register', 201],
            ['login', 200],
          ]) {
            const response = await fetch(`${origin}/api/v1/auth/${path}`, {
              method: 'POST',
              headers: {
                origin: 'http://localhost:3000',
                'content-type': 'application/json',
                'x-frame-client': 'web',
              },
              body: JSON.stringify({
                email: user.email,
                password,
                ...(path === 'register'
                  ? { displayName: user.displayName }
                  : {}),
              }),
            });
            assert.equal(response.status, status);
            const body = await response.json();
            assert.deepEqual(body.user, {
              id: user.id,
              email: user.email,
              displayName: user.displayName,
              avatarUrl: null,
              authentication: { providers: ['password'], canChangePassword: true },
            });
            const cookieHeader = response.headers.get('set-cookie');
            assert.match(cookieHeader, /HttpOnly/i);
            assert.match(cookieHeader, /SameSite=Lax/i);
            assert.match(cookieHeader, /Path=\//i);
            assert.doesNotMatch(cookieHeader, /; Secure/i);
          }
          assert.equal(sessionCreates, 2);
          await expectError(
            await fetch(`${origin}/api/v1/auth/login`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ email: user.email, password }),
            }),
            403,
            'FORBIDDEN',
          );
        },
      );
    } finally {
      if (database) database.client = originalClient;
      await app?.close();
      classes.forEach((type, i) => {
        if (metadata[i] === undefined)
          Reflect.deleteMetadata('design:paramtypes', type);
        else Reflect.defineMetadata('design:paramtypes', metadata[i], type);
      });
      names.forEach((name, i) => {
        if (environment[i] === undefined) delete process.env[name];
        else process.env[name] = environment[i];
      });
    }
  });
}
