const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  containerIssues,
  startupErrorCategory,
  expectStatus,
  probeRejectedOrigin,
} = require('./a31-auth-smoke.cjs');

function fixture() {
  return {
    Config: {
      Labels: {
        'com.docker.compose.project': 'frame-local',
        'com.docker.compose.service': 'database-test',
      },
      Image: 'postgres:17.11-alpine',
    },
    State: { Health: { Status: 'healthy' } },
    HostConfig: {
      Tmpfs: { '/var/lib/postgresql/data': '' },
      PortBindings: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '5434' }] },
    },
  };
}

test('accepts a tmpfs entry with empty mount options', () => {
  assert.deepEqual(containerIssues(fixture()), []);
});

test('rejects absent tmpfs and any non-loopback binding', () => {
  const container = fixture();
  container.HostConfig.Tmpfs = {};
  container.HostConfig.PortBindings['5432/tcp'][0].HostIp = '0.0.0.0';
  assert.deepEqual(containerIssues(container), [
    'tmpfs',
    'loopback port binding',
  ]);
});

test('registration status diagnostics include only numeric status values', () => {
  assert.doesNotThrow(() => expectStatus(201, 201));
  assert.throws(
    () => expectStatus(403, 201),
    (error) =>
      error.name === 'AssertionError' &&
      error.actualStatus === 403 &&
      error.expectedStatus === 201,
  );
});

test('startup diagnostics classify without returning subprocess text', () => {
  assert.equal(
    startupErrorCategory('EADDRINUSE sensitive-value'),
    'port unavailable',
  );
  assert.equal(startupErrorCategory('arbitrary sensitive-value'), null);
});

test('CSRF probes use the Next rewrite and explicitly control Origin and cookie', async () => {
  const calls = [];
  const fakeFetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(null, { status: 403 });
  };
  assert.deepEqual(
    await probeRejectedOrigin(
      'fixture-token',
      'https://evil.example',
      fakeFetch,
    ),
    { status: 403, setCookie: false },
  );
  assert.deepEqual(
    await probeRejectedOrigin('fixture-token', undefined, fakeFetch),
    { status: 403, setCookie: false },
  );
  for (const call of calls) {
    assert.equal(call.url, 'http://127.0.0.1:3000/api/v1/auth/logout');
    assert.equal(call.options.headers.Cookie, 'frame_session=fixture-token');
    assert.equal(call.options.headers['X-Frame-Client'], 'web');
  }
  assert.equal(calls[0].options.headers.Origin, 'https://evil.example');
  assert.equal(Object.hasOwn(calls[1].options.headers, 'Origin'), false);
});
