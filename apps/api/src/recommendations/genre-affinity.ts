import type { MovieSummary } from '@frame/contracts';

export const SIGNAL_SAMPLE_LIMIT = 8;
const ratingWeights = [-4, -3, -2, -1, 0, 1, 2, 4, 5, 6] as const;
type RatingSignal = { tmdbMovieId: number; score: number; updatedAt: Date };
type LibrarySignal = {
  tmdbMovieId: number;
  isFavorite: boolean;
  inWatchlist: boolean;
  isWatched: boolean;
  updatedAt: Date;
};
export type EffectiveSignal = {
  tmdbMovieId: number;
  kind: 'rating' | 'favorite' | 'watchlist' | 'watched';
  weight: number;
  updatedAt: Date;
};
export type SignalMovie = Pick<MovieSummary, 'id' | 'title' | 'genreIds'>;

const recentFirst = (
  a: { updatedAt: Date; tmdbMovieId: number },
  b: { updatedAt: Date; tmdbMovieId: number },
) =>
  b.updatedAt.getTime() - a.updatedAt.getTime() ||
  a.tmdbMovieId - b.tmdbMovieId;

// Rating presence (including a neutral rating) suppresses every collection flag.
export function effectiveSignals(
  ratings: readonly RatingSignal[],
  entries: readonly LibrarySignal[],
): EffectiveSignal[] {
  const signals = new Map<number, EffectiveSignal>();
  for (const rating of [...ratings].sort(recentFirst)) {
    if (!signals.has(rating.tmdbMovieId))
      signals.set(rating.tmdbMovieId, {
        tmdbMovieId: rating.tmdbMovieId,
        kind: 'rating',
        weight: ratingWeights[rating.score - 1],
        updatedAt: rating.updatedAt,
      });
  }
  for (const entry of [...entries].sort(recentFirst)) {
    if (signals.has(entry.tmdbMovieId)) continue;
    const kind = entry.isFavorite
      ? 'favorite'
      : entry.inWatchlist
        ? 'watchlist'
        : entry.isWatched
          ? 'watched'
          : null;
    if (kind)
      signals.set(entry.tmdbMovieId, {
        tmdbMovieId: entry.tmdbMovieId,
        kind,
        weight: kind === 'favorite' ? 4 : kind === 'watchlist' ? 1.5 : 0.5,
        updatedAt: entry.updatedAt,
      });
  }
  return [...signals.values()].sort((a, b) => a.tmdbMovieId - b.tmdbMovieId);
}

export function sampleSignals(
  signals: readonly EffectiveSignal[],
): EffectiveSignal[] {
  const ordered = [...signals]
    .filter((s) => s.weight !== 0)
    .sort(
      (a, b) => Math.abs(b.weight) - Math.abs(a.weight) || recentFirst(a, b),
    );
  const categories = [
    ordered.filter((s) => s.kind === 'rating' && s.weight > 0),
    ordered.filter((s) => s.weight < 0),
    ordered.filter((s) => s.kind === 'favorite'),
    ordered.filter((s) => s.kind === 'watchlist'),
    ordered.filter((s) => s.kind === 'watched'),
  ];
  const sample: EffectiveSignal[] = [];
  for (let index = 0; sample.length < SIGNAL_SAMPLE_LIMIT; index++) {
    let added = false;
    for (const category of categories) {
      if (category[index]) {
        sample.push(category[index]);
        added = true;
      }
      if (sample.length === SIGNAL_SAMPLE_LIMIT) break;
    }
    if (!added) break;
  }
  return sample;
}

// null dictionary means no genre is confirmed retired; never erase preferences
// merely because the provider is unavailable. The caller marks that read partial.
export function calculateGenreAffinity(
  preferredGenreIds: readonly number[],
  signals: readonly EffectiveSignal[],
  movies: ReadonlyMap<number, SignalMovie>,
  validGenreIds: ReadonlySet<number> | null,
) {
  const valid = (id: number) =>
    Number.isInteger(id) &&
    id > 0 &&
    id <= 2147483647 &&
    (!validGenreIds || validGenreIds.has(id));
  const explicit = new Set(preferredGenreIds.filter(valid));
  const allocations = new Map<number, { positive: number; negative: number }>();
  let positiveTotal = 0,
    negativeTotal = 0;
  // Fix addition order as well as output order, independent of provider completion.
  for (const signal of [...signals].sort(
    (a, b) => a.tmdbMovieId - b.tmdbMovieId,
  )) {
    const movie = movies.get(signal.tmdbMovieId);
    if (!movie || movie.id !== signal.tmdbMovieId || signal.weight === 0)
      continue;
    const genres = [...new Set(movie.genreIds.filter(valid))].sort(
      (a, b) => a - b,
    );
    if (!genres.length) continue;
    if (signal.weight > 0) positiveTotal += signal.weight;
    else negativeTotal += -signal.weight;
    for (const id of genres) {
      const allocation = allocations.get(id) ?? { positive: 0, negative: 0 };
      if (signal.weight > 0)
        allocation.positive += signal.weight / genres.length;
      else allocation.negative += -signal.weight / genres.length;
      allocations.set(id, allocation);
    }
  }
  const hasExplicit = explicit.size > 0;
  const hasBehavior = positiveTotal + negativeTotal > 0;
  const genres = [...new Set([...explicit, ...allocations.keys()])]
    .sort((a, b) => a - b)
    .map((genreId) => {
      const allocation = allocations.get(genreId) ?? {
        positive: 0,
        negative: 0,
      };
      const positive =
        positiveTotal > 0 ? allocation.positive / positiveTotal : 0;
      const negative =
        (0.25 * allocation.negative) /
        Math.max(positiveTotal + negativeTotal, 4);
      const behavior = positive - negative;
      const selected = explicit.has(genreId) ? 1 : 0;
      return {
        genreId,
        explicit: selected,
        positive,
        negative,
        behavior,
        hybrid:
          hasExplicit && hasBehavior
            ? 0.6 * selected + 0.4 * behavior
            : hasExplicit
              ? selected
              : behavior,
      };
    });
  return {
    genres,
    positiveTotal,
    negativeTotal,
    hasExplicit,
    hasBehavior,
    mode:
      hasExplicit || positiveTotal > 0
        ? ('personalized' as const)
        : negativeTotal > 0
          ? ('negative_only' as const)
          : ('generic' as const),
  };
}
