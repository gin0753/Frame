const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const { localEnvironment, testTarget } = require('../scripts/database.cjs');
const { createApp } = require('../dist/main');
const { DatabaseService } = require('../dist/database/database.service');
const { AuthService } = require('../dist/auth/auth.service');
const { MutationGuard } = require('../dist/auth/mutation.guard');

test(
  'bounded auth pressure distinguishes admission, statement locks and pool acquisition without changing limits',
  { timeout: 180000 },
  async (t) => {
    localEnvironment();
    const target = testTarget(
      process.env.TEST_DATABASE_URL,
      process.env.TEST_DATABASE_URL,
    );
    const pool = new Pool({ connectionString: target.href });
    const schema = `frame_pressure_${randomUUID().replaceAll('-', '')}`;
    const url = new URL(target);
    url.searchParams.set('schema', schema);
    const previous = process.env.DATABASE_URL;
    const warn = console.warn;
    const diagnostics = [];
    console.warn = (value) => {
      const entry = JSON.parse(value);
      assert.deepEqual(
        Object.keys(entry).sort(),
        (entry.code
          ? ['code', 'event', 'operation', 'reason']
          : ['event', 'operation', 'reason']
        ).sort(),
      );
      assert.equal(entry.event, 'auth_unavailable');
      diagnostics.push(entry);
    };
    let app,
      created = false,
      blocker;
    const password = 'Stage6.8 synthetic password';
    let number = 0;
    const input = () => ({
      email: `pressure-${++number}@example.test`,
      displayName: 'Pressure',
      password,
    });
    try {
      assert.equal(
        (await pool.query('SELECT current_database() AS db')).rows[0].db,
        'frame_test',
      );
      await pool.query(`CREATE SCHEMA "${schema}"`);
      created = true;
      const migration = spawnSync(
        process.execPath,
        [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
        {
          cwd: require('node:path').resolve(__dirname, '..'),
          env: { ...process.env, DATABASE_URL: url.href },
          timeout: 30000,
        },
      );
      assert.equal(migration.status, 0, 'isolated migrations');
      process.env.DATABASE_URL = url.href;
      app = await createApp();
      await app.listen(0, '127.0.0.1');
      const origin = await app.getUrl(),
        auth = app.get(AuthService),
        db = app.get(DatabaseService);
      const post = async (route, body) => {
        const response = await fetch(origin + '/api/v1/auth/' + route, {
          method: 'POST',
          headers: {
            Origin: 'http://localhost:3000',
            'X-Frame-Client': 'web',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        });
        return {
          status: response.status,
          body: response.status === 503 ? await response.json() : null,
        };
      };
      await t.test(
        'five simultaneous real password hashes meet the four-work admission boundary',
        async () => {
          const results = await Promise.all(
            Array.from({ length: 5 }, () => post('register', input())),
          );
          assert.equal(results.filter((r) => r.status === 201).length, 4);
          const unavailable = results.filter((r) => r.status === 503);
          assert.equal(unavailable.length, 1);
          assert.equal(unavailable[0].body.error.code, 'HTTP_ERROR');
          assert.deepEqual(
            diagnostics
              .filter((d) => d.reason === 'password_capacity')
              .map((d) => d.operation),
            ['register'],
          );
          assert.equal(await db.client.user.count(), 4);
        },
      );
      app.get(MutationGuard).attempts.clear(); // Test-only reset between independent workloads.
      const accountInput = input(),
        account = await auth.register(accountInput);
      await t.test(
        'ordinary bounded native hashing and login remain reliable across serial batches',
        async () => {
          for (let batch = 0; batch < 3; batch++) {
            const registrations = await Promise.all(
              Array.from({ length: 3 }, () => auth.register(input())),
            );
            await Promise.all(
              registrations.map((r) =>
                auth.login({ email: r.user.email, password }),
              ),
            );
          }
        },
      );
      await t.test(
        'a held User row reproduces a sanitized login 503 and recovers after releasing the lock',
        async () => {
          blocker = await pool.connect();
          await blocker.query('BEGIN');
          await blocker.query(
            `SELECT id FROM "${schema}"."User" WHERE id = $1::uuid FOR UPDATE`,
            [account.user.id],
          );
          try {
            const response = await post('login', {
              email: accountInput.email,
              password,
            });
            assert.equal(response.status, 503);
            assert.equal(response.body.error.code, 'HTTP_ERROR');
          } finally {
            await blocker.query('ROLLBACK');
            blocker.release();
            blocker = null;
          }
          assert.equal(
            (await post('login', { email: accountInput.email, password }))
              .status,
            200,
          );
        },
      );
      await t.test(
        'five occupied application connections reproduce registration acquisition failure without a partial user',
        async () => {
          let release, ready;
          const held = new Promise((resolve) => {
            release = resolve;
          });
          const acquired = new Promise((resolve) => {
            ready = resolve;
          });
          let count = 0;
          const holders = Array.from({ length: 5 }, () =>
            db.client.$transaction(
              async (tx) => {
                await tx.$queryRaw`SELECT 1`;
                if (++count === 5) ready();
                await held;
              },
              { timeout: 10000 },
            ),
          );
          const all = Promise.allSettled(holders);
          const candidate = input();
          let timer;
          try {
            await Promise.race([
              acquired,
              new Promise((_, reject) => {
                timer = setTimeout(
                  () =>
                    reject(
                      new Error('Test connection holders did not become ready'),
                    ),
                  5000,
                );
              }),
            ]);
            await assert.rejects(auth.register(candidate), { status: 503 });
          } finally {
            clearTimeout(timer);
            release();
            await all;
          }
          assert.equal(
            await db.client.user.count({ where: { email: candidate.email } }),
            0,
          );
          assert.ok((await auth.register(candidate)).user.id);
        },
      );
      const diagnosticCodes = [
        ...new Set(diagnostics.map((d) => d.code).filter(Boolean)),
      ];
      assert.ok(
        diagnostics.some(
          (d) =>
            d.operation === 'login' &&
            [
              'database_or_operation',
              'query_timeout',
              'pool_timeout',
              'transaction_timeout',
            ].includes(d.reason),
        ),
      );
      assert.ok(
        diagnostics.some(
          (d) =>
            d.operation === 'register' &&
            [
              'database_or_operation',
              'query_timeout',
              'pool_timeout',
              'transaction_timeout',
            ].includes(d.reason),
        ),
      );
      console.log(
        JSON.stringify({
          pressureEvidence: {
            admission: '4 accepted / 1 protected 503',
            healthyRegistrationsAndLogins: 18,
            loginRowLock: '503 then 200 after release',
            registrationPool: '503, no partial user, recovery after release',
            diagnosticCodes,
            diagnosticClasses: diagnostics.map(({ operation, reason }) => ({
              operation,
              reason,
            })),
            historicalIncidents:
              'not attributed by these controlled class reproductions',
          },
        }),
      );
    } finally {
      console.warn = warn;
      if (blocker) {
        await blocker.query('ROLLBACK').catch(() => {});
        blocker.release();
      }
      await app?.close();
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
      if (created) await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
      await pool.end();
    }
  },
);
