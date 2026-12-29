import { queryOptions } from '@tanstack/react-query';
import type { UpdateGenrePreferencesRequest } from '@frame/contracts';
import {
  assertCurrent,
  current,
  failure,
  type RatingDeps,
} from '../ratings/queries';
import { LibraryError } from '../library/client';
import { recommendationsClient } from './client';
import { invalidateRecommendations, recommendationKeys } from './keys';

export function recommendationOptions(
  deps: RatingDeps,
  limit = 12,
  excludeIds: readonly number[] = [],
  sourcePage = 1,
) {
  return queryOptions({
    queryKey: recommendationKeys.list(
      deps.scope,
      limit,
      excludeIds,
      sourcePage,
    ),
    staleTime: 120_000,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: async ({ signal }) => {
      assertCurrent(deps);
      try {
        const result = await recommendationsClient.recommendations(
          limit,
          deps.scope.userId,
          signal,
          excludeIds,
          sourcePage,
        );
        assertCurrent(deps);
        if (signal.aborted) throw new LibraryError('unavailable');
        return result;
      } catch (error) {
        throw failure(deps, error);
      }
    },
  });
}
export function genrePreferenceOptions(deps: RatingDeps) {
  return queryOptions({
    queryKey: recommendationKeys.preferences(deps.scope),
    staleTime: 30_000,
    retry: false,
    queryFn: async ({ signal }) => {
      assertCurrent(deps);
      try {
        const result = await recommendationsClient.preferences(
          deps.scope.userId,
          signal,
        );
        assertCurrent(deps);
        if (signal.aborted) throw new LibraryError('unavailable');
        return result;
      } catch (error) {
        throw failure(deps, error);
      }
    },
  });
}
export function executeGenrePreferences(
  deps: RatingDeps,
  input: UpdateGenrePreferencesRequest,
) {
  if (!current(deps))
    return Promise.reject(new LibraryError('unauthenticated'));
  const mutationKey = recommendationKeys.save(deps.scope);
  if (deps.client.isMutating({ mutationKey, exact: true }))
    return Promise.reject(new LibraryError('unavailable'));
  const mutation = deps.client.getMutationCache().build(deps.client, {
    mutationKey,
    retry: false,
    mutationFn: async () => {
      assertCurrent(deps);
      await deps.client.cancelQueries({
        queryKey: recommendationKeys.preferences(deps.scope),
        exact: true,
      });
      assertCurrent(deps);
      try {
        const confirmed = await recommendationsClient.save(
          input,
          deps.scope.userId,
          new AbortController().signal,
        );
        assertCurrent(deps);
        deps.client.setQueryData(
          recommendationKeys.preferences(deps.scope),
          confirmed,
        );
        await invalidateRecommendations(deps.client, deps.scope);
        assertCurrent(deps);
        return confirmed;
      } catch (error) {
        throw failure(deps, error);
      }
    },
    onSettled: () => {
      if (!current(deps)) deps.client.getMutationCache().remove(mutation);
    },
  });
  return mutation.execute(undefined);
}
