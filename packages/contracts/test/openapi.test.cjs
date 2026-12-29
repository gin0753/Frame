const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkOpenApi, generateOpenApi } = require('../scripts/openapi.cjs');

test('OpenAPI validates, is deterministic and identifies auth routes', async () => {
  const document = await checkOpenApi();
  assert.deepEqual(document, generateOpenApi());
  assert.equal(document.openapi, '3.1.0');
  assert.deepEqual(Object.keys(document.paths), [
    '/api/v1/health',
    '/api/v1/ready',
    '/api/v1/movies/discover',
    '/api/v1/movies/search',
    '/api/v1/movies/trending',
    '/api/v1/movies/popular',
    '/api/v1/genres',
    '/api/v1/movies/{tmdbMovieId}',
    '/api/v1/me/library/remove',
    '/api/v1/me/library',
    '/api/v1/me/library/memberships',
    '/api/v1/me/library/{tmdbMovieId}',
    '/api/v1/me/journal/{tmdbMovieId}',
    '/api/v1/me/ratings',
    '/api/v1/me/ratings/{tmdbMovieId}',
    '/api/v1/me/reviews',
    '/api/v1/me/reviews/{tmdbMovieId}',
    '/api/v1/auth/register',
    '/api/v1/auth/login',
    '/api/v1/auth/logout',
    '/api/v1/me',
    '/api/v1/auth/email/availability',
    '/api/v1/me/email',
    '/api/v1/auth/email/resend',
    '/api/v1/auth/password/forgot',
    '/api/v1/auth/email/verify',
    '/api/v1/auth/password/reset',
    '/api/v1/me/recommendations',
    '/api/v1/me/genre-preferences',
    '/api/v1/me/password',
    '/api/v1/me/deletion-challenge',
    '/api/v1/auth/google',
    '/api/v1/auth/google/callback',
    '/api/v1/auth/google/availability',
    '/api/v1/me/community-identity',
    '/api/v1/movies/{tmdbMovieId}/community/reviews',
    '/api/v1/community/reviews/{reviewId}',
    '/api/v1/community/reviews/{reviewId}/like',
    '/api/v1/community/reviews/{reviewId}/replies',
    '/api/v1/community/replies/{replyId}',
    '/api/v1/community/reports/{kind}/{targetId}',
    '/api/v1/community/moderation/access',
    '/api/v1/community/moderation/reports',
    '/api/v1/community/moderation/hidden',
    '/api/v1/community/moderation/history',
    '/api/v1/community/moderation/targets/{kind}/{targetId}',
    '/api/v1/community/moderation/reports/{reportId}/dismiss',
  ]);
  for (const [route, statuses, schema] of [
    ['/api/v1/health', ['200', '500'], 'HealthResponse'],
    ['/api/v1/ready', ['200', '500', '503'], 'ReadinessResponse'],
  ]) {
    assert.deepEqual(Object.keys(document.paths[route]), ['get']);
    const responses = document.paths[route].get.responses;
    assert.deepEqual(Object.keys(responses), statuses);
    assert.equal(
      responses[200].content['application/json'].schema.$ref,
      `#/components/schemas/${schema}`,
    );
    for (const response of Object.values(responses))
      assert.equal(response.headers['Cache-Control'].schema.const, 'no-store');
  }
  const schemas = document.components.schemas;
  for (const name of ['HealthResponse', 'ReadinessResponse']) {
    assert.deepEqual(schemas[name].required, ['status', 'service']);
    assert.equal(schemas[name].additionalProperties, false);
    assert.deepEqual(schemas[name].properties.service.enum, ['frame-api']);
  }
  assert.deepEqual(schemas.HealthResponse.properties.status.enum, ['ok']);
  assert.deepEqual(schemas.ReadinessResponse.properties.status.enum, ['ready']);
  assert.deepEqual(schemas.ApiError.required, ['error']);
  assert.deepEqual(schemas.ApiError.properties.error.required, [
    'code',
    'message',
    'requestId',
  ]);
  assert.equal(schemas.ApiError.properties.error.additionalProperties, false);
  assert.ok(document.components.responses.NotFound);
  for (const [path, method, success, errors] of [
    ['/api/v1/auth/register', 'post', 201, [400, 403, 409, 429, 503]],
    ['/api/v1/auth/login', 'post', 200, [400, 401, 403, 429, 503]],
    ['/api/v1/auth/logout', 'post', 204, [400, 403, 503]],
    ['/api/v1/me', 'get', 200, [401, 503]],
  ]) {
    const operation = document.paths[path][method];
    assert.match(operation.description, /X-Frame-Client/);
    assert.match(operation.description, /fresh independent sessions/);
    assert.match(operation.description, /without revoking prior sessions/);
    assert.match(operation.description, /fixed seven days/);
    for (const status of [success, ...errors, 500])
      assert.equal(
        operation.responses[status].headers['Cache-Control'].schema.const,
        'private, no-store',
      );
    if (success === 204)
      assert.equal(operation.responses[success].content, undefined);
    if (method === 'post') assert.ok(operation.requestBody.required);
  }
  assert.equal(
    document.paths['/api/v1/auth/login'].post.responses[409],
    undefined,
  );
  assert.ok(document.paths['/api/v1/auth/register'].post.responses[409]);
  assert.deepEqual(document.paths['/api/v1/me'].get.security, [
    { SessionCookie: [] },
  ]);
  assert.equal(document.components.securitySchemes.SessionCookie.in, 'cookie');
  assert.equal(document.servers, undefined); // No local origins or credentials.
  for (const path of ['/api/v1/auth/google', '/api/v1/auth/google/callback']) {
    assert.ok(document.paths[path].get.responses['303']);
    assert.equal(document.paths[path].get.responses['303'].content, undefined);
  }
  assert.ok(
    document.paths['/api/v1/auth/google/availability'].get.responses['200'],
  );
  assert.ok(
    !/passwordHash|DATABASE_URL|Prisma|postgresql:\/\//.test(
      JSON.stringify(document),
    ),
  );
});

