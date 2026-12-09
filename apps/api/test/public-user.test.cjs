const { test } = require('node:test');
const assert = require('node:assert/strict');
const { projectPublicUser, publicUserSelect } = require('../dist/common/public-user');
const { publicUserSchema } = require('@frame/contracts');

test('safe projection derives ordered capabilities from stored credentials and relationships', () => {
  const base = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'person@example.com',
    displayName: 'Person',
    deletedAt: null,
    passwordHash: null,
    identities: [],
    tokenHash: 'private-session',
    subject: 'private-subject',
  };
  for (const [
    passwordHash,
    identities,
    deletedAt,
    providers,
    canChangePassword,
  ] of [
    ['private-hash', [], null, ['password'], true],
    [null, [{ provider: 'google' }], null, ['google'], false],
    [
      'private-hash',
      [{ provider: 'google' }, { provider: 'google' }, { provider: 'unknown' }],
      null,
      ['password', 'google'],
      true,
    ],
    [
      'private-hash',
      [{ provider: 'google' }],
      new Date(),
      ['password', 'google'],
      false,
    ],
    [null, [], null, [], false],
  ]) {
    const input = { ...base, passwordHash, identities, deletedAt };
    const output = projectPublicUser(input);
    assert.deepEqual(output, {
      id: base.id,
      email: base.email,
      displayName: base.displayName,
      avatarUrl: null,
      authentication: { providers, canChangePassword },
    });
    assert.deepEqual(publicUserSchema.parse(output), output);
    assert.doesNotMatch(
      JSON.stringify(output),
      /private-|passwordHash|tokenHash|subject|deletedAt/,
    );
    assert.equal(input.identities, identities);
  }
  assert.deepEqual(publicUserSelect.identities, { select: { provider: true, avatarUrl: true } });
  assert.equal('sessions' in publicUserSelect, false);
});

test('safe projection exposes only a valid Google avatar and ignores other provider metadata', () => {
  const base = { id: '11111111-1111-4111-8111-111111111111', email: 'a@example.com', displayName: 'A', passwordHash: null, deletedAt: null };
  const avatarUrl = 'https://lh3.googleusercontent.com/a-/opaque=s96-c';
  for (const stored of [avatarUrl, null, undefined, 'https://evil.example/a']) {
    const output = projectPublicUser({ ...base, identities: [{ provider: 'google', avatarUrl: stored, subject: 'private' }] });
    assert.equal(output.avatarUrl, stored === avatarUrl ? avatarUrl : null);
    assert.deepEqual(publicUserSchema.parse(output), output);
    assert.equal('subject' in output, false);
  }
  assert.equal(projectPublicUser({ ...base, identities: [{ provider: 'other', avatarUrl }] }).avatarUrl, null);
});
