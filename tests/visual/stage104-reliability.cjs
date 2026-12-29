// Local Stage 10.4 diagnostic. Reuses Owner HTTP servers; never listens itself.
// Real PostgreSQL/TMDB except explicitly labeled transport fault experiments.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');
const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const root = path.resolve(__dirname, '../..');
const out = path.join(root, 'tmp/10.4-reliability');
fs.mkdirSync(out, { recursive: true });
const report = {
  methodology:
    'Real dependency controller telemetry paired with existing-server HTTP. Fault experiments are labeled; no live load/SLO certification.',
  runs: [],
  http: [],
  oauth: [],
  cleanup: [],
};
const env = {};
for (const file of [
  '.env.database.local',
  'apps/api/.env.tmdb.local',
  '.env.library.local',
])
  Object.assign(env, parseEnv(fs.readFileSync(path.join(root, file), 'utf8')));
const target = new URL(env.DATABASE_URL);
assert.equal(target.hostname, '127.0.0.1');
assert.equal(target.username, 'frame_dev');
assert.equal(target.pathname, '/frame_dev');
assert.match(
  target.searchParams.get('schema') || '',
  /^frame_library_dev_[a-f0-9]{32}$/,
);
assert.equal(env.FRAME_LIBRARY_DEV_ENABLED, 'true');
assert.equal(env.TMDB_ENABLED, 'true');
Object.assign(process.env, env, {
  NODE_ENV: 'development',
  FRAME_WEB_ORIGIN: 'http://127.0.0.1:3000',
  FRAME_AUTH_COOKIE_MODE: 'local',
});
const load = (name) => require(path.join(root, 'apps/api/dist', name));
const { DatabaseService } = load('database/database.service');
const { AuthService } = load('auth/auth.service');
const { AuthConfig } = load('auth/auth.config');
const { OAuthTransactionService } = load('auth/oauth-transaction.service');
const { TmdbAdapter } = load('catalog/tmdb/tmdb.adapter');
const { tmdbConfig } = load('catalog/tmdb/tmdb.config');
const { CatalogService } = load('catalog/catalog.service');
const { CatalogCoordinator } = load('catalog/catalog.coordinator');
const { catalogPolicy } = load('catalog/catalog.policy');
const { PreferenceSignalsService } = load(
  'recommendations/preference-signals.service',
);
const { CandidateGenerationService } = load(
  'recommendations/candidate-generation.service',
);
const { RecommendationsController } = load(
  'recommendations/recommendations.controller',
);
const { candidateSources, selectSeeds } = load(
  'recommendations/candidate-sources',
);
const { SafeExceptionFilter } = load('common/safe-exception.filter');
const db = new DatabaseService();
const auth = new AuthService(db);
const accounts = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const excludedIds = [348, 238, 603, 329865, 244786, 129, 496243, 157336];
const safeFailure = (error) => ({
  type: error.constructor.name,
  reason: error.reason,
  category: error.category,
  code:
    typeof error.code === 'string' && /^P\d{4}$/.test(error.code)
      ? error.code
      : undefined,
});
async function http(account, endpoint, identity = account?.user.id) {
  const started = performance.now();
  const response = await fetch('http://127.0.0.1:3001/api/v1/' + endpoint, {
    headers: account
      ? {
          cookie: 'frame_session=' + account.token,
          'x-frame-expected-user-id': identity,
        }
      : {},
    signal: AbortSignal.timeout(6000),
    redirect: 'manual',
  });
  const body = await response.json();
  report.http.push({
    endpoint,
    startedUtc: new Date().toISOString(),
    elapsedMs: Math.round(performance.now() - started),
    status: response.status,
    requestId: response.headers.get('x-request-id'),
    code: body.error?.code,
    completeness: body.completeness,
    mode: body.mode,
    count: body.items?.length,
    privateNoStore: /private.*no-store/.test(
      response.headers.get('cache-control') || '',
    ),
  });
  return { response, body };
}
async function telemetry(
  account,
  label,
  fault = null,
  cancelMs = null,
  sourcePage = 1,
) {
  const started = performance.now();
  const m = {
    label,
    sourcePage,
    controlledFault: fault,
    cancelMs,
    startedUtc: new Date().toISOString(),
    attempts: [],
    operations: [],
    active: 0,
    peakPhysical: 0,
    peakLogical: 0,
  };
  report.runs.push(m);
  const coordinator = new CatalogCoordinator(catalogPolicy({}));
  const adapter = new TmdbAdapter({
    config: tmdbConfig(env),
    fetch: async (address, options) => {
      const url = new URL(address);
      const a = {
        path: url.pathname,
        page: url.searchParams.get('page'),
        genre: url.searchParams.get('with_genres'),
        startMs: Math.round(performance.now() - started),
      };
      m.attempts.push(a);
      m.active++;
      m.peakPhysical = Math.max(m.peakPhysical, m.active);
      const aborted = () => {
        a.abortMs = Math.round(performance.now() - started);
      };
      options.signal.addEventListener('abort', aborted, { once: true });
      try {
        const list =
          /\/discover\/movie|\/similar$|\/trending\/movie|\/movie\/popular$/.test(
            url.pathname,
          );
        if (
          list &&
          (fault === 'all-lists-unavailable' ||
            (fault === 'similar-unavailable' &&
              url.pathname.endsWith('/similar')))
        ) {
          a.injected = true;
          a.status = 503;
          return new Response('{}', { status: 503 });
        }
        if (list && fault === 'list-timeout') {
          a.injected = true;
          await new Promise((_, reject) => {
            if (options.signal.aborted) reject(options.signal.reason);
            else
              options.signal.addEventListener(
                'abort',
                () => reject(options.signal.reason),
                { once: true },
              );
          });
        }
        const response = await fetch(address, options);
        a.status = response.status;
        // Include body consumption in physical occupancy, just like the adapter.
        const body = await response.arrayBuffer();
        a.bytes = body.byteLength;
        return new Response(body, {
          status: response.status,
          headers: response.headers,
        });
      } catch (error) {
        a.failure = { type: error.name, code: error.cause?.code };
        throw error;
      } finally {
        options.signal.removeEventListener('abort', aborted);
        a.endMs = Math.round(performance.now() - started);
        m.active--;
      }
    },
  });
  const catalog = new CatalogService(adapter, coordinator);
  let active = 0;
  for (const name of [
    'genres',
    'detail',
    'discover',
    'similar',
    'trending',
    'popular',
  ]) {
    const original = catalog[name].bind(catalog);
    catalog[name] = async (...args) => {
      const operation = {
        name,
        startMs: Math.round(performance.now() - started),
      };
      m.operations.push(operation);
      active++;
      m.peakLogical = Math.max(m.peakLogical, active);
      try {
        const result = await original(...args);
        operation.count = result.items?.length;
        return result;
      } catch (error) {
        operation.failure = safeFailure(error);
        throw error;
      } finally {
        active--;
        operation.endMs = Math.round(performance.now() - started);
      }
    };
  }
  const preferences = new PreferenceSignalsService(db, catalog);
  const read = preferences.read.bind(preferences);
  preferences.read = async (...args) => {
    const value = await read(...args);
    m.signalMs = Math.round(performance.now() - started);
    m.metadataAttempts = value.metadataAttempts;
    m.plan = candidateSources(value, selectSeeds(value));
    return value;
  };
  const generator = new CandidateGenerationService(preferences, catalog, db);
  const generate = generator.generate.bind(generator);
  generator.generate = async (...args) => {
    const value = await generate(...args);
    m.sourceOperations = value.sourceOperations;
    return value;
  };
  const controller = new RecommendationsController(generator);
  const request = Object.assign(new EventEmitter(), {
    frameUser: { id: account.user.id },
  });
  const response = new EventEmitter();
  const cancel =
    cancelMs === null
      ? null
      : setTimeout(() => request.emit('aborted'), cancelMs);
  try {
    const value = await controller.read(
      request,
      { limit: '24', sourcePage: String(sourcePage) },
      response,
    );
    m.result = {
      mode: value.mode,
      completeness: value.completeness,
      count: value.items.length,
      nextSourcePage: value.nextSourcePage,
    };
    assert.equal(
      new Set(value.items.map((i) => i.movie.id)).size,
      value.items.length,
    );
    assert(value.items.every((i) => !excludedIds.includes(i.movie.id)));
    assert(value.items.every((i) => i.reason?.code));
  } catch (error) {
    m.error = safeFailure(error);
    const logs = [];
    const warn = console.warn;
    console.warn = (value) => {
      try {
        const entry = JSON.parse(value);
        if (entry.event === 'catalog_unavailable_request') logs.push(entry);
      } catch {}
    };
    try {
      const res = {
        set() {
          return this;
        },
        status(code) {
          m.httpStatus = code;
          return this;
        },
        json(body) {
          m.errorResponse = body.error;
        },
      };
      new SafeExceptionFilter().catch(error, {
        switchToHttp: () => ({
          getRequest: () => ({ route: { path: '/api/v1/me/recommendations' } }),
          getResponse: () => res,
        }),
      });
      m.correlatedLogs = logs;
    } finally {
      console.warn = warn;
    }
  } finally {
    clearTimeout(cancel);
    m.responseMs = Math.round(performance.now() - started);
    // Bounded drain observes real transport settlement after cancellation.
    for (let i = 0; m.active && i < 40; i++) await sleep(10);
    m.settledMs = Math.round(performance.now() - started);
    m.provider = adapter.diagnostics();
    m.coordinator = coordinator.diagnostics();
    coordinator.onModuleDestroy();
    assert(m.attempts.length <= 40);
    assert(m.peakPhysical <= 6);
    assert.equal(m.active, 0);
    assert((m.metadataAttempts || 0) <= 8);
    assert((m.sourceOperations || 0) <= 9);
    assert(
      m.responseMs < 3000,
      'Existing 2.7s deadline plus bounded diagnostic delivery tolerance',
    );
    console.log(
      'RUN',
      label,
      JSON.stringify({
        ms: m.responseMs,
        attempts: m.attempts.length,
        peak: m.peakPhysical,
        plan: m.plan?.length,
        operations: m.sourceOperations,
        result: m.result,
        error: m.error,
      }),
    );
    fs.writeFileSync(
      path.join(out, 'evidence.json'),
      JSON.stringify(report, null, 2),
    );
  }
}
async function main() {
  try {
    const schema = target.searchParams.get('schema');
    const attestation = await db.client
      .$queryRaw`SELECT (SELECT oid::int FROM pg_database WHERE datname=current_database()) AS d, (SELECT oid::int FROM pg_namespace WHERE nspname=${schema}) AS s`;
    assert.equal(
      `${attestation[0].d}:${attestation[0].s}`,
      env.FRAME_LIBRARY_DEV_ATTESTATION,
    );
    report.databaseAttested = true;
    for (const label of ['A', 'B']) {
      const email = `stage104-${randomUUID()}@example.invalid`;
      const account = await auth.register({
        email,
        password: `Stage104-${randomUUID()}!`,
        displayName: 'Stage 10.4 ' + label,
      });
      accounts.push({ ...account, email, label });
      await db.client.user.update({
        where: { id: account.user.id },
        data: {
          emailVerifiedAt: new Date(),
          ...(label === 'A' ? { preferredGenreIds: [16, 35, 99] } : {}),
        },
      });
    }
    await db.client.rating.createMany({
      data: excludedIds.map((tmdbMovieId) => ({
        userId: accounts[0].user.id,
        tmdbMovieId,
        score: 10,
      })),
    });
    for (let i = 0; i < 3; i++)
      await telemetry(accounts[0], 'live-max-' + (i + 1), null, null, i + 1);
    await telemetry(accounts[0], 'live-caller-cancellation', null, 120);
    await telemetry(
      accounts[0],
      'controlled-similar-failure',
      'similar-unavailable',
    );
    await telemetry(
      accounts[0],
      'controlled-all-list-failure',
      'all-lists-unavailable',
    );
    await telemetry(
      accounts[0],
      'controlled-acquisition-timeout',
      'list-timeout',
    );
    assert(
      report.runs.some(
        (run) =>
          !run.controlledFault &&
          run.cancelMs === null &&
          run.plan?.length === 9 &&
          run.sourceOperations === 9 &&
          run.metadataAttempts === 8 &&
          run.result,
      ),
      'Live maximum-source coverage was not obtained; retain evidence and investigate rather than report PASS',
    );
    assert.equal(
      report.runs.find((run) => run.label === 'live-caller-cancellation').error
        ?.reason,
      'cancelled',
    );
    assert.equal(
      report.runs.find((run) => run.label === 'controlled-similar-failure')
        .result?.completeness,
      'partial',
    );
    assert.equal(
      report.runs.find((run) => run.label === 'controlled-all-list-failure')
        .error?.reason,
      'metadata_unavailable',
    );
    assert.equal(
      report.runs.find((run) => run.label === 'controlled-acquisition-timeout')
        .error?.reason,
      'metadata_unavailable',
    );
    for (let i = 0; i < 3; i++)
      await http(
        accounts[0],
        'me/recommendations?limit=24&sourcePage=' + (i + 1),
      );
    assert.equal(
      (
        await http(
          accounts[0],
          'me/recommendations?limit=24',
          accounts[1].user.id,
        )
      ).response.status,
      401,
    );
    const a = await http(accounts[0], 'me/genre-preferences');
    const b = await http(accounts[1], 'me/genre-preferences');
    assert.deepEqual(a.body.genreIds, [16, 35, 99]);
    assert.deepEqual(b.body.genreIds, []);
    for (let i = 0; i < 8; i++) {
      await http(accounts[i % 2], 'me');
      await http(null, 'movies/search?q=Alien&page=' + ((i % 3) + 1));
    }
    await http(null, 'auth/google/availability');
    const oauth = new OAuthTransactionService(db, new AuthConfig());
    for (let i = 0; i < 5; i++) {
      let transaction;
      const started = performance.now();
      try {
        transaction = await oauth.create('login');
        const consumed = await oauth.consume(
          transaction.state,
          transaction.binding,
        );
        assert.equal(consumed.source, 'login');
        report.oauth.push({
          label: 'local-create-consume-' + (i + 1),
          ms: Math.round(performance.now() - started),
          pass: true,
        });
      } catch (error) {
        report.oauth.push({
          label: 'local-create-consume-' + (i + 1),
          ms: Math.round(performance.now() - started),
          failure: safeFailure(error),
        });
      } finally {
        if (transaction) {
          const { sessionDigest } = load('auth/session');
          await db.client.oAuthTransaction.deleteMany({
            where: { stateHash: sessionDigest(transaction.state) },
          });
        }
      }
    }
    report.accountIsolation = true;
  } catch (error) {
    report.failure = safeFailure(error);
    process.exitCode = 1;
    console.error('FAILED', JSON.stringify(report.failure));
  } finally {
    for (const a of accounts) {
      try {
        await db.client.user.delete({
          where: { id: a.user.id, email: a.email },
        });
        report.cleanup.push({
          label: a.label,
          removed:
            (await db.client.user.count({ where: { id: a.user.id } })) === 0,
        });
      } catch {
        report.cleanup.push({ label: a.label, removed: false });
        process.exitCode = 1;
      }
    }
    await db.onApplicationShutdown();
    fs.writeFileSync(
      path.join(out, 'evidence.json'),
      JSON.stringify(report, null, 2),
    );
    console.log(
      'RESULT',
      JSON.stringify({
        runs: report.runs.length,
        http: report.http.length,
        oauth: report.oauth,
        cleanup: report.cleanup,
        failure: report.failure,
      }),
    );
  }
}
main();
