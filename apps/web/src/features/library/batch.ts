import type { z } from 'zod';
import type { libraryMembershipSchema } from '@frame/contracts';
import { libraryClient, LibraryError } from './client';

export type Membership = z.infer<typeof libraryMembershipSchema>;
export type LibraryScope = { userId: string; generation: number };
type Pending = {
  id: number;
  scope: LibraryScope;
  signal: AbortSignal;
  resolve: (value: Membership) => void;
  reject: (error: unknown) => void;
};

/** Transport batching only. TanStack owns cached data and in-flight query deduplication. */
export function createMembershipBatcher() {
  let pending: Pending[] = [];
  const send = async (group: Pending[]) => {
    const controller = new AbortController();
    const cancelIfUnused = () => {
      if (group.every((item) => item.signal.aborted)) controller.abort();
    };
    group.forEach((item) =>
      item.signal.addEventListener('abort', cancelIfUnused),
    );
    cancelIfUnused();
    try {
      const items = await libraryClient.memberships(
        [...new Set(group.map((item) => item.id))],
        group[0].scope.userId,
        controller.signal,
      );
      group.forEach((request) => {
        const item = items.find((value) => value.tmdbMovieId === request.id);
        if (item) request.resolve(item);
        else request.reject(new LibraryError('unavailable'));
      });
    } catch (error) {
      group.forEach((request) => request.reject(error));
    } finally {
      group.forEach((item) =>
        item.signal.removeEventListener('abort', cancelIfUnused),
      );
    }
  };
  const flush = () => {
    const groups = new Map<string, Pending[]>();
    const requests = pending;
    pending = [];
    for (const request of requests) {
      if (request.signal.aborted) {
        // Observer cleanup (including StrictMode replay) is not identity loss.
        // TanStack owns cancellation; only a server 401 may retire this scope.
        request.reject(new LibraryError('unavailable'));
        continue;
      }
      const key = JSON.stringify(request.scope);
      const group = groups.get(key) ?? [];
      group.push(request);
      groups.set(key, group);
    }
    for (const group of groups.values())
      for (let offset = 0; offset < group.length; offset += 100)
        void send(group.slice(offset, offset + 100));
  };
  return (id: number, scope: LibraryScope, signal: AbortSignal) =>
    new Promise<Membership>((resolve, reject) => {
      pending.push({ id, scope, signal, resolve, reject });
      if (pending.length === 1) queueMicrotask(flush);
    });
}
export type MembershipBatcher = ReturnType<typeof createMembershipBatcher>;
