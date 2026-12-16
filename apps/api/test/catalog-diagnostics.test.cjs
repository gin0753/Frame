const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SafeExceptionFilter } = require('../dist/common/safe-exception.filter');
const {
  CatalogUnavailableException,
} = require('../dist/common/catalog-unavailable.exception');

test('catalog failure classification is correlated without request contents', () => {
  const events = [];
  const original = console.warn;
  console.warn = (line) => events.push(JSON.parse(line));
  const headers = {};
  let body;
  const response = {
    set(key, value) {
      headers[key] = value;
      return this;
    },
    status(value) {
      assert.equal(value, 503);
      return this;
    },
    json(value) {
      body = value;
      return this;
    },
  };
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({
        path: '/api/v1/movies/search',
        query: { q: 'private-search' },
      }),
      getResponse: () => response,
    }),
  };
  try {
    new SafeExceptionFilter().catch(
      new CatalogUnavailableException(503, 'provider_timeout'),
      host,
    );
    assert.deepEqual(events, [
      {
        event: 'catalog_unavailable_request',
        requestId: headers['X-Request-Id'],
        status: 503,
        reason: 'provider_timeout',
      },
    ]);
    assert.equal(body.error.code, 'CATALOG_UNAVAILABLE');
    assert.equal(body.error.requestId, headers['X-Request-Id']);
    assert.doesNotMatch(JSON.stringify(events), /private-search/);
  } finally {
    console.warn = original;
  }
});
