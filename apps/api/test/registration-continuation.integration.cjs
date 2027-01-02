const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');
const { createApp } = require('../dist/main');
const { DatabaseService } = require('../dist/database/database.service');
const { EmailDelivery } = require('../dist/auth/email-delivery.service');
const { MutationGuard } = require('../dist/auth/mutation.guard');

// Explicitly opt in: no migration, schema creation or production target. The
// test only creates disposable accounts in the authorized local dev schema.
test(
  'browser-bound registration continuation on isolated local PostgreSQL',
  {
    skip: process.env.FRAME_REGISTRATION_LOCAL_TEST !== '1',
    timeout: 180000,
  },
  async (t) => {
    const root = path.resolve(__dirname, '../../..');
    for (const file of ['.env.database.local', '.env.library.local'])
      Object.assign(
        process.env,
        parseEnv(fs.readFileSync(path.join(root, file), 'utf8')),
      );
    const target = new URL(process.env.DATABASE_URL);
    assert.equal(target.hostname, '127.0.0.1');
    assert.equal(target.username, 'frame_dev');
    assert.equal(target.pathname, '/frame_dev');
    assert.match(
      target.searchParams.get('schema'),
      /^frame_library_dev_[a-zA-Z0-9_]+$/,
    );
    Object.assign(process.env, {
      NODE_ENV: 'test',
      FRAME_EMAIL_DELIVERY: 'mailpit',
      FRAME_WEB_ORIGIN: 'http://127.0.0.1:3000',
      FRAME_AUTH_COOKIE_MODE: 'local',
    });
    const app = await createApp(),
      ids = [],
      messages = [];
    const db = app.get(DatabaseService).client;
    const resetLimits = () => {
      for (const guard of app.get(MutationGuard, { each: true }))
        guard.attempts.clear();
    };
    app.get(EmailDelivery).send = async (email, purpose, token) => {
      messages.push({ email, purpose, token });
    };
    const password = 'disposable registration test password';
    let origin;
    async function post(route, body, cookie = '') {
      const response = await fetch(`${origin}/api/v1/${route}`, {
        method: 'POST',
        headers: {
          origin: 'http://127.0.0.1:3000',
          'x-frame-client': 'web',
          'content-type': 'application/json',
          cookie,
        },
        body: JSON.stringify(body),
      });
      return {
        status: response.status,
        body: await response.json().catch(() => null),
        cookies: response.headers.getSetCookie().map((c) => c.split(';')[0]),
        cache: response.headers.get('cache-control'),
      };
    }
    async function begin(next = '/library?collection=watched', cookie = '') {
      resetLimits();
      const email = `continuation-${randomUUID()}@example.invalid`;
      const result = await post(
        'auth/register',
        { email, displayName: 'Disposable Continuation', next },
        cookie,
      );
      const user = await db.user.findUnique({ where: { email } });
      if (user) ids.push(user.id);
      assert.equal(result.status, 201);
      assert.equal(result.body.status, 'verification_pending');
      assert.equal(result.cache, 'private, no-store');
      assert.match(result.cookies[0], /^frame_registration=[A-Za-z0-9_-]{43}$/);
      assert.equal(
        result.cookies.some((c) => c.startsWith('frame_session=')),
        false,
      );
      return {
        id: user.id,
        email,
        transaction: result.body.transaction,
        browser: result.cookies[0],
        token: messages.findLast((m) => m.email === email).token,
        next,
      };
    }
    const status = (r, cookie = r.browser) =>
      post('auth/registration/status', { transaction: r.transaction }, cookie);
    const verify = (r, cookie = r.browser) =>
      post('auth/registration/verify', { token: r.token }, cookie);
    const complete = (r, cookie = r.browser) =>
      post(
        'auth/registration/complete',
        { transaction: r.transaction, password },
        cookie,
      );
    try {
      await app.listen(0, '127.0.0.1');
      origin = await app.getUrl();
      console.log(
        JSON.stringify({
          fixtureServer: {
            pid: process.pid,
            startedAt: new Date(
              Date.now() - process.uptime() * 1000,
            ).toISOString(),
            command: process.argv,
            port: new URL(origin).port,
            ownership: 'test process; app.close in finally; no launcher',
          },
        }),
      );
      await t.test(
        'same-browser proof unlocks the transaction, not an existing session; one atomic completion',
        async () => {
          const r = await begin();
          assert.equal((await status(r)).body.status, 'pending');
          assert.equal((await complete(r)).status, 400);
          assert.equal((await verify(r)).body.status, 'verified');
          assert.equal((await status(r)).body.status, 'verified');
          assert.equal(
            (await db.user.findUnique({ where: { id: r.id } })).emailVerifiedAt,
            null,
          );
          const attempts = await Promise.all([complete(r), complete(r)]);
          assert.deepEqual(attempts.map((a) => a.status).sort(), [200, 400]);
          const winner = attempts.find((a) => a.status === 200);
          assert.equal(winner.body.user.id, r.id);
          assert.equal(winner.body.next, r.next);
          assert.equal(await db.session.count({ where: { userId: r.id } }), 1);
          assert.equal((await status(r)).body.status, 'completed');
          assert.equal((await status(r)).body.userId, r.id);
          assert.equal((await verify(r)).status, 400);
          assert.equal((await complete(r)).status, 400);
          const login = await post('auth/login', { email: r.email, password });
          assert.equal(login.status, 200);
          assert.equal(login.body.user.id, r.id);
          const session = login.cookies.find((c) =>
            c.startsWith('frame_session='),
          );
          const logout = await post('auth/logout', {}, session);
          assert.equal(logout.status, 204);
        },
      );
      await t.test(
        'cross-browser/device proof revokes the initiating browser and allows independent continuation',
        async () => {
          const r = await begin('/movies/27205');
          const proof = await verify(r, '');
          assert.equal(proof.status, 200);
          const browser = proof.cookies[0];
          assert.notEqual(browser, r.browser);
          assert.equal((await status(r)).status, 400);
          assert.equal((await complete(r)).status, 400);
          assert.equal((await status(r, browser)).body.status, 'verified');
          const result = await complete(r, browser);
          assert.equal(result.status, 200);
          assert.equal(result.body.user.id, r.id);
          assert.equal(result.body.next, '/movies/27205');
        },
      );
      await t.test(
        'resend invalidates both old links and already exchanged grants; restores its destination',
        async () => {
          const r = await begin('/for-you');
          await verify(r);
          resetLimits();
          const resent = await post(
            'auth/email/resend',
            { email: r.email, next: r.next },
            r.browser,
          );
          assert.equal(resent.status, 202);
          assert.notEqual(resent.body.transaction, r.transaction);
          assert.equal((await status(r)).status, 400);
          assert.equal((await complete(r)).status, 400);
          assert.equal((await verify(r)).status, 400);
          r.transaction = resent.body.transaction;
          r.token = messages.findLast((m) => m.email === r.email).token;
          assert.equal((await verify(r)).status, 200);
          assert.equal((await complete(r)).body.next, '/for-you');
        },
      );
      await t.test(
        'expired proof/grant and random references remain rejected',
        async () => {
          const r = await begin();
          await db.emailActionToken.updateMany({
            where: { userId: r.id },
            data: { expiresAt: new Date(0) },
          });
          assert.equal((await verify(r)).status, 400);
          assert.equal(
            (
              await post(
                'auth/registration/verify',
                { token: randomBytes(32).toString('base64url') },
                r.browser,
              )
            ).status,
            400,
          );
          resetLimits();
          await post('auth/email/resend', { email: r.email }, r.browser);
          r.token = messages.findLast((m) => m.email === r.email).token;
          const proof = await verify(r);
          r.transaction = proof.body.transaction;
          await db.registrationTransaction.update({
            where: { id: r.transaction },
            data: { expiresAt: new Date(0) },
          });
          assert.equal((await status(r)).status, 400);
          assert.equal((await complete(r)).status, 400);
          assert.equal(
            (await status({ ...r, transaction: randomUUID() })).status,
            400,
          );
        },
      );
      await t.test(
        'existing and concurrent unrelated sessions cannot authorize setup or change the completed identity',
        async () => {
          const a = await begin();
          await verify(a);
          const resultA = await complete(a);
          const sessionA = resultA.cookies.find((c) =>
            c.startsWith('frame_session='),
          );
          const b = await begin('/search?q=Arrival', a.browser);
          assert.equal(
            (await complete(b, `${b.browser}; ${sessionA}`)).status,
            400,
          );
          await verify(b);
          assert.equal((await complete(b, sessionA)).status, 400);
          const resultB = await complete(b, `${b.browser}; ${sessionA}`);
          assert.equal(resultB.status, 200);
          assert.equal(resultB.body.user.id, b.id);
          assert.notEqual(resultB.body.user.id, a.id);
          assert.equal(await db.session.count({ where: { userId: a.id } }), 1);
        },
      );
      await t.test(
        'concurrent attempts for a mailbox cannot preserve an older grant',
        async () => {
          const r = await begin();
          resetLimits();
          const another = await post('auth/register', {
            email: r.email,
            displayName: 'Must not overwrite',
            next: '/for-you',
          });
          assert.equal(another.status, 201);
          assert.equal((await verify(r)).status, 400);
          assert.equal((await status(r)).status, 400);
          const fresh = {
            ...r,
            token: messages.findLast((m) => m.email === r.email).token,
            transaction: another.body.transaction,
            browser: another.cookies[0],
          };
          assert.equal((await verify(fresh)).status, 200);
          assert.equal((await complete(fresh)).body.next, '/for-you');
          assert.equal(
            (await db.user.findUnique({ where: { id: r.id } })).displayName,
            'Disposable Continuation',
          );
        },
      );
      await t.test(
        'unsafe destinations, missing browser binding, CSRF and rate limits fail closed',
        async () => {
          resetLimits();
          for (const next of [
            'https://evil.invalid/',
            '//evil.invalid',
            '/login',
            '/library?next=https://evil.invalid',
          ]) {
            const response = await post('auth/register', {
              email: 'not-created@example.invalid',
              displayName: 'Invalid',
              next,
            });
            assert.equal(response.status, 400);
          }
          const r = await begin();
          assert.equal((await status(r, '')).status, 400);
          const csrf = await fetch(
            `${origin}/api/v1/auth/registration/status`,
            {
              method: 'POST',
              headers: {
                origin: 'https://evil.invalid',
                'content-type': 'application/json',
                'x-frame-client': 'web',
              },
              body: JSON.stringify({ transaction: r.transaction }),
            },
          );
          assert.equal(csrf.status, 403);
          resetLimits();
          let response;
          for (let n = 0; n < 11; n++)
            response = await post('auth/registration/verify', {
              token: randomBytes(32).toString('base64url'),
            });
          assert.equal(response.status, 429);
        },
      );
    } finally {
      if (ids.length) await db.user.deleteMany({ where: { id: { in: ids } } });
      assert.equal(await db.user.count({ where: { id: { in: ids } } }), 0);
      assert.equal(
        await db.registrationTransaction.count({
          where: { userId: { in: ids } },
        }),
        0,
      );
      await app.close();
      console.log(
        'Disposable accounts and grants removed; fixture API listener closed.',
      );
    }
  },
);
