import type { MovieSummary } from '@frame/contracts';
import type { PreferenceSignalsService } from './preference-signals.service';

export type PreferenceSignals = Awaited<
  ReturnType<PreferenceSignalsService['read']>
>;
export type Seed = {
  tmdbMovieId: number;
  kind: 'rating' | 'favorite';
  weight: number;
  title: string | null;
};
export type CandidateSource =
  | { kind: 'discover'; genreId: number }
  | { kind: 'similar'; seedMovieId: number }
  | { kind: 'trending' }
  | { kind: 'popular' };
export type Candidate = {
  movie: MovieSummary;
  sources: (CandidateSource & { position: number; sourcePage?: number })[];
};

export function selectSeeds(signals: PreferenceSignals): Seed[] {
  const remaining = signals.signals
    .filter(
      (s) => (s.kind === 'rating' && s.weight >= 4) || s.kind === 'favorite',
    )
    .sort(
      (a, b) =>
        Number(b.kind === 'rating') - Number(a.kind === 'rating') ||
        b.weight - a.weight ||
        b.updatedAt.getTime() - a.updatedAt.getTime() ||
        a.tmdbMovieId - b.tmdbMovieId,
    );
  const seeds: Seed[] = [];
  const genres = new Set<number>();
  while (remaining.length && seeds.length < 3) {
    const first = remaining[0];
    // Diversity stays within the current precedence/weight tier.
    const diverse = seeds.length
      ? remaining.findIndex(
          (s) =>
            s.kind === first.kind &&
            s.weight === first.weight &&
            signals.movies
              .get(s.tmdbMovieId)
              ?.genreIds.some((id) => !genres.has(id)),
        )
      : -1;
    const [chosen] = remaining.splice(diverse >= 0 ? diverse : 0, 1);
    if (seeds.some((seed) => seed.tmdbMovieId === chosen.tmdbMovieId)) continue;
    const movie = signals.movies.get(chosen.tmdbMovieId);
    for (const id of movie?.genreIds ?? []) genres.add(id);
    seeds.push({
      tmdbMovieId: chosen.tmdbMovieId,
      kind: chosen.kind as Seed['kind'],
      weight: chosen.weight,
      title: movie?.title ?? null,
    });
  }
  return seeds;
}

export function candidateSources(
  signals: PreferenceSignals,
  seeds: readonly Seed[],
): CandidateSource[] {
  const explicit = signals.profile.genres
    .filter((g) => g.explicit > 0)
    .sort((a, b) => b.hybrid - a.hybrid || a.genreId - b.genreId);
  const behavioral = signals.profile.genres
    .filter((g) => g.behavior > 0)
    // C2 removes positive behavior from hybrid affinity, not source discovery.
    .sort((a, b) => b.behavior - a.behavior || a.genreId - b.genreId);
  const genres = [
    ...new Set([...explicit, ...behavioral].map((g) => g.genreId)),
  ].slice(0, 4);
  return [
    ...genres.map((genreId) => ({ kind: 'discover' as const, genreId })),
    ...seeds.map((seed) => ({
      kind: 'similar' as const,
      seedMovieId: seed.tmdbMovieId,
    })),
    { kind: 'trending' },
    { kind: 'popular' },
  ];
}

// Pages are passed in plan order, never completion order. No final ranking here.
export function mergeCandidates(
  pages: readonly {
    source: CandidateSource;
    items: readonly MovieSummary[];
    sourcePage?: number;
  }[],
): Candidate[] {
  const candidates = new Map<number, Candidate>();
  for (const { source, items, sourcePage } of pages) {
    const seen = new Set<number>();
    for (const [index, movie] of items.slice(0, 20).entries()) {
      if (seen.has(movie.id)) continue;
      seen.add(movie.id);
      const candidate = candidates.get(movie.id) ?? { movie, sources: [] };
      candidate.sources.push({
        ...source,
        position: index + 1,
        ...(sourcePage ? { sourcePage } : {}),
      });
      candidates.set(movie.id, candidate);
    }
  }
  return [...candidates.values()];
}
