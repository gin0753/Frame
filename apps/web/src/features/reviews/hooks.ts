'use client';
import { useIsMutating, useQuery } from '@tanstack/react-query';
import type { ReviewHistoryQuery } from '@frame/contracts';
import { useJournal, useJournalDeps } from '../ratings/hooks';
import { ratingKeys } from '../ratings/queries';
import { executeReview, reviewHistoryOptions } from './queries';

export function useReview(id: number, readJournal = true) {
  const deps = useJournalDeps();
  const query = useJournal(id, readJournal);
  const pending =
    useIsMutating({
      mutationKey: ratingKeys.mutation(deps.scope, id),
      exact: true,
    }) > 0;
  return {
    ...query,
    pending,
    available: !!deps.scope.userId,
    save: (body: string | null) => executeReview(deps, id, body),
  };
}
export function useReviewsHistory(query: ReviewHistoryQuery) {
  const deps = useJournalDeps();
  return useQuery({
    ...reviewHistoryOptions(deps, query),
    enabled: !!deps.scope.userId,
    placeholderData: (previous, previousQuery) =>
      !!deps.scope.userId &&
      ratingKeys
        .reviews(deps.scope)
        .every((part, index) => previousQuery?.queryKey[index] === part)
        ? previous
        : undefined,
  });
}
