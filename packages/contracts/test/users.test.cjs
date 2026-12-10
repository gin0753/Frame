const { test } = require('node:test');
const assert = require('node:assert/strict');
// Extend Zod before loading contract schemas, matching the existing generator workflow.
const { checkOpenApi } = require('../scripts/openapi.cjs');
const {
  updateProfileRequestSchema,
  displayNameSchema,
  authResponseSchema,
  userContracts,
} = require('@frame/contracts');

test('profile contract reuses shared name validation and rejects mass assignment', () => {
  assert.equal(updateProfileRequestSchema.shape.displayName, displayNameSchema);
  assert.deepEqual(
    updateProfileRequestSchema.parse({ displayName: '  Film  Fan  ' }),
    { displayName: 'Film  Fan' },
  );
  for (const name of ['', '  ', 'a'.repeat(101), '\u{1f600}'.repeat(101), null])
    assert.equal(
      updateProfileRequestSchema.safeParse({ displayName: name }).success,
      false,
    );
  assert.equal(
    updateProfileRequestSchema.parse({ displayName: '\u{1f600}'.repeat(100) })
      .displayName,
    '\u{1f600}'.repeat(100),
  );
  assert.equal(updateProfileRequestSchema.safeParse({}).success, false);
  for (const key of [
    'userId',
    'id',
    'email',
    'password',
    'passwordHash',
    'providers',
    'authentication',
    'role',
    'deletedAt',
    'eligible',
  ])
    assert.equal(
      updateProfileRequestSchema.safeParse({
        displayName: 'Fan',
        [key]: 'untrusted',
      }).success,
      false,
    );
  assert.equal(userContracts.updateProfile.response, authResponseSchema);
});

test('profile OpenAPI agrees with route, strict request, canonical response and private errors', async () => {
  const doc = await checkOpenApi();
  const contract = userContracts.updateProfile;
  assert.equal(contract.method, 'patch');
  assert.equal(contract.path, '/api/v1/me');
  const route = doc.paths[contract.path][contract.method];
  assert.equal(route.operationId, contract.operationId);
  assert.deepEqual(route.security, [{ SessionCookie: [] }]);
  const request = route.requestBody.content['application/json'].schema;
  assert.equal(request.additionalProperties, false);
  assert.deepEqual(request.required, ['displayName']);
  assert.equal(request.properties.displayName.maxLength, 100);
  assert.deepEqual(Object.keys(route.responses), [
    '200',
    '400',
    '401',
    '403',
    '429',
    '500',
    '503',
  ]);
  for (const response of Object.values(route.responses))
    assert.equal(
      response.headers['Cache-Control'].schema.const,
      'private, no-store',
    );
  assert.equal(
    route.responses[200].content['application/json'].schema.$ref,
    '#/components/schemas/AuthResponse',
  );
  assert.ok(doc.paths['/api/v1/me/password'].post);
  for (const operation of [route, doc.paths['/api/v1/me/password'].post]) {
    const header = operation.parameters.find(p => p.name === 'X-Frame-User');
    assert.equal(header.in, 'header');
    assert.equal(header.required, false);
    assert.equal(header.schema.format, 'uuid');
  }
});
