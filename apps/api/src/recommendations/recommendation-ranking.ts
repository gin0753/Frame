import type { Candidate, Seed } from './candidate-sources';
import type { calculateGenreAffinity } from './genre-affinity';
import type { CandidateGenerationService } from './candidate-generation.service';
import type { RecommendationReason } from '@frame/contracts';
export type { RecommendationReason } from '@frame/contracts';

type Profile = ReturnType<typeof calculateGenreAffinity>;
type CandidateResult = Awaited<
  ReturnType<CandidateGenerationService['generate']>
>;

// Provider positions are ordering hints, never calibrated similarity.
const sourceRank = (position: number) =>
  Number.isInteger(position) && position >= 1 && position <= 20
    ? (21 - position) / 20
    : 0;

export function rankingComponents(
  candidate: Candidate,
  profile: Profile,
  seeds: readonly Seed[],
) {
  const affinities = new Map(
    profile.genres.map((genre) => [genre.genreId, genre]),
  );
  const genreIds = [...new Set(candidate.movie.genreIds ?? [])]
    .filter((id) => Number.isInteger(id) && id > 0 && id <= 2147483647)
    .sort((a, b) => a - b);
  const values = genreIds.map((id) => affinities.get(id)?.hybrid ?? 0);
  const G = values.length
    ? 0.75 * Math.max(...values) +
      (0.25 * values.reduce((sum, value) => sum + value, 0)) / values.length
    : 0;
  const matchingGenres = genreIds
    .flatMap((id) => {
      const genre = affinities.get(id);
      return genre ? [genre] : [];
    })
    .sort((a, b) => b.hybrid - a.hybrid || a.genreId - b.genreId);
  const eligibleSeeds = new Map(
    seeds
      .filter(
        (seed) =>
          (seed.kind === 'rating' && [4, 5, 6].includes(seed.weight)) ||
          (seed.kind === 'favorite' && seed.weight === 4),
      )
      .map((seed) => [seed.tmdbMovieId, seed]),
  );
  let R = 0,
    P = 0;
  let relatedSeed: Seed | undefined;
  let broadSource: 'trending' | 'popular' | undefined;
  for (const source of candidate.sources) {
    const rank = sourceRank(source.position);
    if (source.kind === 'similar') {
      const seed = eligibleSeeds.get(source.seedMovieId);
      if (!seed || !rank) continue;
      const relevance = (seed.weight / 6) * rank;
      if (
        relevance > R ||
        (relevance === R && seed.tmdbMovieId < relatedSeed!.tmdbMovieId)
      ) {
        R = relevance;
        relatedSeed = seed;
      }
    } else if (
      (source.kind === 'trending' || source.kind === 'popular') &&
      rank > 0
    ) {
      if (rank > P || (rank === P && source.kind === 'trending')) {
        P = rank;
        broadSource = source.kind;
      }
    }
  }
  const { voteAverage, voteCount } = candidate.movie;
  const Q =
    voteAverage === null || voteCount === 0
      ? 0.6
      : (voteCount * voteAverage + 100 * 6) / (10 * (voteCount + 100));
  return { G, R, Q, P, matchingGenres, relatedSeed, broadSource };
}

export function recommendationReason(
  candidate: Candidate,
  components: ReturnType<typeof rankingComponents>,
): RecommendationReason {
  // Each genre must match this movie and contribute positive ranking evidence.
  const explicit = components.matchingGenres.find(
    (genre) => genre.explicit > 0 && genre.hybrid > 0,
  );
  if (explicit) return { code: 'EXPLICIT_GENRE', genreId: explicit.genreId };
  const seed = components.relatedSeed;
  if (seed && components.R > 0)
    return {
      code: seed.kind === 'favorite' ? 'FAVORITE_SEED' : 'HIGH_RATING_SEED',
      tmdbMovieId: seed.tmdbMovieId,
      title: seed.title,
    };
  const behavioral = components.matchingGenres.find(
    (genre) => genre.behavior > 0 && genre.hybrid > 0,
  );
  if (behavioral)
    return { code: 'BEHAVIORAL_GENRE', genreId: behavioral.genreId };
  if (components.broadSource && components.P > 0)
    return {
      code: components.broadSource === 'trending' ? 'TRENDING' : 'POPULAR',
    };
  if (
    candidate.movie.voteAverage !== null &&
    candidate.movie.voteAverage >= 7 &&
    candidate.movie.voteCount >= 100
  )
    return { code: 'AUDIENCE_QUALITY' };
  return { code: 'GENERIC' };
}

