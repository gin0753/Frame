'use client';
import { useIsMutating, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import type { UpdateGenrePreferencesRequest } from '@frame/contracts';
import { useJournalDeps } from '../ratings/hooks';
import {
  recommendationOptions,
  genrePreferenceOptions,
  executeGenrePreferences,
} from './queries';
import { recommendationKeys } from './keys';

export function useRecommendations(
  limit = 12,
  excludeIds: readonly number[] = [],
  sourcePage = 1,
) {
  const deps = useJournalDeps();
  const {
    client,
    scope: { userId, generation },
  } = deps;
  const token = [...excludeIds].sort((a, b) => a - b).join(',');
  const queryKey = useMemo(
    () =>
      recommendationKeys.list(
        { userId, generation },
        limit,
        token ? token.split(',').map(Number) : [],
        sourcePage,
      ),
    [userId, generation, limit, token, sourcePage],
  );
  const query = useQuery({
    ...recommendationOptions(deps, limit, excludeIds, sourcePage),
    queryKey,
    enabled: !!deps.scope.userId,
  });
  // Retain normal initial-query freshness, but no archive of prior selections.
  useEffect(
    () => () => {
      if (token || sourcePage > 1)
        queueMicrotask(() =>
          client.removeQueries({ queryKey, exact: true, type: 'inactive' }),
        );
    },
    [client, queryKey, token, sourcePage],
  );
  return {
    ...query,
    requestSelection: async (
      ids: readonly number[],
      signal: AbortSignal,
      page = sourcePage,
    ) => {
      const options = recommendationOptions(deps, limit, ids, page);
      const cancel = () => {
        void client.cancelQueries({ queryKey: options.queryKey, exact: true });
        client.removeQueries({
          queryKey: options.queryKey,
          exact: true,
          type: 'inactive',
        });
      };
      signal.throwIfAborted();
      signal.addEventListener('abort', cancel, { once: true });
      let keep = false;
      try {
        await client.cancelQueries({ queryKey, exact: true });
        signal.throwIfAborted();
        const result = await client.fetchQuery({ ...options, staleTime: 0 });
        signal.throwIfAborted();
        keep = result.items.length > 0;
        return result;
      } finally {
        signal.removeEventListener('abort', cancel);
        if (!keep || signal.aborted)
          client.removeQueries({
            queryKey: options.queryKey,
            exact: true,
            type: 'inactive',
          });
      }
    },
  };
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
