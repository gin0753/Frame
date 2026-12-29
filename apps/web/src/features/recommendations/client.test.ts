import { afterEach, expect, it, vi } from 'vitest';
import { recommendationsClient } from './client';
const userId = '11111111-1111-4111-8111-111111111111';
afterEach(() => vi.unstubAllGlobals());
it('canonicalizes exclusions, bounds input before transport and rejects repeated excluded response items', async () => {
  const fetcher = vi.fn().mockResolvedValue(
    Response.json({
      items: [],
      limit: 24,
      mode: 'generic',
      completeness: 'complete',
      nextSourcePage: 1,
    }),
  );
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  await recommendationsClient.recommendations(24, userId, signal, [12, 1]);
  expect(fetcher.mock.calls[0][0]).toBe(
    '/api/v1/me/recommendations?limit=24&excludeIds=1,12',
  );
  for (const ids of [[1, 1], [0], Array.from({ length: 73 }, (_, i) => i + 1)])
    await expect(
      recommendationsClient.recommendations(24, userId, signal, ids),
    ).rejects.toMatchObject({ kind: 'validation' });
  expect(fetcher).toHaveBeenCalledOnce();
  fetcher.mockResolvedValueOnce(
    Response.json({
      items: [
        {
          movie: {
            id: 1,
            source: 'tmdb',
            title: 'Film 1',
            genreIds: [],
            releaseDate: null,
            posterUrl: null,
            backdropUrl: null,
            voteAverage: null,
            voteCount: 0,
            overview: null,
            externalUrl: 'https://www.themoviedb.org/movie/1',
            attribution: {
              provider: 'tmdb',
              sourceUrl: 'https://www.themoviedb.org/movie/1',
            },
          },
          reason: { code: 'GENERIC' },
        },
      ],
      limit: 24,
      mode: 'generic',
      completeness: 'complete',
      nextSourcePage: 1,
    }),
  );
  await expect(
    recommendationsClient.recommendations(24, userId, signal, [1]),
  ).rejects.toMatchObject({ kind: 'unavailable' });
});
it('uses the existing private transport and validates preference payloads and responses', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(Response.json({ genreIds: [18, 878] }));
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  await expect(
    recommendationsClient.save({ genreIds: [878, 18] }, userId, signal),
  ).resolves.toEqual({ genreIds: [18, 878] });
  expect(fetcher).toHaveBeenCalledWith(
    '/api/v1/me/genre-preferences',
    expect.objectContaining({
      method: 'PUT',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal,
      headers: expect.objectContaining({
        'X-Frame-Expected-User-Id': userId,
        'X-Frame-Client': 'web',
      }),
      body: JSON.stringify({ genreIds: [878, 18] }),
    }),
  );
  await expect(
    recommendationsClient.save({ genreIds: [18, 18] }, userId, signal),
  ).rejects.toMatchObject({ kind: 'validation' });
  expect(fetcher).toHaveBeenCalledTimes(1);
  fetcher.mockResolvedValueOnce(Response.json({ genreIds: [878, 18] }));
  await expect(
    recommendationsClient.preferences(userId, signal),
  ).rejects.toMatchObject({ kind: 'unavailable' });
});
it('validates recommendation limits, completeness and canonical limit agreement', async () => {
  const fetcher = vi.fn().mockResolvedValue(
    Response.json({
      items: [],
      limit: 12,
      mode: 'generic',
      completeness: 'partial',
      nextSourcePage: 1,
    }),
  );
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  await expect(
    recommendationsClient.recommendations(12, userId, signal),
  ).resolves.toMatchObject({ completeness: 'partial' });
  expect(fetcher).toHaveBeenCalledWith(
    '/api/v1/me/recommendations?limit=12',
    expect.objectContaining({
      headers: { 'X-Frame-Expected-User-Id': userId },
    }),
  );
  await expect(
    recommendationsClient.recommendations(0, userId, signal),
  ).rejects.toMatchObject({ kind: 'validation' });
  fetcher.mockResolvedValueOnce(
    Response.json({
      items: [],
      limit: 1,
      mode: 'generic',
      completeness: 'complete',
      nextSourcePage: 1,
    }),
  );
  await expect(
    recommendationsClient.recommendations(12, userId, signal),
  ).rejects.toMatchObject({ kind: 'unavailable' });
  fetcher.mockResolvedValueOnce(Response.json({}, { status: 401 }));
  await expect(
    recommendationsClient.preferences(userId, signal),
  ).rejects.toMatchObject({ kind: 'unauthenticated' });
});

it('sends bounded source pages and rejects backwards continuation', async () => {
  const fetcher = vi.fn().mockResolvedValue(
    Response.json({
      items: [],
      limit: 24,
      mode: 'generic',
      completeness: 'complete',
      nextSourcePage: 3,
    }),
  );
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  await recommendationsClient.recommendations(24, userId, signal, [2, 1], 2);
  expect(fetcher.mock.calls[0][0]).toBe(
    '/api/v1/me/recommendations?limit=24&excludeIds=1,2&sourcePage=2',
  );
  await expect(
    recommendationsClient.recommendations(24, userId, signal, [], 4),
  ).rejects.toMatchObject({ kind: 'validation' });
  fetcher.mockResolvedValue(
    Response.json({
      items: [],
      limit: 24,
      mode: 'generic',
      completeness: 'partial',
      nextSourcePage: 1,
    }),
  );
  await expect(
    recommendationsClient.recommendations(24, userId, signal, [], 2),
  ).rejects.toMatchObject({ kind: 'unavailable' });
});
