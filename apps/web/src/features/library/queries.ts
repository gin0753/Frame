import { queryOptions, type QueryClient } from '@tanstack/react-query';
import {
  libraryPatchSchema,
  type LibraryPatch,
  type LibraryCollectionQuery,
} from '@frame/contracts';
import type { AuthScope } from '../auth/slice';
import { libraryClient, LibraryError } from './client';
import type { LibraryScope, Membership, MembershipBatcher } from './batch';

export const libraryKeys = {
  root: (scope: LibraryScope) =>
    ['private', 'library', scope.userId, scope.generation] as const,
  member: (scope: LibraryScope, id: number) =>
    [...libraryKeys.root(scope), 'membership', id] as const,
  collections: (scope: LibraryScope) =>
    [...libraryKeys.root(scope), 'collection'] as const,
  collection: (scope: LibraryScope, query: LibraryCollectionQuery) =>
    [...libraryKeys.collections(scope), query] as const,
  patches: (scope: LibraryScope) =>
    [...libraryKeys.root(scope), 'patch'] as const,
  patch: (scope: LibraryScope, id: number) =>
    [...libraryKeys.patches(scope), id] as const,
};
export type LibraryDependencies = {
  client: QueryClient;
  scope: LibraryScope;
  currentScope: () => AuthScope;
  invalidateIdentity: (scope: AuthScope) => void;
  batch: MembershipBatcher;
};
export type PatchIntent = { id: number; patch: LibraryPatch };
export function isCurrent(deps: LibraryDependencies) {
  const active = deps.currentScope();
  return (
    !!active.userId &&
    active.userId === deps.scope.userId &&
    active.generation === deps.scope.generation
  );
}
function assertCurrent(deps: LibraryDependencies) {
  if (!isCurrent(deps)) throw new LibraryError('unauthenticated');
}
function failure(deps: LibraryDependencies, error: unknown) {
  const result =
    error instanceof LibraryError ? error : new LibraryError('unavailable');
  if (result.kind === 'unauthenticated' && isCurrent(deps))
    deps.invalidateIdentity(deps.scope);
  return result;
}
export function applyPatch(value: Membership, patch: LibraryPatch): Membership {
  return {
    ...value,
    ...patch,
    ...(patch.isWatched === false ? { viewedOn: null } : {}),
  };
}
export function legalPatch(value: Membership, patch: LibraryPatch) {
  const next = applyPatch(value, patch);
  return next.viewedOn === null || next.isWatched;
}
export function pendingPatches(deps: LibraryDependencies, id: number) {
  return deps.client
    .getMutationCache()
    .findAll({
      mutationKey: libraryKeys.patch(deps.scope, id),
      exact: true,
      status: 'pending',
    })
    .map((mutation) => mutation.state.variables as PatchIntent);
}
export function displayedMembership(
  confirmed: Membership | undefined,
  patches: PatchIntent[],
) {
  return (
    confirmed &&
    patches.reduce(
      (current, intent) =>
        legalPatch(current, intent.patch)
          ? applyPatch(current, intent.patch)
          : current,
      confirmed,
    )
  );
}
export function membershipOptions(deps: LibraryDependencies, id: number) {
  return queryOptions({
    queryKey: libraryKeys.member(deps.scope, id),
    queryFn: async ({ signal }) => {
      assertCurrent(deps);
      try {
        const value = await deps.batch(id, deps.scope, signal);
        assertCurrent(deps);
        return value;
      } catch (error) {
        throw failure(deps, error);
      }
    },
    retry: false,
  });
}
export function collectionOptions(
  deps: LibraryDependencies,
  query: LibraryCollectionQuery,
) {
  return queryOptions({
    queryKey: libraryKeys.collection(deps.scope, query),
    queryFn: async ({ signal }) => {
      assertCurrent(deps);
      const started = Date.now();
      try {
        const result = await libraryClient.collection(
          query,
          deps.scope.userId,
          signal,
        );
        assertCurrent(deps);
        if (signal.aborted) throw new LibraryError('unavailable');
        const items = result.items.map((item) => {
          const { inWatchlist, isFavorite, isWatched, viewedOn, ...entry } =
            item;
          const key = libraryKeys.member(deps.scope, item.tmdbMovieId);
          const state = deps.client.getQueryState(key);
          if (
            !deps.client.isMutating({
              mutationKey: libraryKeys.patch(deps.scope, item.tmdbMovieId),
            }) &&
            (!state || state.dataUpdatedAt <= started)
          ) {
            void deps.client.cancelQueries({ queryKey: key, exact: true });
            deps.client.setQueryData<Membership>(key, {
              tmdbMovieId: item.tmdbMovieId,
              inWatchlist,
              isFavorite,
              isWatched,
              viewedOn,
            });
          }
          return entry;
        });
        return { ...result, items };
      } catch (error) {
        throw failure(deps, error);
      }
    },
    retry: false,
  });
}

