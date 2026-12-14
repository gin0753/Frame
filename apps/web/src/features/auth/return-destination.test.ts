import { expect, it } from 'vitest';
import { libraryReturnDestination } from './return-destination';

it('preserves validated Library query state without accepting external or invalid destinations', () => {
  const destination = '/library?collection=watched&page=2&sort=viewed';
  expect(
    libraryReturnDestination(`?next=${encodeURIComponent(destination)}`),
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
    expect(libraryReturnDestination(`?next=${encodeURIComponent(value)}`)).toBe(
      '/',
    );
  expect(libraryReturnDestination('?next=/library&next=//evil.example')).toBe(
    '/',
  );
});
