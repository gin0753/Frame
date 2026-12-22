'use client';
import { useIsMutating, useQuery } from '@tanstack/react-query';
import type { UpdateGenrePreferencesRequest } from '@frame/contracts';
import { useJournalDeps } from '../ratings/hooks';
import {
  recommendationOptions,
  genrePreferenceOptions,
  executeGenrePreferences,
} from './queries';
import { recommendationKeys } from './keys';

export function useRecommendations(limit = 12) {
  const deps = useJournalDeps();
  return useQuery({
    ...recommendationOptions(deps, limit),
    enabled: !!deps.scope.userId,
  });
}
export function useGenrePreferences() {
  const deps = useJournalDeps();
  const query = useQuery({
    ...genrePreferenceOptions(deps),
    enabled: !!deps.scope.userId,
  });
  const pending =
    useIsMutating({
      mutationKey: recommendationKeys.save(deps.scope),
      exact: true,
    }) > 0;
  return {
    ...query,
    pending,
    available: !!deps.scope.userId,
    save: (input: UpdateGenrePreferencesRequest) =>
      executeGenrePreferences(deps, input),
  };
}
