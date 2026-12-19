const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkOpenApi } = require('../scripts/openapi.cjs');
const {
  updateGenrePreferencesRequestSchema: request,
  genrePreferencesResponseSchema: response,
  userContracts,
} = require('@frame/contracts');

test('genre preferences enforce strict bounded unique IDs and canonical responses', () => {
  for (const genreIds of [[], [878], [878, 18, 28]])
    assert.deepEqual(request.parse({ genreIds }), { genreIds });
  for (const genreIds of [
    [18, 18],
    [1, 2, 3, 4],
    [0],
    [-1],
    [1.5],
    ['18'],
    [2147483648],
    null,
  ])
    assert.equal(request.safeParse({ genreIds }).success, false);
  assert.equal(request.safeParse({}).success, false);
  assert.equal(
    request.safeParse({ genreIds: [], userId: 'other' }).success,
    false,
  );
  assert.equal(response.safeParse({ genreIds: [878, 18] }).success, false);
  assert.deepEqual(response.parse({ genreIds: [18, 878] }), {
    genreIds: [18, 878],
  });
});

test('genre preference OpenAPI describes authenticated private GET and PUT', async () => {
  const doc = await checkOpenApi();
  for (const contract of [
    userContracts.getGenrePreferences,
    userContracts.updateGenrePreferences,
  ]) {
    const operation = doc.paths[contract.path][contract.method];
    assert.equal(operation.operationId, contract.operationId);
    assert.deepEqual(operation.security, [{ SessionCookie: [] }]);
    assert.ok(
      operation.parameters.some(
        (p) =>
          p.name.toLowerCase() === 'x-frame-expected-user-id' && p.required,
      ),
    );
    for (const value of Object.values(operation.responses))
      assert.equal(
        value.headers['Cache-Control'].schema.const,
        'private, no-store',
      );
  }
});
