import { afterEach, expect, it, vi } from 'vitest';
import { emailClient } from './email-client';

const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'test@example.com',
  displayName: 'Test',
  avatarUrl: null,
  authentication: { providers: ['password'], canChangePassword: true },
};
afterEach(() => vi.unstubAllGlobals());
it('accepts only the explicit verification response contract and sends credentials same-origin', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue(Response.json({ status: 'registered', user }));
  vi.stubGlobal('fetch', fetch);
  expect(
    await emailClient.consume('verify', 'a'.repeat(43), 'new owner password'),
  ).toEqual({ status: 'registered', user });
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/auth/email/verify',
    expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
    }),
  );
});
it('keeps ordinary verification and password recovery distinct from authenticated registration', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ status: 'verified' }))
      .mockResolvedValueOnce(new Response(null, { status: 204 })),
  );
  expect(
    await emailClient.consume('verify', 'a'.repeat(43), 'new owner password'),
  ).toEqual({ status: 'verified' });
  expect(
    await emailClient.consume('reset', 'a'.repeat(43), 'new owner password'),
  ).toBeUndefined();
});
it.each([
  new Response(null, { status: 204 }),
  Response.json({ status: 'registered' }),
  Response.json({ status: 'registered', user, token: 'private' }),
  Response.json({}, { status: 500 }),
])(
  'does not claim authenticated verification on an invalid or failed response',
  async (response) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
    await expect(
      emailClient.consume('verify', 'a'.repeat(43), 'new owner password'),
    ).rejects.toThrow();
  },
);
