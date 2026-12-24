import { afterEach, expect, it, vi } from 'vitest';
import {
  movieSummarySchema,
  type RecommendationReason,
} from '@frame/contracts';
import {
  readDiscovery,
  discoverySelection,
  recommendationReason,
} from './presentation';
const movie = (id: number) =>
  movieSummarySchema.parse({
    id,
    source: 'tmdb',
    title: `Film ${id}`,
    releaseDate: null,
    posterUrl: null,
    backdropUrl: null,
    genreIds: [],
    voteAverage: null,
    voteCount: 0,
    overview: null,
    externalUrl: `https://www.themoviedb.org/movie/${id}`,
    attribution: {
      provider: 'tmdb',
      sourceUrl: `https://www.themoviedb.org/movie/${id}`,
    },
  });
afterEach(() => vi.unstubAllGlobals());
it.each<[RecommendationReason, string]>([
  [
    { code: 'EXPLICIT_GENRE', genreId: 878 },
    'Matches your selected interest in Science Fiction',
  ],
  [
    { code: 'EXPLICIT_GENRE', genreId: 999 },
    'Matches one of your selected genres',
  ],
  [
    { code: 'BEHAVIORAL_GENRE', genreId: 878 },
    'Based on your inferred interest in Science Fiction',
  ],
  [
    { code: 'BEHAVIORAL_GENRE', genreId: 999 },
    'Based on your inferred genre preferences',
  ],
  [
    { code: 'FAVORITE_SEED', tmdbMovieId: 1, title: 'A film' },
    'Because you favorited A film',
  ],
  [
    { code: 'HIGH_RATING_SEED', tmdbMovieId: 1, title: null },
    'Related to a film you highly rated',
  ],
  [{ code: 'TRENDING' }, 'Trending this week'],
  [{ code: 'POPULAR' }, 'Popular with TMDB audiences'],
  [{ code: 'AUDIENCE_QUALITY' }, 'Well received by TMDB audiences'],
  [{ code: 'GENERIC' }, 'A film to explore'],
])(
  'renders supported evidence without invented labels: %j',
  (reason, expected) => {
    expect(
      recommendationReason(reason, [{ id: 878, name: 'Science Fiction' }]),
    ).toBe(expected);
  },
);
it('keeps public list order, deduplicates and caps without personalization', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        page: 1,
        pageSize: 20,
        totalPages: 1,
        totalResults: 20,
        items: Array.from({ length: 20 }, (_, i) => movie(i + 1)),
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        page: 1,
        pageSize: 20,
        totalPages: 1,
        totalResults: 11,
        items: [
          movie(1),
          ...Array.from({ length: 10 }, (_, i) => movie(i + 21)),
        ],
      }),
    );
  vi.stubGlobal('fetch', fetcher);
  const result = await readDiscovery(new AbortController().signal);
  expect(result.items.map((item) => item.movie.id)).toEqual(
    Array.from({ length: 24 }, (_, i) => i + 1),
  );
  expect(result.limit).toBe(24);
  expect(result.mode).toBe('generic');
  expect(
    result.items.slice(0, 20).every((item) => item.reason.code === 'TRENDING'),
  ).toBe(true);
  expect(
    result.items.slice(20).every((item) => item.reason.code === 'POPULAR'),
  ).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(2);
  const next = discoverySelection(
    result,
    Array.from({ length: 24 }, (_, i) => i + 1),
  );
  expect(next.items.map((item) => item.movie.id)).toEqual([
    25, 26, 27, 28, 29, 30,
  ]);
  expect(next.mode).toBe('generic');
  expect(next.items.every((item) => item.reason.code === 'POPULAR')).toBe(true);
  expect(
    discoverySelection(
      result,
      Array.from({ length: 30 }, (_, i) => i + 1),
    ).items,
  ).toEqual([]);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[0][1]).toMatchObject({
    cache: 'no-store',
    credentials: 'omit',
  });
});
it('returns truthful partial Popular fallback and rejects complete source failure', async () => {
  const fetcher = vi
    .fn()
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(
      Response.json({
        page: 1,
        pageSize: 20,
        totalPages: 1,
        totalResults: 1,
        items: [movie(2)],
      }),
    );
  vi.stubGlobal('fetch', fetcher);
  expect(await readDiscovery(new AbortController().signal)).toMatchObject({
    mode: 'generic',
    completeness: 'partial',
    items: [{ reason: { code: 'POPULAR' } }],
  });
  fetcher.mockRejectedValue(new Error());
  await expect(readDiscovery(new AbortController().signal)).rejects.toThrow(
    'unavailable',
  );
});

it('expands anonymous discovery with one Popular page, truthful reasons and bounded continuation', async () => {
  const fetcher = vi.fn().mockImplementation(async (path: string) =>
    Response.json({
      page: Number(path.split('page=')[1]),
      pageSize: 20,
      totalPages: 500,
      totalResults: 10000,
      items: [movie(1), movie(21)],
    }),
  );
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  const pool = await readDiscovery(signal, 2);
  expect(fetcher).toHaveBeenCalledOnce();
  expect(fetcher.mock.calls[0][0]).toBe('/api/v1/movies/popular?page=2');
  expect(discoverySelection(pool, [1])).toMatchObject({
    nextSourcePage: 3,
    items: [{ movie: { id: 21 }, reason: { code: 'POPULAR' } }],
  });
  expect(
    discoverySelection(await readDiscovery(signal, 3), [1, 21]),
  ).toMatchObject({ items: [], nextSourcePage: null });
  await expect(readDiscovery(signal, 4)).rejects.toThrow(RangeError);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
