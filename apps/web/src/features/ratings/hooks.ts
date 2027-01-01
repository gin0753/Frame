'use client';
import { useIsMutating, useQuery, useQueryClient } from '@tanstack/react-query';
import type { JournalHistoryQuery } from '@frame/contracts';
import { useAppStore } from '@/state/hooks';
import { useAuth } from '../auth/provider';
import {
  executeRating,
  historyOptions,
  movieOptions,
  ratingKeys,
  type RatingDeps,
} from './queries';
export function useJournalDeps(): RatingDeps {
  const { scope, invalidate } = useAuth();
  const store = useAppStore();
  return {
    client: useQueryClient(),
    scope: { userId: scope.userId ?? '', generation: scope.generation },
    currentScope: () => store.getState().auth.scope,
    invalidateIdentity: invalidate,
  };
}
export function useJournal(id: number, readJournal = true) {
  const deps = useJournalDeps();
  return useQuery({
    ...movieOptions(deps, id),
    enabled: !!deps.scope.userId && readJournal,
  });
}
export function useRating(id: number, readJournal = true) {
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
    save: (score: number | null) => executeRating(deps, id, score),
  };
}
export function useRatingsHistory(query: JournalHistoryQuery) {
  const deps = useJournalDeps();
  return useQuery({
    ...historyOptions(deps, query),
    enabled: !!deps.scope.userId,
    placeholderData: (previous, previousQuery) =>
      !!deps.scope.userId &&
      ratingKeys
        .histories(deps.scope)
        .every((part, index) => previousQuery?.queryKey[index] === part)
        ? previous
        : undefined,
  });
}
