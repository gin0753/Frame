'use client';

import {
  useIsMutating,
  useMutationState,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  LibraryCollectionQuery,
  LibraryPatch,
  LibraryRemoval,
} from '@frame/contracts';
import { useAppStore } from '@/state/hooks';
import { useAuth } from '../auth/provider';
import { useMembershipBatcher } from './provider';
import { LibraryError } from './client';
import {
  collectionOptions,
  displayedMembership,
  executePatch,
  executeRemoval,
  isCurrent,
  libraryKeys,
  membershipOptions,
  type PatchIntent,
  type LibraryDependencies,
} from './queries';
import type { Membership } from './batch';

export type MembershipState = {
  tmdbMovieId: number;
  status: 'unknown' | 'loading' | 'confirmed' | 'pending' | 'error';
  value?: Membership;
  error?: LibraryError;
  readError?: LibraryError;
  pendingFields?: (keyof LibraryPatch)[];
};
function useDependencies(): LibraryDependencies {
  const { scope, invalidate } = useAuth();
  const store = useAppStore();
  return {
    client: useQueryClient(),
    scope: { userId: scope.userId ?? '', generation: scope.generation },
    currentScope: () => store.getState().auth.scope,
    invalidateIdentity: invalidate,
    batch: useMembershipBatcher(),
  };
}

export function useLibraryMemberships(ids: number[]) {
  const deps = useDependencies();
  const locked =
    useIsMutating({ mutationKey: libraryKeys.bulk(deps.scope) }) > 0;
  const available = !!deps.scope.userId;
  const unique = [...new Set(ids)];
  const queries = useQueries({
    queries: unique.map((id) => ({
      ...membershipOptions(deps, id),
      enabled: available,
    })),
  });
  const mutations = useMutationState({
    filters: { mutationKey: libraryKeys.patches(deps.scope) },
    select: (mutation) => ({
      intent: mutation.state.variables as PatchIntent,
      status: mutation.state.status,
      error: mutation.state.error as LibraryError | null,
    }),
  });
  const items: MembershipState[] = unique.map((id, index) => {
    const query = queries[index];
    const operations = mutations.filter(
      (mutation) => mutation.intent.id === id,
    );
    const pending = operations.filter(
      (mutation) => mutation.status === 'pending',
    );
    const latest = operations.at(-1);
    const error =
      latest?.status === 'error'
        ? (latest.error ?? undefined)
        : query.error instanceof LibraryError
          ? query.error
          : undefined;
    return {
      tmdbMovieId: id,
      status: !available
        ? 'unknown'
        : pending.length
          ? 'pending'
          : error
            ? 'error'
            : query.data
              ? 'confirmed'
              : query.isFetching
                ? 'loading'
                : 'unknown',
      value: available
        ? displayedMembership(
            query.data,
            pending.map((mutation) => mutation.intent),
          )
        : undefined,
      error: available ? error : undefined,
      readError:
        available && query.error instanceof LibraryError
          ? query.error
          : undefined,
      pendingFields: available
        ? pending.flatMap(
            ({ intent }) => Object.keys(intent.patch) as (keyof LibraryPatch)[],
          )
        : [],
    };
  });
  return {
    available,
    locked,
    items,
    mutate: (id: number, patch: LibraryPatch) => executePatch(deps, id, patch),
    retryReads: async () => {
      if (!isCurrent(deps)) throw new LibraryError('unauthenticated');
      await Promise.all(
        queries
          .filter((query) => query.isError)
          .map((query) =>
            query.refetch({ throwOnError: true, cancelRefetch: false }),
          ),
      );
    },
    retry: async () => {
      if (!isCurrent(deps)) throw new LibraryError('unauthenticated');
      for (const id of unique)
        for (const mutation of deps.client.getMutationCache().findAll({
          mutationKey: libraryKeys.patch(deps.scope, id),
          exact: true,
          status: 'error',
        }))
          deps.client.getMutationCache().remove(mutation);
      await Promise.all(
        queries.map((query) => query.refetch({ throwOnError: true })),
      );
    },
  };
}
export function useLibraryMembership(id: number) {
  const result = useLibraryMemberships([id]);
  return {
    ...result.items[0],
    available: result.available,
    locked: result.locked,
    mutate: (patch: LibraryPatch) => result.mutate(id, patch),
    retry: result.retry,
  };
}
export function useLibraryCollection(query: LibraryCollectionQuery) {
  const deps = useDependencies();
  const available = !!deps.scope.userId;
  const result = useQuery({
    ...collectionOptions(deps, query),
    enabled: available,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === deps.scope.userId &&
      previousQuery.queryKey[3] === deps.scope.generation &&
      (previousQuery.queryKey[5] as LibraryCollectionQuery)?.collection ===
        query.collection
        ? previous
        : undefined,
  });
  const memberships = useLibraryMemberships(
    result.data?.items.map((item) => item.tmdbMovieId) ?? [],
  );
  const pending = useIsMutating({
    mutationKey: libraryKeys.patches(deps.scope),
  });
  return {
    available,
    status: !available
      ? ('unknown' as const)
      : result.isError
        ? ('error' as const)
        : result.isPlaceholderData
          ? ('updating' as const)
          : result.isPending
            ? ('loading' as const)
            : ('confirmed' as const),
    fetching: available && result.isFetching,
    error:
      available && result.error instanceof LibraryError
        ? result.error
        : undefined,
    stale: available && (result.isStale || pending > 0),
    placeholder: result.isPlaceholderData,
    data:
      available && result.data
        ? {
            ...result.data,
            items: result.data.items.map((item, index) => ({
              ...item,
              membership: memberships.items[index],
            })),
          }
        : undefined,
    retry: async () => {
      if (!isCurrent(deps)) throw new LibraryError('unauthenticated');
      await result.refetch({ throwOnError: true });
    },
  };
}

export function useLibraryRemoval() {
  const deps = useDependencies();
  const busy = useIsMutating({ mutationKey: libraryKeys.root(deps.scope) }) > 0;
  const pending =
    useIsMutating({ mutationKey: libraryKeys.bulk(deps.scope) }) > 0;
  return {
    pending,
    busy,
    remove: (input: LibraryRemoval) => executeRemoval(deps, input),
  };
}
