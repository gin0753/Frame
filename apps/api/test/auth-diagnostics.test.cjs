const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SafeExceptionFilter } = require('../dist/common/safe-exception.filter');
const {
  AuthUnavailableException,
} = require('../dist/auth/auth-unavailable.exception');
const {
  GoogleOAuthController,
} = require('../dist/auth/google-oauth.controller');
const { UnauthorizedException } = require('@nestjs/common');

test('correlates rejected OAuth transactions without recording callback secrets', async () => {
  const events = [];
  const original = console.warn;
  console.warn = (line) => events.push(JSON.parse(line));
  const headers = {};
  let destination;
  const response = {
    set(key, value) {
      headers[key] = value;
      return this;
    },
    redirect(status, location) {
      assert.equal(status, 303);
      destination = location;
      return this;
    },
  };
  const controller = new GoogleOAuthController(
    { origin: 'http://localhost:3000' },
    {},
    {},
    {
      cookieName: 'frame_oauth',
      consume: async () => {
        throw new UnauthorizedException();
      },
    },
    {},
  );
  const request = {
    get: (name) => (name === 'host' ? 'localhost:3000' : undefined),
    protocol: 'http',
    socket: { remoteAddress: '127.0.0.1' },
    headers: {},
    originalUrl:
      '/api/v1/auth/google/callback?state=secret-state&code=secret-code',
  };
  try {
    await controller.callback(request, response);
    assert.equal(destination, '/login?error=oauth_expired');
    assert.deepEqual(events, [
      {
        event: 'oauth_transaction_failure',
        requestId: headers['X-Request-Id'],
        operation: 'callback_consume',
        reason: 'invalid_or_expired',
      },
    ]);
    assert.doesNotMatch(JSON.stringify(events), /secret-state|secret-code/);
  } finally {
    console.warn = original;
  }
});

test('correlates an allowlisted authentication failure with its HTTP response', () => {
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
      getRequest: () => ({ path: '/api/v1/me' }),
      getResponse: () => response,
    }),
  };
  try {
    new SafeExceptionFilter().catch(
      new AuthUnavailableException('current', 'pool_timeout', 'P2024'),
      host,
    );
    assert.equal(events.length, 1);
    assert.deepEqual(events[0], {
      event: 'auth_unavailable_request',
      requestId: headers['X-Request-Id'],
      operation: 'current',
      reason: 'pool_timeout',
      code: 'P2024',
    });
    assert.equal(body.error.requestId, headers['X-Request-Id']);
  } finally {
    console.warn = original;
  }
});
