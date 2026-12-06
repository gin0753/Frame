const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AuthConfig } = require('../dist/auth/auth.config');
const { GoogleOAuthConfig } = require('../dist/auth/google-oauth.config');
const { OAuthTransactionService } = require('../dist/auth/oauth-transaction.service');
const oidc = require('openid-client');

test('compiled CommonJS loads OIDC functions and computes an S256 challenge', async () => {
  for (const name of ['randomState', 'randomNonce', 'randomPKCECodeVerifier', 'calculatePKCECodeChallenge', 'buildAuthorizationUrl', 'authorizationCodeGrant', 'enableNonRepudiationChecks']) assert.equal(typeof oidc[name], 'function');
  const verifier = oidc.randomPKCECodeVerifier();
  assert.equal(await oidc.calculatePKCECodeChallenge(verifier), require('node:crypto').createHash('sha256').update(verifier).digest('base64url'));
  assert.ok(oidc.randomState());
  assert.ok(oidc.randomNonce());
  const config = new oidc.Configuration({ issuer: 'https://accounts.example', authorization_endpoint: 'https://accounts.example/authorize', token_endpoint: 'https://accounts.example/token', jwks_uri: 'https://accounts.example/jwks' }, 'client');
  oidc.enableNonRepudiationChecks(config);
  const url = oidc.buildAuthorizationUrl(config, { redirect_uri: 'https://frame.example/callback', scope: 'openid', code_challenge: await oidc.calculatePKCECodeChallenge(verifier), code_challenge_method: 'S256', state: oidc.randomState(), nonce: oidc.randomNonce() });
  assert.equal(url.origin, 'https://accounts.example');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
});

test('Google configuration fails closed without breaking AuthConfig', () => {
  const names = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'FRAME_WEB_ORIGIN', 'FRAME_AUTH_COOKIE_MODE', 'NODE_ENV', 'DATABASE_URL'];
  const saved = Object.fromEntries(names.map((key) => [key, process.env[key]]));
  try {
    process.env.NODE_ENV = 'development'; delete process.env.GOOGLE_CLIENT_ID; delete process.env.GOOGLE_CLIENT_SECRET;
    process.env.FRAME_WEB_ORIGIN = 'http://localhost:3000'; process.env.FRAME_AUTH_COOKIE_MODE = 'local';
    const auth = new AuthConfig();
    assert.equal(new GoogleOAuthConfig(auth).status, 'disabled');
    process.env.GOOGLE_CLIENT_ID = 'client';
    assert.equal(new GoogleOAuthConfig(auth).status, 'misconfigured');
    process.env.GOOGLE_CLIENT_SECRET = 'secret';
    const config = new GoogleOAuthConfig(auth);
    assert.equal(config.status, 'available');
    assert.equal(config.callbackUri, 'http://localhost:3000/api/v1/auth/google/callback');
    process.env.NODE_ENV = 'production'; process.env.FRAME_WEB_ORIGIN = 'https://example.test'; process.env.FRAME_AUTH_COOKIE_MODE = 'secure'; process.env.DATABASE_URL = 'postgresql://localhost/test';
    assert.equal(new GoogleOAuthConfig(new AuthConfig()).callbackUri, 'https://example.test/api/v1/auth/google/callback');
    process.env.FRAME_WEB_ORIGIN = 'http://example.test'; assert.throws(() => new AuthConfig());
  } finally { for (const key of names) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; } }
});

test('cookie options are host-only and clearing matches issuance', () => {
  for (const secure of [true, false]) {
    const service = new OAuthTransactionService({}, { secure });
    let set; let cleared;
    const response = { cookie: (...args) => { set = args; }, clearCookie: (...args) => { cleared = args; } };
    service.setCookie(response, 'binding'); service.clearCookie(response);
    assert.equal(set[0], secure ? '__Host-frame_oauth' : 'frame_oauth');
    assert.deepEqual(set[2], { httpOnly: true, secure, sameSite: 'lax', path: '/', maxAge: 600000 });
    assert.deepEqual(cleared[1], { httpOnly: true, secure, sameSite: 'lax', path: '/' });
  }
});
