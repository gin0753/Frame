const { test } = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync, sign } = require('node:crypto');
const { GoogleOidcService } = require('../dist/auth/google-oidc.service');

test('disabled provider does not make network requests', async () => {
  const original = global.fetch; let calls = 0;
  global.fetch = async () => { calls++; throw new Error('unexpected'); };
  try {
  const service = new GoogleOidcService({ status: 'disabled', callbackUri: 'http://localhost:3000/api/v1/auth/google/callback' });
  await assert.rejects(service.authorizationUrl({ state: 'state', nonce: 'nonce', challenge: 'challenge' }), { status: 503 });
  assert.equal(calls, 0);
  } finally { global.fetch = original; }
});

test('discovery timeout aborts the provider request', { timeout: 8000 }, async () => {
  const original = global.fetch; let aborted = false;
  global.fetch = async (_url, options) => new Promise((_, reject) => {
    options.signal.addEventListener('abort', () => { aborted = true; reject(options.signal.reason); }, { once: true });
  });
  try {
    const service = new GoogleOidcService({ status: 'available', clientId: 'client', clientSecret: 'secret', callbackUri: 'http://localhost:3000/api/v1/auth/google/callback' });
    await assert.rejects(service.authorizationUrl({ state: 'state', nonce: 'nonce', challenge: 'challenge' }), { status: 503 });
    assert.equal(aborted, true);
  } finally { global.fetch = original; }
});

for (const stalledEndpoint of ['/token', '/keys']) {
  test(`${stalledEndpoint} timeout aborts and later authentication succeeds`, { timeout: 12000 }, async () => {
    const original = global.fetch;
    const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = { ...keys.publicKey.export({ format: 'jwk' }), kid: 'timeout-key', alg: 'RS256', use: 'sig' };
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const parts = [encode({ alg: 'RS256', kid: 'timeout-key' }), encode({ iss: 'https://accounts.google.com', sub: '12345', aud: 'client', exp: now + 300, iat: now, nonce: 'nonce', email: 'timeout@example.com', email_verified: true })];
    const jwt = `${parts.join('.')}.${sign('RSA-SHA256', Buffer.from(parts.join('.')), keys.privateKey).toString('base64url')}`;
    const metadata = { issuer: 'https://accounts.google.com', authorization_endpoint: 'https://accounts.google.com/authorize', token_endpoint: 'https://accounts.google.com/token', jwks_uri: 'https://accounts.google.com/keys', response_types_supported: ['code'], id_token_signing_alg_values_supported: ['RS256'] };
    let stalled = false; let aborted = false; let requests = 0;
    global.fetch = async (url, options) => {
      const path = new URL(url).pathname;
      if (path.includes('well-known')) return Response.json(metadata);
      if (path === stalledEndpoint && !stalled) {
        stalled = true; requests++;
        return new Promise((_, reject) => options.signal.addEventListener('abort', () => { aborted = true; reject(options.signal.reason); }, { once: true }));
      }
      if (path === stalledEndpoint) requests++;
      if (path === '/token') return Response.json({ access_token: 'synthetic-token', token_type: 'Bearer', id_token: jwt });
      if (path === '/keys') return Response.json({ keys: [jwk] });
      throw new Error('synthetic provider detail');
    };
    try {
      const service = new GoogleOidcService({ status: 'available', clientId: 'client', clientSecret: 'synthetic-secret', callbackUri: 'http://localhost:3000/api/v1/auth/google/callback' });
      const callback = new URL('http://localhost:3000/api/v1/auth/google/callback?code=synthetic-code&state=state');
      const checks = { state: 'state', nonce: 'nonce', verifier: 'a'.repeat(43) };
      await assert.rejects(service.exchange(callback, checks), (error) => {
        assert.equal(error.status, 503);
        assert.doesNotMatch(String(error), /synthetic-secret|synthetic-token|synthetic-code|provider detail/);
        return true;
      });
      assert.equal(aborted, true);
      assert.equal((await service.exchange(callback, checks)).subject, '12345');
      assert.equal(requests, 2, 'timed-out endpoint was requested again');
    } finally { global.fetch = original; }
  });
}

