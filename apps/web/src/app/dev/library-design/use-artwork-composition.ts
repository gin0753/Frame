'use client';

import { useEffect, useState } from 'react';
import { allocateArtworkRows, type LibraryArtwork } from './library-artwork';

/** Visit-local only. Production account scoping remains a Stage 7.3 concern. */
export function useArtworkComposition(
  items: LibraryArtwork[],
  rowCount: number,
) {
  const key = JSON.stringify(items);
  const [composition, setComposition] = useState(() => ({
    seed: null as number | null,
    key,
    count: rowCount,
    rows: [] as LibraryArtwork[][],
  }));
  useEffect(() => {
    // Generate after hydration, outside React render. A fresh mount gets a new visit.
    const timer = window.setTimeout(() => {
      const seed = crypto.getRandomValues(new Uint32Array(1))[0];
      setComposition((current) => ({ ...current, seed }));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  if (
    composition.seed !== null &&
    (composition.key !== key ||
      composition.count !== rowCount ||
      !composition.rows.length)
  ) {
    setComposition({
      seed: composition.seed,
      key,
      count: rowCount,
      rows: allocateArtworkRows(
        items,
        rowCount,
        composition.rows,
        composition.seed,
      ),
    });
  }
  return composition;
}
