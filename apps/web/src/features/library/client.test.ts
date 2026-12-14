import { afterEach, expect, it, vi } from 'vitest';
import { libraryClient } from './client';

afterEach(() => vi.unstubAllGlobals());
const user = '11111111-1111-4111-8111-111111111111';
const membership = {
  tmdbMovieId: 77,
  inWatchlist: false,
  isFavorite: true,
  isWatched: false,
  viewedOn: null,
};
it('binds every private GET, PATCH and bulk POST to the captured expected identity', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ items: [membership] }))
    .mockResolvedValueOnce(
      Response.json({ items: [], page: 1, pageSize: 20, total: 0 }),
    )
    .mockResolvedValueOnce(Response.json(membership))
    .mockResolvedValueOnce(Response.json({ removedCount: 2 }));
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  await libraryClient.memberships([77], user, signal);
  await libraryClient.collection(
    { collection: 'favorites', page: '1', sort: 'updated' },
    user,
    signal,
  );
  await libraryClient.patch(77, { isFavorite: true }, user, signal);
  await libraryClient.remove(
    { collection: 'watchlist', scope: 'all' },
    user,
    signal,
  );
  for (const [, options] of fetcher.mock.calls) {
    expect(options).toMatchObject({
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal,
      headers: { 'X-Frame-Expected-User-Id': user },
    });
  }
  expect(fetcher.mock.calls[2][1].body).toBe(
    JSON.stringify({ isFavorite: true }),
  );
  expect(fetcher.mock.calls[3]).toEqual([
    '/api/v1/me/library/remove',
    expect.objectContaining({
      method: 'POST',
      headers: {
        'X-Frame-Expected-User-Id': user,
        'Content-Type': 'application/json',
        'X-Frame-Client': 'web',
      },
      body: JSON.stringify({ collection: 'watchlist', scope: 'all' }),
    }),
  ]);
});
it('preserves identity failures and metadata-query errors for consumers', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: 'UNAUTHENTICATED',
            message: 'Unauthorized',
            requestId: 'req_11111111-1111-4111-8111-111111111111',
          },
        },
        { status: 401 },
      ),
    )
    .mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: 'CATALOG_UNAVAILABLE',
            message: 'Service Unavailable',
            requestId: 'req_11111111-1111-4111-8111-111111111111',
          },
        },
        { status: 503 },
      ),
    );
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  await expect(
    libraryClient.patch(77, { isFavorite: true }, user, signal),
  ).rejects.toMatchObject({ kind: 'unauthenticated' });
  await expect(
    libraryClient.collection(
      { collection: 'favorites', page: '1', sort: 'title' },
      user,
      signal,
    ),
  ).rejects.toMatchObject({ kind: 'unavailable', code: 'CATALOG_UNAVAILABLE' });
});
it('rejects malformed success bodies and treats uncertain PATCH results as ambiguous', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(Response.json({ items: [] })),
  );
  const signal = new AbortController().signal;
  await expect(
    libraryClient.memberships([77], user, signal),
  ).rejects.toMatchObject({ kind: 'unavailable' });
  await expect(
    libraryClient.patch(77, { isFavorite: true }, user, signal),
  ).rejects.toMatchObject({ kind: 'ambiguous' });
  await expect(
    libraryClient.remove(
      { collection: 'favorites', scope: 'all' },
      user,
      signal,
    ),
  ).rejects.toMatchObject({ kind: 'ambiguous' });
});
it('validates bulk selection bounds before dispatch and never retries an uncertain removal', async () => {
  const fetcher = vi.fn().mockRejectedValue(new TypeError('connection lost'));
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  await expect(
    libraryClient.remove(
      { collection: 'watchlist', scope: 'selected', movieIds: [] },
      user,
      signal,
    ),
  ).rejects.toMatchObject({ kind: 'validation' });
  expect(fetcher).not.toHaveBeenCalled();
  await expect(
    libraryClient.remove(
      { collection: 'watchlist', scope: 'all' },
      user,
      signal,
    ),
  ).rejects.toMatchObject({ kind: 'ambiguous' });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
