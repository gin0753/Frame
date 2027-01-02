const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  registerRequestSchema,
  registrationReferenceSchema,
  registrationCompletionSchema,
  registrationStatusSchema,
  registrationCompletedSchema,
} = require('@frame/contracts');
test('registration continuation contracts reject unsafe destinations, credential messages and extra authority fields', () => {
  const input = { email: 'reader@example.test', displayName: 'Reader' };
  for (const next of [
    '/library?collection=watched',
    '/movies/27205',
    '/for-you',
  ])
    assert.equal(
      registerRequestSchema.safeParse({ ...input, next }).success,
      true,
    );
  for (const next of [
    'https://evil.invalid',
    '//evil.invalid',
    '/login',
    '/api/v1/me',
    '/library#token=private',
  ])
    assert.equal(
      registerRequestSchema.safeParse({ ...input, next }).success,
      false,
    );
  const transaction = '11111111-1111-4111-8111-111111111111';
  assert.equal(
    registrationReferenceSchema.safeParse({ transaction, verified: true })
      .success,
    false,
  );
  assert.equal(
    registrationReferenceSchema.safeParse({
      transaction,
      token: 'a'.repeat(43),
    }).success,
    false,
  );
  assert.equal(
    registrationCompletionSchema.safeParse({ transaction, password: 'short' })
      .success,
    false,
  );
  assert.equal(
    registrationCompletionSchema.safeParse({
      transaction,
      password: 'valid disposable password',
      userId: transaction,
    }).success,
    false,
  );
  assert.equal(
    registrationStatusSchema.safeParse({
      transaction,
      status: 'verified',
      next: '//evil.invalid',
    }).success,
    false,
  );
  assert.equal(
    registrationCompletedSchema.safeParse({ next: '/' }).success,
    false,
  );
});