test('discovery rejects missing or insecure metadata and shares concurrent requests', async () => {
  const original = global.fetch;
  const config = { status: 'available', clientId: 'client', clientSecret: 'secret', callbackUri: 'http://localhost:3000/api/v1/auth/google/callback' };
  const base = { issuer: 'https://accounts.google.com', authorization_endpoint: 'https://accounts.google.com/authorize', token_endpoint: 'https://accounts.google.com/token', response_types_supported: ['code'] };
  const input = { state: 'state', nonce: 'nonce', challenge: 'challenge' };
  try {
    for (const metadata of [{ ...base }, { ...base, jwks_uri: 'http://accounts.google.com/keys' }, { ...base, issuer: 'https://wrong.example', jwks_uri: 'https://accounts.google.com/keys' }]) {
      global.fetch = async () => Response.json(metadata);
      await assert.rejects(new GoogleOidcService(config).authorizationUrl(input), { status: 503 });
    }
    let calls = 0;
    global.fetch = async () => { calls++; await new Promise((resolve) => setTimeout(resolve, 20)); return Response.json({ ...base, jwks_uri: 'https://accounts.google.com/keys' }); };
    const service = new GoogleOidcService(config);
    const results = await Promise.all([service.authorizationUrl(input), service.authorizationUrl(input)]);
    assert.equal(results.length, 2); assert.equal(calls, 1);
  } finally { global.fetch = original; }
});

