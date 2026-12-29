import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { communityClient, CommunityError } from './client';
import type { RatingDeps } from '../ratings/queries';

export const communityKeys = {
  root: (scope: RatingDeps['scope']) =>
    ['private', 'community', scope.userId, scope.generation] as const,
  movie: (scope: RatingDeps['scope'], id: number) =>
    [...communityKeys.root(scope), 'movie', id] as const,
  identity: (scope: RatingDeps['scope']) =>
    [...communityKeys.root(scope), 'identity'] as const,
  replies: (scope: RatingDeps['scope'], movieId: number, reviewId: string) =>
    [...communityKeys.movie(scope, movieId), 'replies', reviewId] as const,
};
export function communityCurrent(deps: RatingDeps) {
  const now = deps.currentScope();
  return (
    (now.userId ?? '') === deps.scope.userId &&
    now.generation === deps.scope.generation
  );
}
export function communityRepliesOptions(
  deps: RatingDeps,
  movieId: number,
  reviewId: string,
) {
  return infiniteQueryOptions({
    queryKey: communityKeys.replies(deps.scope, movieId, reviewId),
    initialPageParam: 0,
    retry: false,
    queryFn: async ({ pageParam, signal }) => {
      assertCommunityCurrent(deps);
      let result;
      try {
        result = await communityClient.replies(
          reviewId,
          pageParam,
          deps.scope.userId,
          signal,
        );
      } catch (error) {
        if (
          error instanceof CommunityError &&
          error.status === 401 &&
          deps.scope.userId &&
          communityCurrent(deps)
        )
          deps.invalidateIdentity(deps.scope);
        throw error;
      }
      assertCommunityCurrent(deps);
      if (signal.aborted) throw new CommunityError(401);
      return result;
    },
    getNextPageParam: (page) =>
      page.offset + page.limit < page.total
        ? page.offset + page.limit
        : undefined,
  });
}
export function assertCommunityCurrent(deps: RatingDeps) {
  if (!communityCurrent(deps)) throw new CommunityError(401);
}
export function communityIdentityOptions(deps: RatingDeps) {
  return queryOptions({
    queryKey: communityKeys.identity(deps.scope),
    retry: false,
    queryFn: async ({ signal }) => {
      assertCommunityCurrent(deps);
      const result = await communityClient.identity(deps.scope.userId, signal);
      assertCommunityCurrent(deps);
      return result;
    },
  });
}
export function communityOptions(
  deps: RatingDeps,
  id: number,
  sort: 'top' | 'latest',
) {
  return infiniteQueryOptions({
    queryKey: [...communityKeys.movie(deps.scope, id), sort],
    initialPageParam: 0,
    retry: false,
    queryFn: async ({ pageParam, signal }) => {
      assertCommunityCurrent(deps);
      let result;
      try {
        result = await communityClient.list(
          id,
          sort,
          pageParam,
          deps.scope.userId,
          signal,
        );
      } catch (error) {
        if (
          error instanceof CommunityError &&
          error.status === 401 &&
          deps.scope.userId &&
          communityCurrent(deps)
        )
          deps.invalidateIdentity(deps.scope);
        throw error;
      }
      assertCommunityCurrent(deps);
      if (signal.aborted) throw new CommunityError(401);
      return result;
    },
    getNextPageParam: (page) =>
      page.offset + page.limit < page.threadCount
        ? page.offset + page.limit
        : undefined,
  });
}
