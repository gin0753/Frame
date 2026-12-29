const { test } = require('node:test');
const assert = require('node:assert/strict');
const { withProviderBudget } = require('../dist/catalog/provider-budget');
const { TmdbAdapter } = require('../dist/catalog/tmdb/tmdb.adapter');
const { CatalogService } = require('../dist/catalog/catalog.service');
const { CatalogCoordinator } = require('../dist/catalog/catalog.coordinator');
const { catalogPolicy } = require('../dist/catalog/catalog.policy');
const response = () =>
  new Response(JSON.stringify({ genres: [] }), {
    headers: { 'content-type': 'application/json' },
  });
test('request-local budget counts actual transport attempts, rejects the 41st and resets independently', async () => {
  let calls = 0;
  const adapter = new TmdbAdapter({
    config: { enabled: true, token: 'synthetic-token' },
    fetch: async () => {
      calls++;
      return response();
    },
  });
  await withProviderBudget(async () => {
    for (let i = 0; i < 40; i++) await adapter.genres();
    await assert.rejects(
      () => adapter.genres(),
      (e) => e.category === 'CAPACITY',
    );
  });
  assert.equal(calls, 40);
  await withProviderBudget(() => adapter.genres());
  assert.equal(calls, 41);
  await Promise.all(
    Array.from({ length: 2 }, () =>
      withProviderBudget(async () => {
        for (let i = 0; i < 40; i++) await adapter.genres();
      }),
    ),
  );
  assert.equal(calls, 121, 'concurrent requests have independent budgets');
});
test('six physical transport slots cover body receipt, release after failure and do not queue', async () => {
  const bodies = [];
  let hold = true,
    fail = false;
  let calls = 0;
  const adapter = new TmdbAdapter({
    config: { enabled: true, token: 'synthetic-token' },
    fetch: async () => {
      calls++;
      if (fail) throw new Error('synthetic network failure');
      if (hold)
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode(JSON.stringify({ genres: [] })),
              );
              bodies.push(controller);
            },
          }),
          { headers: { 'content-type': 'application/json' } },
        );
      return response();
    },
  });
  await withProviderBudget(async () => {
    const requests = Array.from({ length: 6 }, () => adapter.genres());
    try {
      await assert.rejects(
        () => adapter.genres(),
        (e) => e.category === 'CAPACITY',
      );
      assert.equal(calls, 6);
    } finally {
      hold = false;
      bodies.forEach((body) => body.close());
      await Promise.all(requests);
    }
    fail = true;
    await assert.rejects(
      () => adapter.genres(),
      (e) => e.category === 'NETWORK',
    );
    fail = false;
    await adapter.genres();
  });
});
test('Catalog coalescing counts shared outbound work once and capacity becomes sanitized unavailability', async () => {
  let calls = 0;
  const adapter = new TmdbAdapter({
    config: { enabled: true, token: 'synthetic-token' },
    fetch: async () => {
      calls++;
      return response();
    },
  });
  const coordinator = new CatalogCoordinator(catalogPolicy({}));
  try {
    const catalog = new CatalogService(adapter, coordinator);
    await withProviderBudget(async () => {
      await Promise.all([catalog.genres(), catalog.genres()]);
      assert.equal(calls, 1);
      for (let i = 0; i < 39; i++) await catalog.genres();
      await assert.rejects(() => catalog.genres(), { status: 503 });
    });
  } finally {
    coordinator.onModuleDestroy();
  }
});