test('provider recovers from discovery failure and verifies signed Google identity', async () => {
  const original = global.fetch;
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...keys.publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' };
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const makeJwt = (overrides = {}, key = keys.privateKey) => {
    const parts = [encode({ alg: 'RS256', kid: 'test-key' }), encode({ iss: 'https://accounts.google.com', sub: '12345', aud: 'client', exp: now + 300, iat: now, nonce: 'nonce', email: 'person@example.com', email_verified: true, ...overrides })];
    return `${parts.join('.')}.${sign('RSA-SHA256', Buffer.from(parts.join('.')), key).toString('base64url')}`;
  };
  let jwt = makeJwt();
  let discoveryCalls = 0;
  let tokenRequest;
  const metadata = { issuer: 'https://accounts.google.com', authorization_endpoint: 'https://accounts.google.com/authorize', token_endpoint: 'https://accounts.google.com/token', jwks_uri: 'https://accounts.google.com/keys', response_types_supported: ['code'], id_token_signing_alg_values_supported: ['RS256'] };
  global.fetch = async (url, options) => {
    const path = new URL(url).pathname;
    if (path.includes('well-known')) {
      if (++discoveryCalls === 1) throw new Error('private network detail');
      return Response.json(metadata);
    }
    if (path === '/token') { tokenRequest = new URLSearchParams(options.body); return Response.json({ access_token: 'not-persisted', token_type: 'Bearer', ...(jwt ? { id_token: jwt } : {}) }); }
    if (path === '/keys') return Response.json({ keys: [jwk] });
    throw new Error('unexpected provider request');
  };
  try {
    const service = new GoogleOidcService({ status: 'available', clientId: 'client', clientSecret: 'secret', callbackUri: 'http://localhost:3000/api/v1/auth/google/callback' });
    await assert.rejects(service.authorizationUrl({ state: 'state', nonce: 'nonce', challenge: 'challenge' }), { status: 503 });
    const url = await service.authorizationUrl({ state: 'state', nonce: 'nonce', challenge: 'challenge' });
    assert.equal(discoveryCalls, 2);
    assert.equal(url.searchParams.get('scope'), 'openid email profile');
    assert.equal(url.searchParams.get('redirect_uri'), 'http://localhost:3000/api/v1/auth/google/callback');
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('client_id'), 'client');
    assert.equal(url.searchParams.get('state'), 'state');
    assert.equal(url.searchParams.get('nonce'), 'nonce');
    assert.equal(url.searchParams.get('code_challenge'), 'challenge');
    assert.equal(url.searchParams.get('response_type'), 'code');
    const callback = new URL('http://localhost:3000/api/v1/auth/google/callback?code=code&state=state');
    assert.deepEqual(await service.exchange(callback, { state: 'state', nonce: 'nonce', verifier: 'a'.repeat(43) }), { subject: '12345', email: 'person@example.com', emailVerified: true, displayName: undefined, picture: undefined });
    assert.equal(tokenRequest.get('client_id'), 'client'); assert.equal(tokenRequest.get('client_secret'), 'secret');
    assert.equal(tokenRequest.get('code'), 'code'); assert.equal(tokenRequest.get('code_verifier'), 'a'.repeat(43));
    assert.equal(tokenRequest.get('redirect_uri'), 'http://localhost:3000/api/v1/auth/google/callback');
    for (const picture of ['https://lh3.googleusercontent.com/a-/opaque=s96-c', null, {}, 'https://unsupported.example/a']) {
      jwt = makeJwt({ picture });
      assert.deepEqual((await service.exchange(callback, { state: 'state', nonce: 'nonce', verifier: 'a'.repeat(43) })).picture, picture);
    }
    jwt = makeJwt({ iss: 'https://wrong.example' });
    await assert.rejects(service.exchange(callback, { state: 'state', nonce: 'nonce', verifier: 'a'.repeat(43) }), { status: 401 });
    jwt = makeJwt({ email: undefined });
    await assert.rejects(service.exchange(callback, { state: 'state', nonce: 'nonce', verifier: 'a'.repeat(43) }), { status: 401 });
    jwt = makeJwt({ email: 'not-an-email' });
    await assert.rejects(service.exchange(callback, { state: 'state', nonce: 'nonce', verifier: 'a'.repeat(43) }), { status: 401 });
    jwt = makeJwt({ nonce: undefined });
    await assert.rejects(service.exchange(callback, { state: 'state', nonce: 'nonce', verifier: 'a'.repeat(43) }), { status: 401 });
    jwt = undefined;
    await assert.rejects(service.exchange(callback, { state: 'state', nonce: 'nonce', verifier: 'a'.repeat(43) }), { status: 401 });
    jwt = makeJwt();
    await assert.rejects(service.exchange(callback, { state: 'wrong', nonce: 'nonce', verifier: 'a'.repeat(43) }), { status: 401 });
    jwt = makeJwt({ email_verified: false });
    await assert.rejects(service.exchange(callback, { state: 'state', nonce: 'nonce', verifier: 'a'.repeat(43) }), { status: 401 });
    jwt = makeJwt({ sub: '' });
    await assert.rejects(service.exchange(callback, { state: 'state', nonce: 'nonce', verifier: 'a'.repeat(43) }), { status: 401 });
    jwt = makeJwt({ aud: 'another-client' });
    await assert.rejects(service.exchange(callback, { state: 'state', nonce: 'nonce', verifier: 'a'.repeat(43) }), { status: 401 });
    jwt = makeJwt({ exp: now - 60 });
    await assert.rejects(service.exchange(callback, { state: 'state', nonce: 'nonce', verifier: 'a'.repeat(43) }), { status: 401 });
    jwt = makeJwt({ aud: ['client', 'other'], azp: 'other' });
    await assert.rejects(service.exchange(callback, { state: 'state', nonce: 'nonce', verifier: 'a'.repeat(43) }), { status: 401 });
    jwt = makeJwt({ aud: ['client', 'other'] });
    await assert.rejects(service.exchange(callback, { state: 'state', nonce: 'nonce', verifier: 'a'.repeat(43) }), { status: 401 });
    jwt = makeJwt({ nonce: 'wrong' });
    await assert.rejects(service.exchange(callback, { state: 'state', nonce: 'nonce', verifier: 'a'.repeat(43) }), { status: 401 });
    jwt = makeJwt({}, generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey);
    await assert.rejects(service.exchange(callback, { state: 'state', nonce: 'nonce', verifier: 'a'.repeat(43) }), { status: 401 });
  } finally { global.fetch = original; }
});
