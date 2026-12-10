const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  registerRequestSchema,
  loginRequestSchema,
  logoutRequestSchema,
  authResponseSchema,
} = require('@frame/contracts');
const register = {
  email: '  TEST@Example.COM  ',
  password: '  password 123  ',
  displayName: '  Film Fan  ',
};
test('registration normalizes identity but preserves password whitespace', () => {
  assert.deepEqual(registerRequestSchema.parse(register), {
    email: 'test@example.com',
    password: register.password,
    displayName: 'Film Fan',
  });
  for (const value of [
    { ...register, email: 'bad' },
    { ...register, email: `${'a'.repeat(250)}@a.co` },
    { ...register, password: 'a'.repeat(11) },
    { ...register, password: 'a'.repeat(129) },
    { ...register, password: '\ud800'.repeat(12) },
    { ...register, displayName: '  ' },
    { ...register, displayName: 'x'.repeat(101) },
    { ...register, extra: true },
  ])
    assert.equal(registerRequestSchema.safeParse(value).success, false);
  assert.equal(
    registerRequestSchema.safeParse({
      ...register,
      password: 'a'.repeat(12),
      displayName: 'x'.repeat(100),
    }).success,
    true,
  );
  assert.equal(
    registerRequestSchema.safeParse({ ...register, password: '😀'.repeat(64) })
      .success,
    true,
  );
});
test('login accepts short credentials while enforcing safe upper bounds', () => {
  assert.deepEqual(
    loginRequestSchema.parse({ email: ' X@EXAMPLE.COM ', password: ' x ' }),
    { email: 'x@example.com', password: ' x ' },
  );
  for (const password of ['', 'x'.repeat(129), '\ud800'])
    assert.equal(
      loginRequestSchema.safeParse({ email: 'x@example.com', password })
        .success,
      false,
    );
  assert.equal(logoutRequestSchema.safeParse({}).success, true);
  assert.equal(
    logoutRequestSchema.safeParse({ token: 'secret' }).success,
    false,
  );
});
test('public responses reject credential and session fields', () => {
  const user = {
    id: '12345678-1234-4123-8123-123456789abc',
    email: 'x@example.com',
    displayName: 'X',
    avatarUrl: null,
    authentication: { providers: ['password'], canChangePassword: true },
  };
  assert.deepEqual(authResponseSchema.parse({ user }), { user });
  for (const field of ['passwordHash', 'tokenHash', 'token'])
    assert.equal(
      authResponseSchema.safeParse({ user: { ...user, [field]: 'secret' } })
        .success,
      false,
    );
});

test('runtime counts UTF-16 units, preserves bytes and rejects lone surrogates', () => {
  for (const [password, valid] of [
    ['😀'.repeat(5) + 'a', false],
    ['😀'.repeat(6), true],
    ['😀'.repeat(64), true],
    ['😀'.repeat(64) + 'a', false],
    ['\u0800'.repeat(128), true],
    ['a'.repeat(11) + '\ud800', false],
    ['a'.repeat(11) + '\udc00', false],
  ]) {
    const result = registerRequestSchema.safeParse({ ...register, password });
    assert.equal(result.success, valid);
    if (result.success) {
      assert.equal(result.data.password, password);
      assert.ok(Buffer.byteLength(password, 'utf8') <= 512);
    }
  }
  assert.equal(
    loginRequestSchema.safeParse({ email: 'x@example.com', password: '😀' })
      .success,
    true,
  );
  assert.equal(
    loginRequestSchema.safeParse({
      email: 'x@example.com',
      password: '😀',
      extra: true,
    }).success,
    false,
  );
});

test('canonical identity requires strict authentication with unique ordered providers', () => {
  const base = {
    id: '12345678-1234-4123-8123-123456789abc',
    email: 'x@example.com',
    displayName: 'X',
    avatarUrl: null,
  };
  for (const providers of [
    [],
    ['password'],
    ['google'],
    ['password', 'google'],
  ]) {
    const user = {
      ...base,
      authentication: {
        providers,
        canChangePassword: providers.includes('password'),
      },
    };
    assert.deepEqual(authResponseSchema.parse({ user }), { user });
  }
  for (const authentication of [
    undefined,
    {},
    { providers: ['google'], canChangePassword: false, subject: 'private' },
    { providers: ['google', 'password'], canChangePassword: true },
    { providers: ['google', 'google'], canChangePassword: false },
    { providers: ['other'], canChangePassword: false },
    { providers: ['password'], canChangePassword: 'true' },
  ])
    assert.equal(
      authResponseSchema.safeParse({ user: { ...base, authentication } })
        .success,
      false,
    );
  for (const field of [
    'passwordHash',
    'subject',
    'sessionId',
    'tokenHash',
    'identities',
  ])
    assert.equal(
      authResponseSchema.safeParse({
        user: {
          ...base,
          authentication: { providers: ['google'], canChangePassword: false },
          [field]: 'private',
        },
      }).success,
      false,
    );
});

test('shared display name preserves actual Zod code-point limits, whitespace and Unicode behavior', () => {
  const { displayNameSchema } = require('@frame/contracts');
  for (const name of [
    ' A  B ',
    '\u00e9',
    'e\u0301',
    '\u{1f600}'.repeat(50),
    '\u{1f600}'.repeat(51),
    '\u{1f600}'.repeat(100),
    'a\u0000b',
    '\ud800',
  ]) {
    assert.equal(displayNameSchema.parse(name), name.trim());
    assert.equal(
      registerRequestSchema.parse({ ...register, displayName: name })
        .displayName,
      displayNameSchema.parse(name),
    );
  }
  for (const name of ['', '  ', '\u{1f600}'.repeat(101), 'a'.repeat(101), null, 1])
    assert.equal(displayNameSchema.safeParse(name).success, false);
});

for (const [label, hundredCodePoints] of [
  ['ASCII', 'a'.repeat(100)],
  ['CJK', '\u7535'.repeat(100)],
  ['emoji', '\u{1f600}'.repeat(100)],
  ['mixed Unicode', 'A\u7535\u{1f600}e\u0301'.repeat(20)],
]) {
  test(`display name preserves exact 100/101-code-point boundaries for ${label}`, () => {
    const { displayNameSchema } = require('@frame/contracts');
    assert.equal(registerRequestSchema.shape.displayName, displayNameSchema);
    assert.equal(Array.from(hundredCodePoints).length, 100);
    for (const [name, expected] of [
      [hundredCodePoints, true],
      [`  ${hundredCodePoints}  `, true],
      [hundredCodePoints + 'a', false],
    ]) {
      const shared = displayNameSchema.safeParse(name);
      const registration = registerRequestSchema.safeParse({ ...register, displayName: name });
      assert.equal(shared.success, expected);
      assert.equal(registration.success, expected);
      if (expected) {
        assert.equal(shared.data, hundredCodePoints);
        assert.equal(registration.data.displayName, hundredCodePoints);
      }
    }
  });
}
