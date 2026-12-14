import type { QueryClient } from '@tanstack/react-query';
import type { MovieSummary } from '@frame/contracts';
import { artwork } from '../movies/data/catalog-adapter';
import { libraryKeys } from './queries';
import type { LibraryScope, Membership } from './batch';
import {
  allocateArtworkRows,
  type LibraryArtwork,
} from '@/components/visual/library-grid-motion/library-artwork';

// Decorative, account/visit-local URLs only; never fetch or persist metadata.
// Query age/GC are not provider retention deadlines. The current contracts do
// not expose a timed artwork expiry; actual image failure retires unusable URLs
// in LibraryAtmosphere. Provider retention/release gates remain unchanged.
export const artworkLimit = 24;
export const artworkRows = 3;
type Source = LibraryArtwork & { backdrop: boolean };
export type ArtworkComposition = {
  sources: Source[];
  rows: LibraryArtwork[][];
};
const memberOfLibrary = (value: Membership) =>
  value.inWatchlist || value.isFavorite || value.isWatched;

function image(url: string | null, size: 'w500' | 'w1280') {
  // Reuse the production allowlist, without substituting unrelated filler.
  return artwork(url, size, { src: '', width: 1, height: 1 }).src;
}

/** Read only metadata already acquired by Library consumers for this scope.
 * Canonical memberships remain in Query; this contains decorative URLs only.
 */
export function deriveArtwork(
  client: QueryClient,
  scope: LibraryScope,
  previous: ArtworkComposition,
  seed: number,
): ArtworkComposition {
  const membership = (id: string) =>
    client.getQueryData<Membership>(libraryKeys.member(scope, Number(id)));
  const retained = previous.sources.filter((source) => {
    const member = membership(source.movieId);
    return !member || memberOfLibrary(member);
  });
  const candidates = new Map(
    retained.map((source) => [source.movieId, source]),
  );
  for (const query of client.getQueryCache().findAll({
    queryKey: libraryKeys.collections(scope),
  })) {
    const data = query.state.data as
      | { items: { tmdbMovieId: number; movie: MovieSummary | null }[] }
      | undefined;
    for (const entry of data?.items ?? []) {
      const movieId = String(entry.tmdbMovieId);
      const member = membership(movieId);
      if (!entry.movie || !member || !memberOfLibrary(member)) continue;
      const backdrop = image(entry.movie.backdropUrl, 'w1280');
      const poster = image(entry.movie.posterUrl, 'w500');
      if (!backdrop && !poster) continue;
      const old = candidates.get(movieId);
      // Keep an established image stable; only upgrade a poster to a backdrop.
      // A smaller, inactive, stale or removed Query cannot revoke the combined
      // account pool's previously acquired presentation inputs.
      if (old?.backdrop || (old && !backdrop)) continue;
      candidates.set(movieId, {
        movieId,
        src: backdrop || poster,
        fallbackSrc: backdrop && poster ? poster : undefined,
        alt: '',
        backdrop: !!backdrop,
      });
    }
  }
  // Preserve established inventories before filling spare capacity. The seeded
  // allocator preserves row placement and maximizes diversity without reshuffling.
  const sources = [...candidates.values()].slice(0, artworkLimit);
  const changed =
    sources.length !== previous.sources.length ||
    sources.some((item, i) => {
      const old = previous.sources[i];
      return (
        item.movieId !== old.movieId ||
        item.src !== old.src ||
        item.fallbackSrc !== old.fallbackSrc
      );
    });
  if (!changed) return previous;
  return {
    sources,
    rows: changed
      ? allocateArtworkRows(sources, artworkRows, previous.rows, seed)
      : previous.rows,
  };
}
