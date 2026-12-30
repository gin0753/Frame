const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validatedAuthDestination } = require('../dist');

test('authentication destinations retain only validated FRAME browsing state', () => {
  for (const value of [
    '/',
    '/for-you',
    '/movies/550',
    '/discover?genreId=18&sort=rated',
    '/search?q=Fight+Club&page=2',
    '/library?collection=watched&page=2&sort=viewed',
    '/library?view=ratings&page=2&sort=score',
    '/library?view=reviews&page=2',
  ])
    assert.equal(validatedAuthDestination(value), value);
  for (const value of [
    undefined,
    null,
    '',
    'https://evil.example',
    '//evil.example',
    '//frame.invalid/for-you',
    '/\\evil.example',
    '/login',
    '/profile',
    '/api/v1/auth/logout',
    '/for-you#token=secret',
    '/for-you?token=secret',
    '/search?q=a&q=b',
    '/library?view=reviews&collection=favorites',
    '/movies/0',
    '/movies/550?token=secret',
    '/discover?unknown=bad',
    '/search?q=' + 'a'.repeat(2048),
    '/search\r\nLocation:https://evil.example',
  ])
    assert.equal(validatedAuthDestination(value), null, String(value));
});
