import { expect, it } from 'vitest';
import { authReturnDestination } from './return-destination';

it.each([
  '/movies/550',
  '/discover?genreId=18&sort=rated',
  '/search?q=Fight+Club&page=2',
  '/search',
  '/for-you',
  '/discover',
])('retains the validated browsing destination %s', (destination) => {
  expect(
    authReturnDestination(`?next=${encodeURIComponent(destination)}`),
  ).toBe(destination);
});
it.each([
  '/movies/0',
  '/movies/9999999999999999',
  '/movies/550?token=secret',
  '/profile',
  '/for-you?token=secret',
  '/for-you?limit=12',
  '/discover?unknown=bad',
  '/search?q=a&q=b',
])('rejects an unsupported browsing destination %s', (destination) => {
  expect(
    authReturnDestination(`?next=${encodeURIComponent(destination)}`),
  ).toBe('/');
});

it('preserves validated Library query state without accepting external or invalid destinations', () => {
  const destination = '/library?collection=watched&page=2&sort=viewed';
  expect(
    authReturnDestination(`?next=${encodeURIComponent(destination)}`),
  ).toBe(destination);
  for (const value of [
    'https://evil.example',
    '//evil.example',
    '/library\\evil',
    '/library#token=private',
    '/library?collection=other',
    '/library?collection=watched&page=1&page=2',
    '/library?unknown=bad',
    '/library/../login',
  ])
    expect(authReturnDestination(`?next=${encodeURIComponent(value)}`)).toBe(
      '/',
    );
  expect(authReturnDestination('?next=/library&next=//evil.example')).toBe('/');
});
it('preserves valid Ratings navigation and rejects collection filters in Journal', () => {
  const destination = '/library?view=ratings&page=2&sort=score';
  expect(
    authReturnDestination(`?next=${encodeURIComponent(destination)}`),
  ).toBe(destination);
  for (const value of [
    '/library?view=ratings&sort=title',
    '/library?view=ratings&collection=watched',
    '/library?view=ratings&page=2&page=3',
  ])
    expect(authReturnDestination(`?next=${encodeURIComponent(value)}`)).toBe(
      '/',
    );
});
