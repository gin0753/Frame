import { queryOptions, type QueryClient } from '@tanstack/react-query';
import type { JournalHistoryQuery } from '@frame/contracts';
import type { AuthScope } from '../auth/slice';
import { LibraryError } from '../library/client';
import { ratingsClient } from './client';
import { invalidateRecommendations } from '../recommendations/keys';

type Scope = { userId: string; generation: number };
export type RatingDeps = {
  client: QueryClient;
  scope: Scope;
  currentScope: () => AuthScope;
  invalidateIdentity: (scope: AuthScope) => void;
};
export const ratingKeys = {
  root: (scope: Scope) =>
    ['private', 'ratings', scope.userId, scope.generation] as const,
  movie: (scope: Scope, id: number) =>
    [...ratingKeys.root(scope), 'movie', id] as const,
  histories: (scope: Scope) => [...ratingKeys.root(scope), 'history'] as const,
  history: (scope: Scope, query: JournalHistoryQuery) =>
    [...ratingKeys.histories(scope), query] as const,
  reviews: (scope: Scope) => [...ratingKeys.root(scope), 'reviews'] as const,
  mutation: (scope: Scope, id: number) =>
    [...ratingKeys.root(scope), 'mutation', id] as const,
};
export function current(deps: RatingDeps) {
  const scope = deps.currentScope();
  return (
    !!scope.userId &&
    scope.userId === deps.scope.userId &&
    scope.generation === deps.scope.generation
  );
}
export function assertCurrent(deps: RatingDeps) {
  if (!current(deps)) throw new LibraryError('unauthenticated');
}
export function failure(deps: RatingDeps, error: unknown) {
  const e =
    error instanceof LibraryError ? error : new LibraryError('unavailable');
  if (e.kind === 'unauthenticated' && current(deps))
    deps.invalidateIdentity(deps.scope);
  return e;
}
export function movieOptions(deps: RatingDeps, id: number) {
  return queryOptions({
    queryKey: ratingKeys.movie(deps.scope, id),
    queryFn: async ({ signal }) => {
      assertCurrent(deps);
      try {
        const result = await ratingsClient.movie(id, deps.scope.userId, signal);
        assertCurrent(deps);
        if (signal.aborted) throw new LibraryError('unavailable');
        return result;
      } catch (e) {
        throw failure(deps, e);
      }
    },
    retry: false,
  });
}
export function historyOptions(deps: RatingDeps, query: JournalHistoryQuery) {
  return queryOptions({
    queryKey: ratingKeys.history(deps.scope, query),
    queryFn: async ({ signal }) => {
      assertCurrent(deps);
      try {
        const result = await ratingsClient.history(
          query,
          deps.scope.userId,
          signal,
        );
        assertCurrent(deps);
        if (signal.aborted) throw new LibraryError('unavailable');
        return result;
      } catch (e) {
        throw failure(deps, e);
      }
    },
    retry: false,
  });
}
export function executeRating(
  deps: RatingDeps,
  id: number,
  score: number | null,
) {
  if (!current(deps))
    return Promise.reject(new LibraryError('unauthenticated'));
  if (
    deps.client.isMutating({
      mutationKey: ratingKeys.mutation(deps.scope, id),
      exact: true,
    })
  )
    return Promise.reject(new LibraryError('unavailable'));
  return deps.client
    .getMutationCache()
    .build(deps.client, {
      mutationKey: ratingKeys.mutation(deps.scope, id),
      retry: false,
      mutationFn: async () => {
        assertCurrent(deps);
        await deps.client.cancelQueries({
          queryKey: ratingKeys.movie(deps.scope, id),
          exact: true,
        });
        await deps.client.cancelQueries({
          queryKey: ratingKeys.histories(deps.scope),
        });
        assertCurrent(deps);
        try {
          const rating = await ratingsClient.save(
            id,
            score,
            deps.scope.userId,
            new AbortController().signal,
          );
          assertCurrent(deps);
          deps.client.setQueryData<
            Awaited<ReturnType<typeof ratingsClient.movie>>
          >(ratingKeys.movie(deps.scope, id), (previous) =>
            previous ? { ...previous, rating } : previous,
          );
          return rating;
        } catch (e) {
          throw failure(deps, e);
        }
      },
      onSuccess: async () => {
        if (current(deps))
          await invalidateRecommendations(
            deps.client,
            deps.scope,
            score === null ? [] : [id],
          );
      },
      onSettled: async () => {
        if (!current(deps)) {
          // Retirement retains pending mutations until their callbacks settle.
          for (const mutation of deps.client.getMutationCache().findAll({
            mutationKey: ratingKeys.mutation(deps.scope, id),
            exact: true,
          }))
            deps.client.getMutationCache().remove(mutation);
          return;
        }
        await Promise.all([
          deps.client.invalidateQueries({
            queryKey: ratingKeys.movie(deps.scope, id),
            exact: true,
          }),
          deps.client.invalidateQueries({
            queryKey: ratingKeys.histories(deps.scope),
          }),
          deps.client.invalidateQueries({
            queryKey: ratingKeys.reviews(deps.scope),
          }),
        ]);
      },
    })
    .execute(undefined);
}
