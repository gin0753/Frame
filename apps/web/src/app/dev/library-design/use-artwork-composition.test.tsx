import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useArtworkComposition } from './use-artwork-composition';

describe('visit-local artwork composition', () => {
  it('initializes after hydration and retains the seed and matrix for ordinary re-renders', async () => {
    const items = Array.from({ length: 19 }, (_, i) => ({
      movieId: `film-${i}`,
      src: `/art/${i}.webp`,
    }));
    const { result, rerender } = renderHook(
      ({ items }) => useArtworkComposition(items, 3),
      { initialProps: { items } },
    );
    expect(result.current.seed).toBeNull();
    await waitFor(() => expect(result.current.seed).not.toBeNull());
    const original = result.current;
    act(() => rerender({ items: items.map((item) => ({ ...item })) }));
    expect(result.current).toBe(original);
    act(() => rerender({ items: items.slice(1) }));
    expect(result.current.seed).toBe(original.seed);
    for (const [r, row] of original.rows.entries()) {
      expect(result.current.rows[r]).toEqual(
        row.filter((item) => item.movieId !== 'film-0'),
      );
    }
  });
});
