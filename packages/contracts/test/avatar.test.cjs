const { test } = require('node:test');
const assert = require('node:assert/strict');
const { generateOpenApi } = require('../scripts/openapi.cjs');
const { googleAvatarUrlSchema, publicUserSchema } = require('@frame/contracts');

test('provider avatar URL policy uses exact HTTPS authorities and preserves opaque path/query', () => {
  for (const value of [
    'https://lh3.googleusercontent.com/a-/opaque=s96-c',
    'https://lh4.googleusercontent.com/opaque=s100-c',
    'https://lh3.googleusercontent.com:443/a/opaque?sz=96&x=%2F',
  ])
    assert.equal(googleAvatarUrlSchema.parse(value), value);
  for (const value of [
    undefined,
    null,
    {},
    123,
    '',
    '/avatar',
    '//lh3.googleusercontent.com/a',
    'http://lh3.googleusercontent.com/a',
    'data:image/png;base64,abc',
    'https://lh5.googleusercontent.com/a',
    'https://googleusercontent.com/a',
    'https://lh3.googleusercontent.com.evil.example/a',
    'https://evil.example/lh3.googleusercontent.com/a',
    'https://lh3.googleusercontent.com@evil.example/a',
    'https://evil@lh3.googleusercontent.com/a',
    'https://@lh3.googleusercontent.com/a',
    'https://lh3.googleusercontent.com:444/a',
    'https://lh3.googleusercontent.com./a',
    'https://lh3.googleusercontent.com/a#fragment',
    'https://lh3.googleusercontent.com/a#',
    ' https://lh3.googleusercontent.com/a',
    'https://lh3.googleusercontent.com/a\n',
    'https://lh3.googleusercontent.com\\@evil.example/a',
    'https://lh3.googleusercontent.com/a%zz',
    `https://lh3.googleusercontent.com/${'a'.repeat(2048)}`,
  ])
    assert.equal(
      googleAvatarUrlSchema.safeParse(value).success,
      false,
      String(value),
    );
});

test('canonical avatar is required, nullable, restricted and present in OpenAPI', () => {
  const base = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'a@example.com',
    displayName: 'A',
    authentication: { providers: ['google'], canChangePassword: false },
  };
  assert.equal(publicUserSchema.safeParse(base).success, false);
  assert.equal(
    publicUserSchema.parse({ ...base, avatarUrl: null }).avatarUrl,
    null,
  );
  assert.equal(
    publicUserSchema.safeParse({ ...base, avatarUrl: 'https://evil.example/a' })
      .success,
    false,
  );
  const user =
    generateOpenApi().components.schemas.AuthResponse.properties.user;
  assert.ok(user.required.includes('avatarUrl'));
});
