'use client';
import {
  useMutation,
  useIsMutating,
  type InfiniteData,
  type QueryFilters,
} from '@tanstack/react-query';
import type {
  communityListSchema,
  communityReplyListSchema,
} from '@frame/contracts';
import type { RatingDeps } from '../ratings/queries';
import {
  communityClient,
  CommunityError,
  type CommunityReview,
} from './client';
import {
  assertCommunityCurrent,
  communityCurrent,
  communityKeys,
} from './queries';

type List = ReturnType<typeof communityListSchema.parse>;
const reviewFilter = (deps: RatingDeps, movieId: number) => {
  const prefix = communityKeys.movie(deps.scope, movieId);
  return {
    queryKey: prefix,
    predicate: (query: { queryKey: readonly unknown[] }) =>
      query.queryKey.length === prefix.length + 1,
  };
};
function mapReviews(
  data: InfiniteData<List>,
  update: (review: CommunityReview) => CommunityReview,
): InfiniteData<List> {
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map(update),
      viewerReview: page.viewerReview
        ? (update(page.viewerReview) as List['viewerReview'])
        : null,
    })),
  };
}
export function updateCommunityReviews(
  deps: RatingDeps,
  movieId: number,
  update: (review: CommunityReview) => CommunityReview,
) {
  deps.client.setQueriesData<InfiniteData<List>>(
    reviewFilter(deps, movieId),
    (data) => data && mapReviews(data, update),
  );
}

export async function markCommunityReported(
  deps: RatingDeps,
  movieId: number,
  kind: 'REVIEW' | 'REPLY',
  targetId: string,
) {
  assertCommunityCurrent(deps);
  const filter: QueryFilters =
    kind === 'REVIEW'
      ? reviewFilter(deps, movieId)
      : { queryKey: [...communityKeys.movie(deps.scope, movieId), 'replies'] };
  const reads = deps.client
    .getQueryCache()
    .findAll(filter)
    .filter((query) => query.state.data === undefined)
    .map((query) => query.promise);
  await deps.client.cancelQueries({
    ...filter,
    predicate: (query) =>
      query.state.data !== undefined &&
      (!filter.predicate || filter.predicate(query)),
  });
  const apply = () => {
    if (!communityCurrent(deps)) return;
    if (kind === 'REVIEW') {
      updateCommunityReviews(deps, movieId, (row) =>
        row.id === targetId && row.state === 'PUBLISHED'
          ? { ...row, hasReported: true }
          : row,
      );
    } else {
      deps.client.setQueriesData<
        InfiniteData<ReturnType<typeof communityReplyListSchema.parse>>
      >(
        filter,
        (data) =>
          data && {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: page.items.map((row) =>
                row.id === targetId ? { ...row, hasReported: true } : row,
              ),
            })),
          },
      );
    }
  };
  apply();
  // Initial reads may have started before the report committed. Reconcile them
  // without cancelling their first load or issuing extra HTTP requests.
  for (const read of reads) void read?.then(apply, () => {});
}

export function useCommunityLike(
  deps: RatingDeps,
  movieId: number,
  reviewId: string,
) {
  const filter = reviewFilter(deps, movieId);
  const cachedFilter = {
    ...filter,
    predicate: (query: {
      queryKey: readonly unknown[];
      state: { data: unknown };
    }) => filter.predicate(query) && query.state.data !== undefined,
  };
  const mutationKey = [...communityKeys.root(deps.scope), 'like', reviewId];
  const pending = useIsMutating({ mutationKey }) > 0;
  const mutation = useMutation({
    mutationKey,
    mutationFn: async (liked: boolean) => {
      assertCommunityCurrent(deps);
      const result = await communityClient.like(
        reviewId,
        deps.scope.userId,
        liked,
      );
      assertCommunityCurrent(deps);
      return result;
    },
    onMutate: async (liked) => {
      await deps.client.cancelQueries(reviewFilter(deps, movieId));
      assertCommunityCurrent(deps);
      const previous = deps.client
        .getQueriesData<InfiniteData<List>>(reviewFilter(deps, movieId))
        .map(([key, data]) => {
          const review = data?.pages
            .flatMap((page) => page.items)
            .find((row) => row.id === reviewId);
          return {
            key,
            fields: review
              ? { likeCount: review.likeCount, isLiked: review.isLiked }
              : undefined,
          };
        });
      updateCommunityReviews(deps, movieId, (review) => {
        if (review.id !== reviewId || review.state === 'DELETED') return review;
        return {
          ...review,
          isLiked: liked,
          likeCount: Math.max(
            0,
            review.likeCount + Number(liked) - Number(review.isLiked),
          ),
        };
      });
      return previous;
    },
    onSuccess: async (result) => {
      if (!communityCurrent(deps)) return;
      // A newly selected sort may still be making its first read. Let it
      // finish, then reconcile engagement without changing its server order.
      const initialReads = deps.client
        .getQueryCache()
        .findAll(filter)
        .filter((query) => query.state.data === undefined)
        .map((query) => query.promise);
      const completedMutation = deps.client
        .getMutationCache()
        .findAll({ mutationKey })
        .at(-1);
      const apply = () => {
        if (
          !communityCurrent(deps) ||
          deps.client.getMutationCache().findAll({ mutationKey }).at(-1) !==
            completedMutation
        )
          return;
        updateCommunityReviews(deps, movieId, (review) =>
          review.id === reviewId && review.state !== 'DELETED'
            ? {
                ...review,
                likeCount: result.likeCount,
                isLiked: result.isLiked,
              }
            : review,
        );
      };
      await deps.client.cancelQueries(cachedFilter);
      apply();
      for (const read of initialReads) void read?.then(apply, () => {});
    },
    onError: async (error, _liked, previous) => {
      if (!communityCurrent(deps)) return;
      await deps.client.cancelQueries(cachedFilter);
      if (!communityCurrent(deps)) return;
      for (const { key, fields } of previous ?? []) {
        if (fields)
          deps.client.setQueryData<InfiniteData<List>>(
            key,
            (data) =>
              data &&
              mapReviews(data, (review) =>
                review.id === reviewId && review.state !== 'DELETED'
                  ? { ...review, ...fields }
                  : review,
              ),
          );
      }
      if (error instanceof CommunityError && error.status === 401)
        deps.invalidateIdentity(deps.scope);
    },
    onSettled: () => {
      // Keep visible Top pages in place. The next explicit read uses fresh ranking.
      if (communityCurrent(deps))
        void deps.client.invalidateQueries({
          ...reviewFilter(deps, movieId),
          refetchType: 'none',
        });
    },
  });
  return {
    ...mutation,
    pending,
    toggle: (liked: boolean) => {
      if (!deps.client.isMutating({ mutationKey })) mutation.mutate(liked);
    },
  };
}