export function rankingWeights(
  profile: Profile,
  components: readonly ReturnType<typeof rankingComponents>[],
) {
  const G = profile.hasExplicit || profile.hasBehavior ? 0.65 : 0;
  const R = components.some((item) => item.R > 0) ? 0.15 : 0;
  const Q = 0.15;
  const P = components.some((item) => item.P > 0) ? 0.05 : 0;
  const total = G + R + Q + P;
  return { G: G / total, R: R / total, Q: Q / total, P: P / total };
}

type ScoredCandidate = {
  candidate: Candidate;
  components: ReturnType<typeof rankingComponents>;
  score: number;
};

const compareScores = (a: ScoredCandidate, b: ScoredCandidate) =>
  b.score - a.score || a.candidate.movie.id - b.candidate.movie.id;

// Owner-approved 8+2+2 selection, using only the scored, eligible pool.
// Opportunities are flexible coverage, not quotas or additional score bonuses.
function selectBatches(
  scored: readonly ScoredCandidate[],
  profile: Profile,
  limit: number,
) {
  if (
    profile.mode !== 'personalized' ||
    !profile.genres.some((genre) => genre.hybrid > 0)
  )
    return scored.slice(0, limit);
  const genreCounts = (batch: readonly ScoredCandidate[]) => {
    const counts = new Map<number, number>();
    for (const item of batch) {
      for (const id of new Set(item.candidate.movie.genreIds ?? [])) {
        if (Number.isInteger(id) && id > 0 && id <= 2147483647)
          counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    return counts;
  };
  const explicit = profile.genres
    .filter((genre) => genre.explicit > 0 && genre.hybrid > 0)
    .sort((a, b) => a.genreId - b.genreId);
  // Promotion only: ordinary score-based eligibility is unchanged. Do not
  // compensate for a negative genre signal merely to meet a diversity target.
  const genreSuitable = ({ candidate, components }: ScoredCandidate) =>
    components.G >= 0 &&
    components.Q >= 0.6 &&
    !components.matchingGenres.some((genre) => genre.hybrid < 0) &&
    explicit.some((genre) => candidate.movie.genreIds?.includes(genre.genreId));
  const genreCount = (batch: readonly ScoredCandidate[], genreId: number) =>
    batch.filter(
      (item) =>
        genreSuitable(item) && item.candidate.movie.genreIds?.includes(genreId),
    ).length;
  const selected: ScoredCandidate[] = [];
  let remaining = [...scored];
  while (selected.length < limit && remaining.length) {
    const size = Math.min(12, limit - selected.length, remaining.length);
    if (size < 12) {
      selected.push(...remaining.slice(0, size));
      break;
    }
    // Measure the provisional output, not its preference-profile affinities.
    // Fix this source-opportunity reference for the batch while later exchanges
    // measure all actual output genres, including overlapping genre tags.
    const dominant = [...genreCounts(remaining.slice(0, 12))].sort(
      ([aId, aCount], [bId, bCount]) => bCount - aCount || aId - bId,
    )[0]?.[0];
    const suitable = ({ candidate, components }: ScoredCandidate) => {
      const genres = candidate.movie.genreIds ?? [];
      return (
        genres.some(
          (id) => Number.isInteger(id) && id > 0 && id <= 2147483647,
        ) &&
        (dominant === undefined || !genres.includes(dominant)) &&
        components.G >= 0 &&
        components.Q >= 0.6
      );
    };
    const sourceCount = (
      batch: readonly ScoredCandidate[],
      feature: 'R' | 'P',
    ) =>
      batch.filter((item) => suitable(item) && item.components[feature] > 0)
        .length;
    const batch = remaining.slice(0, 8);
    const ids = new Set(batch.map((item) => item.candidate.movie.id));
    for (const feature of ['R', 'P'] as const) {
      let covered = batch.filter(
        (item) => suitable(item) && item.components[feature] > 0,
      ).length;
      for (const item of remaining) {
        if (covered >= 2) break;
        if (
          !ids.has(item.candidate.movie.id) &&
          suitable(item) &&
          item.components[feature] > 0
        ) {
          batch.push(item);
          ids.add(item.candidate.movie.id);
          covered++;
        }
      }
    }
    for (const item of remaining) {
      if (batch.length === 12) break;
      if (!ids.has(item.candidate.movie.id)) {
        batch.push(item);
        ids.add(item.candidate.movie.id);
      }
    }
    batch.sort(compareScores);
    if (explicit.length) {
      // Keep the protected eight and achieved 8+2+2 opportunities. Only the
      // four flexible positions can change; every replacement uses score order.
      const exchange = (improves: (next: ScoredCandidate[]) => boolean) => {
        const currentCounts = genreCounts(batch);
        for (const replacement of remaining) {
          if (
            ids.has(replacement.candidate.movie.id) ||
            !genreSuitable(replacement)
          )
            continue;
          for (let index = batch.length - 1; index >= 8; index--) {
            const next = [...batch];
            next[index] = replacement;
            if (
              !improves(next) ||
              explicit.some(
                (genre) =>
                  genreCount(next, genre.genreId) <
                  Math.min(2, genreCount(batch, genre.genreId)),
              ) ||
              (['R', 'P'] as const).some(
                (feature) =>
                  sourceCount(next, feature) <
                  Math.min(2, sourceCount(batch, feature)),
              ) ||
              [...genreCounts(next)].some(
                ([id, count]) =>
                  count > Math.max(7, currentCounts.get(id) ?? 0),
              )
            )
              continue;
            ids.delete(batch[index].candidate.movie.id);
            ids.add(replacement.candidate.movie.id);
            batch[index] = replacement;
            batch.sort(compareScores);
            return true;
          }
        }
        return false;
      };
      // Address the least represented explicit genre first; full metadata lets
      // a multi-genre film satisfy several interests without extra slots.
      const underrepresented = [...explicit].sort(
        (a, b) =>
          genreCount(batch, a.genreId) - genreCount(batch, b.genreId) ||
          a.genreId - b.genreId,
      );
      for (const genre of underrepresented) {
        while (
          genreCount(batch, genre.genreId) < 2 &&
          exchange(
            (next) =>
              genreCount(next, genre.genreId) >
              genreCount(batch, genre.genreId),
          )
        ) {
          /* Every successful exchange reduces a bounded coverage deficit. */
        }
      }
      // Address actual overrepresented genres, most frequent first with ID ties.
      // Never solve one concentration by worsening another above seven films.
      // Each successful exchange strictly decreases total excess above seven.
      while (true) {
        const concentrated = [...genreCounts(batch)]
          .filter(([, count]) => count > 7)
          .sort(([aId, aCount], [bId, bCount]) => bCount - aCount || aId - bId);
        if (
          !concentrated.some(([id, count]) =>
            exchange((next) => (genreCounts(next).get(id) ?? 0) < count),
          )
        )
          break;
      }
    }
    selected.push(...batch.sort(compareScores));
    remaining = remaining.filter((item) => !ids.has(item.candidate.movie.id));
  }
  return selected;
}

// Pure boundary over the already eligible/deduplicated 9.2C result. No I/O,
// scores, source provenance or inferred enjoyment claims in the returned items.
export function rankRecommendations(
  input: CandidateResult,
  limit = 12,
  excludeIds: ReadonlySet<number> = new Set(),
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 24)
    throw new RangeError(
      'Recommendation limit must be an integer from 1 to 24.',
    );
  const candidates = input.items.map((candidate) => ({
    candidate,
    components: rankingComponents(candidate, input.profile, input.seeds),
  }));
  const weights = rankingWeights(
    input.profile,
    candidates.map(({ components }) => components),
  );
  const scored = candidates.map(({ candidate, components }) => ({
    candidate,
    components,
    score:
      weights.G * components.G +
      weights.R * components.R +
      weights.Q * components.Q +
      weights.P * components.P,
  }));
  // Keep unrounded float64 scores and numeric-ID ties before bounded selection.
  scored.sort(compareScores);
  const remaining = scored.filter(
    ({ candidate }) => !excludeIds.has(candidate.movie.id),
  );
  return {
    // Request-wide activation/scores remain based on the full eligible pool.
    items: selectBatches(remaining, input.profile, limit).map(
      ({ candidate, components }) => ({
        movie: candidate.movie,
        reason: recommendationReason(candidate, components),
      }),
    ),
    limit,
    mode: weights.R > 0 ? ('personalized' as const) : input.profile.mode,
    completeness: input.partial ? ('partial' as const) : ('complete' as const),
    nextSourcePage:
      remaining.length > limit || input.partial
        ? (input.sourcePage ?? 1)
        : input.hasNextSourcePage
          ? (input.sourcePage ?? 1) + 1
          : null,
  };
}
