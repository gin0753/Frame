const { generateOpenApi } = require('../scripts/openapi.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  emailActionRequestSchema,
  emailAddressRequestSchema,
  registrationResponseSchema,
  apiErrorSchema,
  emailContracts,
} = require('@frame/contracts');

test('email action contracts keep normalization, strict bodies and existing password bounds', () => {
  assert.equal(
    emailAddressRequestSchema.parse({ email: ' READER@example.test ' }).email,
    'reader@example.test',
  );
  for (const token of ['', 'a'.repeat(42), 'a'.repeat(44), '<script>'])
    assert.equal(
      emailActionRequestSchema.safeParse({
        token,
        password: 'synthetic password',
      }).success,
      false,
    );
  assert.ok(
    emailActionRequestSchema.safeParse({
      token: 'a'.repeat(43),
      password: 'synthetic password',
    }).success,
  );
  assert.equal(
    emailActionRequestSchema.safeParse({
      token: 'a'.repeat(43),
      password: 'short',
    }).success,
    false,
  );
  assert.equal(
    emailActionRequestSchema.safeParse({
      token: 'a'.repeat(43),
      password: 'synthetic password',
      userId: 'forbidden',
    }).success,
    false,
  );
  assert.deepEqual(
    registrationResponseSchema.parse({ status: 'verification_pending' }),
    { status: 'verification_pending' },
  );
});
test('OpenAPI contains every email endpoint, pending-only registration outcome and no GET mutation', () => {
  const doc = generateOpenApi();
  assert.match(
    doc.paths['/api/v1/auth/register'].post.responses[409].description,
    /EMAIL_ALREADY_REGISTERED/,
  );
  assert.equal(
    apiErrorSchema.safeParse({
      error: {
        code: 'EMAIL_ALREADY_REGISTERED',
        message: 'Conflict',
        requestId: 'req_11111111-1111-4111-8111-111111111111',
      },
    }).success,
    true,
  );
  for (const contract of Object.values(emailContracts)) {
    const route = doc.paths[contract.path][contract.method];
    assert.ok(route.responses[contract.successStatus]);
    assert.equal(route.operationId, contract.operationId);
  }
  for (const path of [
    '/api/v1/auth/email/verify',
    '/api/v1/auth/password/reset',
  ])
    assert.equal(doc.paths[path].get, undefined);
  assert.deepEqual(
    doc.paths['/api/v1/auth/register'].post.responses[201].content[
      'application/json'
    ].schema.required,
    ['status'],
  );
  assert.equal(
    registrationResponseSchema.safeParse({ user: {} }).success,
    false,
  );
});

test('verification explicitly distinguishes authenticated registration from ordinary verification and recovery', () => {
  const { emailVerificationResponseSchema } = require('@frame/contracts');
  const user = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'test@example.com',
    displayName: 'Test',
    avatarUrl: null,
    authentication: { providers: ['password'], canChangePassword: true },
  };
  assert.deepEqual(
    emailVerificationResponseSchema.parse({ status: 'registered', user }),
    { status: 'registered', user },
  );
  assert.deepEqual(
    emailVerificationResponseSchema.parse({ status: 'verified' }),
    { status: 'verified' },
  );
  for (const value of [
    { status: 'registered' },
    { status: 'verified', user },
    { status: 'registered', user, token: 'secret' },
  ])
    assert.equal(
      emailVerificationResponseSchema.safeParse(value).success,
      false,
    );
  const doc = generateOpenApi();
  const verify = doc.paths['/api/v1/auth/email/verify'].post;
  assert.ok(verify.responses[200].content['application/json']);
  assert.ok(verify.responses[200].headers['Set-Cookie']);
  assert.equal(verify.responses[204], undefined);
  assert.equal(
    doc.paths['/api/v1/auth/password/reset'].post.responses[204].headers[
      'Set-Cookie'
    ],
    undefined,
  );
});
