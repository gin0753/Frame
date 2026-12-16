import { afterEach, describe, expect, it, vi } from 'vitest';
import { authClient, AuthError } from './client';

const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'a@example.com',
  displayName: 'A',
  avatarUrl: null,
  authentication: { providers: ['password' as const], canChangePassword: true },
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it('binds profile/password intent to the displayed user without using that header as authentication', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ user }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
  await authClient.updateProfile({ displayName: 'A' }, undefined, user.id);
  await authClient.changePassword(
    { currentPassword: 'old password', newPassword: 'new password value' },
    undefined,
    user.id,
  );
  for (const [, options] of fetchMock.mock.calls) {
    expect(options.headers['X-Frame-User']).toBe(user.id);
    expect(options.credentials).toBe('same-origin');
  }
});

describe('browser auth transport', () => {
  it('preserves the typed verified-email conflict without treating it as pending registration', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          {
            error: {
              code: 'EMAIL_ALREADY_REGISTERED',
              message: 'Conflict',
              requestId: 'req_11111111-1111-4111-8111-111111111111',
            },
          },
          { status: 409 },
        ),
      ),
    );
    await expect(
      authClient.register({ email: 'a@example.com', displayName: 'A' }),
    ).rejects.toMatchObject({
      kind: 'conflict',
      code: 'EMAIL_ALREADY_REGISTERED',
    });
  });
  it('uses relative same-origin requests, normalized contracts, and no token storage', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ user }))
      .mockResolvedValueOnce(
        Response.json({ status: 'verification_pending' }, { status: 201 }),
      )
      .mockResolvedValueOnce(Response.json({ user }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(
      await authClient.login({ email: ' A@EXAMPLE.COM ', password: ' pass ' }),
    ).toEqual({ user });
    await expect(
      authClient.register({ email: 'a@example.com', displayName: ' A ' }),
    ).rejects.toMatchObject({ kind: 'verification-pending' });
    expect(await authClient.me()).toEqual({ user });
    await authClient.logout();
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
      '/api/v1/auth/login',
      '/api/v1/auth/register',
      '/api/v1/me',
      '/api/v1/auth/logout',
    ]);
    for (const [, options] of fetchMock.mock.calls) {
      expect(options.credentials).toBe('same-origin');
      expect(options.cache).toBe('no-store');
      expect(options.redirect).toBe('error');
      if (options.method === 'POST')
        expect(options.headers).toEqual({
          'Content-Type': 'application/json',
          'X-Frame-Client': 'web',
        });
    }
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      email: 'a@example.com',
      password: ' pass ',
    });
    expect(JSON.parse(fetchMock.mock.calls[3][1].body)).toEqual({});
    expect(JSON.stringify(user)).not.toMatch(/token|passwordHash|subject/i);
  });
  it.each([
    [401, 'unauthenticated'],
    [409, 'conflict'],
    [429, 'rate-limited'],
    [500, 'server'],
    [503, 'unavailable'],
  ])('maps %s without leaking server data', async (status, kind) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('secret', { status })),
    );
    try {
      await authClient.me();
      throw new Error('expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(AuthError);
      expect((error as AuthError).kind).toBe(kind);
      expect(JSON.stringify(error)).not.toContain('secret');
    }
  });
  it('retains client field issues and rejects invalid responses and network errors', async () => {
    await expect(
      authClient.login({ email: 'invalid', password: '' }),
    ).rejects.toMatchObject({
      kind: 'validation',
      validation: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: ['email'] }),
        ]),
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(Response.json({ user, token: 'secret' })),
    );
    await expect(authClient.me()).rejects.toMatchObject({ kind: 'server' });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('secret')));
    await expect(authClient.me()).rejects.toMatchObject({
      kind: 'unavailable',
      message: 'Authentication request failed.',
    });
  });
});

it('uses strict profile PATCH and password POST, preserving bytes and requiring 204', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ user: { ...user, displayName: 'Confirmed' } }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json({}));
  vi.stubGlobal('fetch', fetchMock);
  expect(
    (await authClient.updateProfile({ displayName: ' Draft ' })).user
      .displayName,
  ).toBe('Confirmed');
  expect(fetchMock.mock.calls[0][1].method).toBe('PATCH');
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
    displayName: 'Draft',
  });
  await authClient.changePassword({
    currentPassword: ' old ',
    newPassword: ' new password value ',
  });
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
    currentPassword: ' old ',
    newPassword: ' new password value ',
  });
  await expect(
    authClient.changePassword({
      currentPassword: 'old',
      newPassword: 'new password value',
    }),
  ).rejects.toMatchObject({ kind: 'server' });
});
it('retains sanitized recoverable password codes without exposing response details', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      Response.json(
        {
          error: {
            code: 'INVALID_CURRENT_PASSWORD',
            message: 'Bad Request',
            requestId: 'req_11111111-1111-4111-8111-111111111111',
          },
        },
        { status: 400 },
      ),
    ),
  );
  await expect(
    authClient.changePassword({
      currentPassword: 'old',
      newPassword: 'new password value',
    }),
  ).rejects.toMatchObject({
    kind: 'validation',
    code: 'INVALID_CURRENT_PASSWORD',
  });
});
