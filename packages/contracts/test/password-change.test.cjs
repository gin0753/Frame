const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkOpenApi } = require('../scripts/openapi.cjs');
const {
  changePasswordRequestSchema,
  loginRequestSchema,
  emailActionRequestSchema,
  userContracts,
  apiErrorSchema,
} = require('@frame/contracts');

test('password change reuses credential bounds without changing bytes or accepting extra fields', () => {
  assert.equal(
    changePasswordRequestSchema.shape.currentPassword,
    loginRequestSchema.shape.password,
  );
  assert.equal(
    changePasswordRequestSchema.shape.newPassword,
    emailActionRequestSchema.shape.password,
  );
  const input = { currentPassword: ' x ', newPassword: '  new password  ' };
  assert.deepEqual(changePasswordRequestSchema.parse(input), input);
  for (const patch of [
    { currentPassword: '' },
    { newPassword: 'short' },
    { newPassword: 'x'.repeat(129) },
    { newPassword: '\ud800'.repeat(12) },
    { sessionId: 'private' },
    { userId: 'victim' },
    { confirmation: input.newPassword },
  ])
    assert.equal(
      changePasswordRequestSchema.safeParse({ ...input, ...patch }).success,
      false,
    );
});

test('password OpenAPI documents committed 204, recoverable errors, security and private responses', async () => {
  const doc = await checkOpenApi();
  const contract = userContracts.changePassword;
  const route = doc.paths[contract.path][contract.method];
  assert.equal(contract.successStatus, 204);
  assert.deepEqual(route.security, [{ SessionCookie: [] }]);
  const schema = route.requestBody.content['application/json'].schema;
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.required, ['currentPassword', 'newPassword']);
  assert.equal(route.responses[204].content, undefined);
  for (const response of Object.values(route.responses))
    assert.equal(
      response.headers['Cache-Control'].schema.const,
      'private, no-store',
    );
  for (const code of ['INVALID_CURRENT_PASSWORD', 'PASSWORD_UNCHANGED']) {
    assert.equal(
      apiErrorSchema.shape.error.shape.code.safeParse(code).success,
      true,
    );
    assert.ok(route.responses[400].description.includes(code));
  }
});
