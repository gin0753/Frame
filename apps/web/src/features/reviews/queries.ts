import { queryOptions } from '@tanstack/react-query';
import type { ReviewHistoryQuery } from '@frame/contracts';
import { journalClient } from '../ratings/client';
import {
  current,
  assertCurrent,
  failure,
  ratingKeys,
  type RatingDeps,
} from '../ratings/queries';
import { LibraryError } from '../library/client';

export const reviewHistoryKey = (deps: RatingDeps, query: ReviewHistoryQuery) =>
  [...ratingKeys.reviews(deps.scope), query] as const;
export function reviewHistoryOptions(
  deps: RatingDeps,
  query: ReviewHistoryQuery,
) {
  return queryOptions({
    queryKey: reviewHistoryKey(deps, query),
    retry: false,
    queryFn: async ({ signal }) => {
      assertCurrent(deps);
      try {
        const result = await journalClient.reviews(
          query,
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
export function executeReview(
  deps: RatingDeps,
  id: number,
  body: string | null,
) {
  if (!current(deps))
    return Promise.reject(new LibraryError('unauthenticated'));
  // Rating and Review share a per-film lock and a complete Journal aggregate.
  const mutationKey = ratingKeys.mutation(deps.scope, id);
  if (deps.client.isMutating({ mutationKey, exact: true }))
    return Promise.reject(new LibraryError('unavailable'));
  const mutation = deps.client.getMutationCache().build(deps.client, {
    mutationKey,
    retry: false,
    mutationFn: async () => {
      assertCurrent(deps);
      await Promise.all([
        deps.client.cancelQueries({
          queryKey: ratingKeys.movie(deps.scope, id),
          exact: true,
        }),
        deps.client.cancelQueries({ queryKey: ratingKeys.reviews(deps.scope) }),
      ]);
      assertCurrent(deps);
      try {
        const review = await journalClient.saveReview(
          id,
          body,
          deps.scope.userId,
          new AbortController().signal,
        );
        assertCurrent(deps);
        deps.client.setQueryData<
          Awaited<ReturnType<typeof journalClient.movie>>
        >(ratingKeys.movie(deps.scope, id), (previous) =>
          previous ? { ...previous, review } : previous,
        );
        return review;
      } catch (error) {
        throw failure(deps, error);
      }
    },
    onSettled: async () => {
      if (!current(deps)) {
        deps.client.getMutationCache().remove(mutation);
        return;
      }
      await Promise.all([
        deps.client.invalidateQueries({
          queryKey: ratingKeys.movie(deps.scope, id),
          exact: true,
        }),
        deps.client.invalidateQueries({
          queryKey: ratingKeys.reviews(deps.scope),
        }),
      ]);
    },
  });
  return mutation.execute(undefined);
}
