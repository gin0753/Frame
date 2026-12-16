export type LibraryArtwork = {
  movieId: string;
  src: string;
  fallbackSrc?: string;
  alt?: string;
};

/** A seeded identity rank makes composition independent of source/foreground order. */
function rank(movieId: string, seed: number) {
  let value = seed ^ 2166136261;
  for (let i = 0; i < movieId.length; i++)
    value = Math.imul(value ^ movieId.charCodeAt(i), 16777619);
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return (value ^ (value >>> 16)) >>> 0;
}

export function selectCollectionArtwork(
  movies: readonly {
    movieId: string;
    backdrop?: string;
    poster?: string;
    watchlist: boolean;
    favorites: boolean;
    watched: boolean;
  }[],
) {
  return deduplicateMovieArtwork(
    movies
      .filter((movie) => movie.watchlist || movie.favorites || movie.watched)
      .sort((a, b) => Number(Boolean(b.backdrop)) - Number(Boolean(a.backdrop)))
      .map((movie) => ({
        movieId: movie.movieId,
        src: movie.backdrop || movie.poster || '',
        fallbackSrc: movie.backdrop && movie.poster ? movie.poster : undefined,
        alt: '',
      })),
  );
}

export function deduplicateMovieArtwork(items: readonly LibraryArtwork[]) {
  const byMovie = new Map<string, LibraryArtwork>();
  for (const item of items) {
    if (item.movieId && item.src && !byMovie.has(item.movieId))
      byMovie.set(item.movieId, item);
  }
  return [...byMovie.values()].sort((a, b) =>
    a.movieId < b.movieId ? -1 : a.movieId > b.movieId ? 1 : 0,
  );
}

/** Share a small inventory across rows before repeating each row's cycle. */
export function expandSmallArtworkRows(rows: readonly LibraryArtwork[][]) {
  const unique = new Set(rows.flat().map((item) => item.movieId));
  if (unique.size < 3 || unique.size > 6) return rows;
  return rows.map((row, index) => {
    const seen = new Set<string>();
    const result: LibraryArtwork[] = [];
    for (let offset = 0; offset < rows.length; offset++) {
      for (const item of rows[(index + offset) % rows.length]) {
        if (!seen.has(item.movieId)) {
          seen.add(item.movieId);
          result.push(item);
        }
      }
    }
    return result;
  });
}

/** Disjoint, balanced row inventories. Existing movies keep their row when the
 * available library changes; new movies enter the shortest row deterministically.
 * Only an inventory smaller than the row count needs to share across rows.
 */
export function allocateArtworkRows(
  items: readonly LibraryArtwork[],
  rowCount: number,
  previous: readonly (readonly LibraryArtwork[])[] = [],
  seed = 0,
) {
  const unique = deduplicateMovieArtwork(items).sort(
    (a, b) =>
      rank(a.movieId, seed) - rank(b.movieId, seed) ||
      a.movieId.localeCompare(b.movieId),
  );
  const available = new Map(unique.map((item) => [item.movieId, item]));
  const used = new Set<string>();
  const rows = Array.from(
    { length: Math.max(1, Math.round(rowCount)) },
    () => [] as LibraryArtwork[],
  );
  if (previous.length === rows.length) {
    previous.forEach((row, r) =>
      row.forEach((item) => {
        const current = available.get(item.movieId);
        if (current && !used.has(item.movieId)) {
          rows[r].push(current);
          used.add(item.movieId);
        }
      }),
    );
  }
  for (const item of unique) {
    if (used.has(item.movieId)) continue;
    const shortest = rows.reduce(
      (best, row, r) =>
        row.length < rows[best].length ||
        (row.length === rows[best].length &&
          Math.abs(r - (rows.length - 1) / 2) <
            Math.abs(best - (rows.length - 1) / 2))
          ? r
          : best,
      0,
    );
    rows[shortest].push(item);
  }
  if (!unique.length) return rows;
  // A whole row can disappear after removals. Move only enough survivors to
  // fill it before sharing identities that are still available elsewhere.
  for (const row of rows.filter((row) => !row.length)) {
    const donor = rows.reduce((best, candidate) =>
      candidate.length > best.length ? candidate : best,
    );
    if (donor.length > 1) row.push(donor.pop()!);
  }
  // For fewer movies than rows, extend outward from populated rows and avoid
  // their neighbours where possible instead of repeating an adjacent movie.
  while (rows.some((row) => !row.length)) {
    const r = rows.findIndex(
      (row, index) =>
        !row.length && (rows[index - 1]?.length || rows[index + 1]?.length),
    );
    const score = (item: LibraryArtwork) =>
      [rows[r - 1], rows[r + 1]].reduce(
        (n, row) =>
          n +
          Number(row?.some((other) => other.movieId === item.movieId) ?? false),
        0,
      );
    rows[r].push(
      unique.reduce((best, item) => (score(item) < score(best) ? item : best)),
    );
  }
  return rows;
}
