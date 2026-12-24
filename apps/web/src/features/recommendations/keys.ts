import type { QueryClient } from '@tanstack/react-query';
import type { RecommendationResponse } from '@frame/contracts';

type Scope = { userId: string; generation: number };
export const recommendationKeys = {
  root: (scope: Scope) =>
    ['private', 'recommendations', scope.userId, scope.generation] as const,
  list: (
    scope: Scope,
    limit: number,
    excludeIds: readonly number[] = [],
    sourcePage = 1,
  ) =>
    [
      ...recommendationKeys.root(scope),
      limit,
      ...(sourcePage > 1 ? [sourcePage] : []),
      ...(excludeIds.length
        ? [[...excludeIds].sort((a, b) => a - b).join(',')]
        : []),
    ] as const,
  preferences: (scope: Scope) =>
    ['private', 'genre-preferences', scope.userId, scope.generation] as const,
  save: (scope: Scope) =>
    [...recommendationKeys.preferences(scope), 'save'] as const,
};
// Confirmed exclusions only; preserve ordering rather than optimistically ranking.
export async function invalidateRecommendations(
  client: QueryClient,
  scope: Scope,
  excludeIds: readonly number[] = [],
) {
  const queryKey = recommendationKeys.root(scope);
  await client.cancelQueries({ queryKey });
  if (excludeIds.length) {
    const excluded = new Set(excludeIds);
    client.setQueriesData<RecommendationResponse>({ queryKey }, (value) =>
      value
        ? {
            ...value,
            items: value.items.filter((item) => !excluded.has(item.movie.id)),
          }
        : value,
    );
  }
  await client.invalidateQueries({ queryKey });
}
