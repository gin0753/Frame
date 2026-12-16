'use client';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/provider';
import { deriveArtwork, type ArtworkComposition } from './atmosphere-artwork';
import { useLibraryMemberships } from './hooks';

/** Local renderer input, not another server-state cache or membership store. */
export function useAtmosphereArtwork() {
  const client = useQueryClient();
  const { scope } = useAuth();
  const identity = `${scope.userId}:${scope.generation}`;
  const [composition, setComposition] = useState<
    ArtworkComposition & { identity: string }
  >({
    identity,
    sources: [],
    rows: [],
  });
  const current = composition.identity === identity && !!scope.userId;
  // The retained pool is an actual consumer of canonical membership state.
  // Bulk reset therefore revalidates these bounded IDs through the existing
  // batcher, including artwork outside the visible collection/page. Never use
  // optimistic membership projections to revoke artwork eligibility.
  useLibraryMemberships(
    current ? composition.sources.map((source) => Number(source.movieId)) : [],
  );
  useEffect(() => {
    if (!scope.userId) return;
    const activeScope = { userId: scope.userId, generation: scope.generation };
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    let current: ArtworkComposition = { sources: [], rows: [] };
    function update() {
      const next = deriveArtwork(client, activeScope, current, seed);
      if (next !== current) {
        current = next;
        setComposition({ ...next, identity });
      }
    }
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      const key = event.query.queryKey;
      if (
        key[0] === 'private' &&
        key[1] === 'library' &&
        key[2] === activeScope.userId &&
        key[3] === activeScope.generation
      )
        update();
    });
    update();
    return () => {
      unsubscribe();
    };
  }, [client, scope.userId, scope.generation, identity]);
  // Synchronous boundary: no previous-account artwork even before effect cleanup.
  return current ? composition.rows : [];
}
