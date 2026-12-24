import {
  catalogContracts,
  type Genre,
  type RecommendationReason,
  type RecommendationResponse,
} from '@frame/contracts';

export function recommendationReason(
  reason: RecommendationReason,
  genres: readonly Genre[],
): string {
  switch (reason.code) {
    case 'EXPLICIT_GENRE': {
      const genre = genres.find((genre) => genre.id === reason.genreId);
      return genre
        ? `Matches your selected interest in ${genre.name}`
        : 'Matches one of your selected genres';
    }
    case 'BEHAVIORAL_GENRE': {
      const genre = genres.find((genre) => genre.id === reason.genreId);
      return genre
        ? `Based on your inferred interest in ${genre.name}`
        : 'Based on your inferred genre preferences';
    }
    case 'FAVORITE_SEED':
      return reason.title
        ? `Because you favorited ${reason.title}`
        : 'Related to a film you favorited';
    case 'HIGH_RATING_SEED':
      return reason.title
        ? `Because you highly rated ${reason.title}`
        : 'Related to a film you highly rated';
    case 'TRENDING':
      return 'Trending this week';
    case 'POPULAR':
      return 'Popular with TMDB audiences';
    case 'AUDIENCE_QUALITY':
      return 'Well received by TMDB audiences';
    case 'GENERIC':
      return 'A film to explore';
  }
}

async function publicRead<T>(
  path: string,
  schema: { parse(value: unknown): T },
  signal: AbortSignal,
) {
  const response = await fetch(path, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
  });
  if (!response.ok) throw new Error('Movie sources unavailable');
  return schema.parse(await response.json());
}

export function readGenres(signal: AbortSignal) {
  return publicRead(
    catalogContracts.genres.path,
    catalogContracts.genres.response,
    signal,
  );
}

// Anonymous discovery uses public lists in provider order, never personal evidence.
export type DiscoverySelection = RecommendationResponse & {
  candidates: RecommendationResponse['items'];
  sourcePage: number;
};

export function discoverySelection(
  pool: DiscoverySelection,
  excludeIds: readonly number[] = [],
): RecommendationResponse {
  const excluded = new Set(excludeIds);
  const remaining = pool.candidates.filter(
    (item) => !excluded.has(item.movie.id),
  );
  return {
    items: remaining.slice(0, 24),
    nextSourcePage:
      remaining.length > 24 || pool.completeness === 'partial'
        ? pool.sourcePage
        : pool.nextSourcePage,
    limit: 24,
    mode: 'generic',
    completeness: pool.completeness,
  };
}

export async function readDiscovery(
  signal: AbortSignal,
  sourcePage = 1,
): Promise<DiscoverySelection> {
  if (!Number.isInteger(sourcePage) || sourcePage < 1 || sourcePage > 3)
    throw new RangeError('Source page must be from 1 to 3');
  const sources =
    sourcePage === 1
      ? [catalogContracts.trending, catalogContracts.popular]
      : [catalogContracts.popular];
  const pages = await Promise.allSettled(
    sources.map((source) =>
      publicRead(
        source.path + (sourcePage > 1 ? `?page=${sourcePage}` : ''),
        source.response,
        signal,
      ),
    ),
  );
  if (signal.aborted || pages.every((page) => page.status === 'rejected'))
    throw new Error('Movie sources unavailable');
  const seen = new Set<number>();
  const items: RecommendationResponse['items'] = [];
  pages.forEach((page, index) => {
    if (page.status !== 'fulfilled') return;
    page.value.items.slice(0, 20).forEach((movie) => {
      if (seen.has(movie.id)) return;
      seen.add(movie.id);
      items.push({
        movie,
        reason: {
          code: sourcePage === 1 && index === 0 ? 'TRENDING' : 'POPULAR',
        },
      });
    });
  });
  return {
    items: items.slice(0, 24),
    candidates: items,
    sourcePage,
    nextSourcePage:
      sourcePage < 3 &&
      pages.some(
        (page, index) =>
          sources[index] === catalogContracts.popular &&
          page.status === 'fulfilled' &&
          page.value.totalPages > sourcePage,
      )
        ? sourcePage + 1
        : null,
    limit: 24,
    mode: 'generic',
    completeness: pages.some((page) => page.status === 'rejected')
      ? 'partial'
      : 'complete',
  };
}
