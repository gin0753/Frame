import { afterEach, expect, it, vi } from 'vitest';
import { ratingsClient } from './client';
afterEach(() => vi.unstubAllGlobals());
it('uses owner preconditions and mutation transport for score removal', async () => {
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ deleted: true }));
  vi.stubGlobal('fetch', fetchMock);
  await expect(
    ratingsClient.save(7, null, 'owner', new AbortController().signal),
  ).resolves.toBeNull();
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/v1/me/ratings/7',
    expect.objectContaining({
      method: 'DELETE',
      headers: expect.objectContaining({
        'X-Frame-Expected-User-Id': 'owner',
        'X-Frame-Client': 'web',
        'Content-Type': 'application/json',
      }),
      body: '{}',
    }),
  );
});
it('distinguishes expired sessions and rejects invalid movie IDs', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValue(new Response(null, { status: 401 }));
  vi.stubGlobal('fetch', fetchMock);
  await expect(
    ratingsClient.movie(7, 'owner', new AbortController().signal),
  ).rejects.toMatchObject({ kind: 'unauthenticated' });
  await expect(
    ratingsClient.movie(0, 'owner', new AbortController().signal),
  ).rejects.toMatchObject({ kind: 'validation' });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
