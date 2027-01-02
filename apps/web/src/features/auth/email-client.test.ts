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
it('keeps verification resend and password recovery endpoints independent', async () => {
  const fetch = vi
    .fn()
    .mockImplementation(async () =>
      Response.json({ status: 'accepted' }, { status: 202 }),
    );
  vi.stubGlobal('fetch', fetch);
  await emailClient.send(
    'resend',
    'pending@example.test',
    undefined,
    '/for-you',
  );
  await emailClient.send('forgot', 'password@example.test');
  expect(fetch).toHaveBeenNthCalledWith(
    1,
    '/api/v1/auth/email/resend',
    expect.objectContaining({
      body: JSON.stringify({ email: 'pending@example.test', next: '/for-you' }),
    }),
  );
  expect(fetch).toHaveBeenNthCalledWith(
    2,
    '/api/v1/auth/password/forgot',
    expect.objectContaining({
      body: JSON.stringify({ email: 'password@example.test' }),
    }),
  );
});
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
