import { expect, it } from 'vitest';
import { authOriginRedirects } from './auth-origin-redirects';

it('redirects noncanonical auth entry to the configured origin before rendering or rewrite', () => {
  const rules = authOriginRedirects('http://127.0.0.1:3000', 'development');
  expect(rules.find((r) => r.source === '/login')?.destination).toBe(
    'http://127.0.0.1:3000/login',
  );
  expect(
    rules.every((r) => r.statusCode === 303 && r.missing?.[0].key === 'host'),
  ).toBe(true);
  expect(rules[0].missing?.[0].value).toBe('127\\.0\\.0\\.1:3000');
  expect(rules[0].destination).toBe('http://127.0.0.1:3000/register');
  expect(rules[1].destination).toBe('http://127.0.0.1:3000/login');
  for (const route of ['/check-email', '/verify-email']) {
    expect(rules.find((rule) => rule.source === route)?.destination).toBe(
      `http://127.0.0.1:3000${route}`,
    );
  }
});
it.each([
  'http://example.com',
  'https://example.com/path',
  'https://user:secret@example.com',
  'https://example.com/',
])('rejects invalid production origin %s', (origin) => {
  expect(() => authOriginRedirects(origin, 'production')).toThrow();
});
