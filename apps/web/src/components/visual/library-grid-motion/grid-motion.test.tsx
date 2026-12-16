import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import GridMotion from './grid-motion';
import { allocateArtworkRows } from './library-artwork';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([3, 4, 5, 6])(
  'cycles through all %i small-pool films before repeating in every rendered row',
  (count) => {
    let resize!: () => void;
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1440);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(480);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    const films = Array.from({ length: count }, (_, i) => ({
      movieId: String(i + 1),
      src: `/${i + 1}.jpg`,
    }));
    const assigned = allocateArtworkRows(films, 3, [], 42);
    const view = render(<GridMotion rowArtwork={assigned} rows={3} />);
    act(() => resize());
    const rows = [...view.container.querySelectorAll('.grid-motion__row')];
    expect(rows).toHaveLength(3);
    rows.forEach((row, index) => {
      const ids = [...row.querySelectorAll('.grid-motion__tile')].map((tile) =>
        tile.getAttribute('data-movie-id'),
      );
      expect(new Set(ids.slice(0, count)).size).toBe(count);
      expect(ids.slice(0, assigned[index].length)).toEqual(
        assigned[index].map((film) => film.movieId),
      );
      for (let i = count; i < ids.length; i++)
        expect(ids[i]).toBe(ids[i - count]);
      for (let i = 1; i < ids.length; i++) expect(ids[i]).not.toBe(ids[i - 1]);
    });
    const before = rows.map((row) => row.getAttribute('data-movies'));
    view.rerender(<GridMotion rowArtwork={assigned} rows={3} />);
    expect(
      [...view.container.querySelectorAll('.grid-motion__row')].map((row) =>
        row.getAttribute('data-movies'),
      ),
    ).toEqual(before);
  },
);
it('pauses and cleans renderer resources without replacing its plane; artwork has one fallback attempt', () => {
  const frames = vi.fn(() => 1),
    cancel = vi.fn(),
    disconnect = vi.fn();
  let resize!: () => void;
  vi.stubGlobal('requestAnimationFrame', frames);
  vi.stubGlobal('cancelAnimationFrame', cancel);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1440);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(480);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect = disconnect;
    },
  );
  const failed = vi.fn();
  const rows = [1, 2, 3].map((id) => [
    {
      movieId: String(id),
      src: `/backdrop-${id}.jpg`,
      fallbackSrc: `/poster-${id}.jpg`,
    },
  ]);
  const view = render(
    <GridMotion rowArtwork={rows} rows={3} onArtworkError={failed} />,
  );
  act(() => resize());
  const plane = view.container.querySelector('.grid-motion__plane');
  expect(plane).not.toBeNull();
  expect(frames).toHaveBeenCalled();
  const image = view.container.querySelector('img')!;
  fireEvent.error(image);
  expect(image.getAttribute('src')).toBe('/poster-1.jpg');
  fireEvent.error(image);
  expect(failed).toHaveBeenCalledWith('1');
  view.rerender(
    <GridMotion rowArtwork={rows} rows={3} paused onArtworkError={failed} />,
  );
  expect(view.container.querySelector('.grid-motion__plane')).toBe(plane);
  expect(cancel).toHaveBeenCalledWith(1);
  const count = frames.mock.calls.length;
  view.rerender(
    <GridMotion rowArtwork={rows} rows={3} onArtworkError={failed} />,
  );
  expect(view.container.querySelector('.grid-motion__plane')).toBe(plane);
  expect(frames.mock.calls.length).toBeGreaterThan(count);
  view.unmount();
  expect(disconnect).toHaveBeenCalled();
});