test('auth OpenAPI exposes string bounds and notes runtime normalization differences', () => {
  const document = generateOpenApi();
  for (const [path, minimum] of [
    ['/api/v1/auth/register', null],
    ['/api/v1/auth/login', 1],
  ]) {
    const schema =
      document.paths[path].post.requestBody.content['application/json'].schema;
    assert.equal(schema.additionalProperties, false);
    assert.equal(schema.properties.email.format, 'email');
    assert.equal(schema.properties.email.maxLength, 254);
    assert.match(schema.properties.email.description, /normalization/);
    if (minimum === null) {
      assert.equal(schema.properties.password, undefined);
      assert.deepEqual(schema.required.slice().sort(), [
        'displayName',
        'email',
      ]);
      assert.equal(schema.properties.displayName.maxLength, 100);
      continue;
    }
    assert.equal(schema.properties.password.minLength, minimum);
    assert.equal(schema.properties.password.maxLength, 128);
    assert.match(schema.properties.password.description, /UTF-16.*code points/);
    if (minimum === 12)
      assert.equal(schema.properties.displayName.maxLength, 100);
  }
});

test('canonical identity OpenAPI requires authentication and documents only implemented routes', () => {
  const document = generateOpenApi();
  const user = document.components.schemas.AuthResponse.properties.user;
  assert.ok(user.required.includes('authentication'));
  assert.equal(user.properties.authentication.additionalProperties, false);
  assert.deepEqual(user.properties.authentication.required, [
    'providers',
    'canChangePassword',
  ]);
  assert.deepEqual(
    user.properties.authentication.properties.providers.items.enum,
    ['password', 'google'],
  );
  assert.ok(document.paths['/api/v1/me'].patch);
  assert.ok(document.paths['/api/v1/me/password'].post);
});