/** TanStack scopes own queues. Only Library invariants and ambiguous-write recovery live here. */
export function executePatch(
  deps: LibraryDependencies,
  id: number,
  input: LibraryPatch,
): Promise<void> {
  try {
    assertCurrent(deps);
  } catch (error) {
    return Promise.reject(error);
  }
  const parsed = libraryPatchSchema.safeParse(input);
  const displayed = displayedMembership(
    deps.client.getQueryData<Membership>(libraryKeys.member(deps.scope, id)),
    pendingPatches(deps, id),
  );
  if (!parsed.success || !displayed || !legalPatch(displayed, parsed.data))
    return Promise.reject(new LibraryError('validation'));
  const mutation = deps.client
    .getMutationCache()
    .build<void, LibraryError, PatchIntent, void>(deps.client, {
      mutationKey: libraryKeys.patch(deps.scope, id),
      scope: { id: JSON.stringify(libraryKeys.patch(deps.scope, id)) },
      retry: false,
      gcTime: 60_000,
      onMutate: async () => {
        await deps.client.cancelQueries({
          queryKey: libraryKeys.member(deps.scope, id),
          exact: true,
        });
        await deps.client.cancelQueries({
          queryKey: libraryKeys.collections(deps.scope),
        });
        await deps.client.invalidateQueries({
          queryKey: libraryKeys.collections(deps.scope),
          refetchType: 'none',
        });
      },
      mutationFn: async (intent) => {
        assertCurrent(deps);
        const confirmed = deps.client.getQueryData<Membership>(
          libraryKeys.member(deps.scope, id),
        );
        if (!confirmed) throw new LibraryError('unavailable');
        if (!legalPatch(confirmed, intent.patch))
          throw new LibraryError('validation');
        try {
          // Mutations are not cancellable in TanStack. Identity preconditions and
          // generation checks protect the owner and prevent obsolete publication.
          const next = await libraryClient.patch(
            id,
            intent.patch,
            deps.scope.userId,
            new AbortController().signal,
          );
          assertCurrent(deps);
          deps.client.setQueryData(libraryKeys.member(deps.scope, id), next);
        } catch (error) {
          assertCurrent(deps);
          const problem = failure(deps, error);
          if (problem.kind === 'ambiguous' && isCurrent(deps)) {
            // Clear uncertain data before the safe GET. If it fails, subsequent
            // queued intents have no confirmed state and cannot write.
            deps.client.removeQueries({
              queryKey: libraryKeys.member(deps.scope, id),
              exact: true,
            });
            try {
              await deps.client.fetchQuery({
                ...membershipOptions(deps, id),
                staleTime: 0,
              });
            } catch {
              /* Keep the write failure; queries expose recovery errors. */
            }
          }
          throw problem;
        }
      },
      onSettled: async () => {
        if (!isCurrent(deps)) return;
        await deps.client.invalidateQueries({
          queryKey: libraryKeys.collections(deps.scope),
          refetchType:
            deps.client.isMutating({
              mutationKey: libraryKeys.patches(deps.scope),
            }) === 1
              ? 'active'
              : 'none',
        });
      },
    });
  return mutation.execute({ id, patch: parsed.data });
}
