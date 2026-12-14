import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LibraryAtmosphere } from './library-atmosphere';
import {
  productionPersonalLibrarySideRay,
  personalLibrarySideRayRendererProps,
} from '@/components/visual/personal-library-side-ray-config';

const renderer = vi.hoisted(() => vi.fn());
const input = vi.hoisted(() => ({
  rows: [] as { movieId: string; src: string; fallbackSrc?: string }[][],
  disabled: false,
  fail: false,
}));
vi.mock('./use-atmosphere-artwork', () => ({
  useAtmosphereArtwork: () => input.rows,
}));
vi.mock('next/dynamic', () => ({
  default: (loader: () => unknown) => (props: object) => {
    const grid = loader.toString().includes('grid-motion');
    if (grid && input.fail) throw new Error('renderer failure');
    renderer(props);
    return <div data-testid={grid ? 'grid-motion' : 'side-ray'} />;
  },
}));
vi.mock('@/state/motion-preference', () => ({
  useMotionPreference: () => ({ disabled: input.disabled }),
}));
afterEach(() => {
  input.rows = [];
  input.disabled = false;
  input.fail = false;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it('uses the approved shader only for an active empty atmosphere and releases it for reduced motion', () => {
  let reduced = false;
  const listeners = new Set<() => void>();
  let intersect!: (entries: { isIntersecting: boolean }[]) => void;
  const disconnect = vi.fn();
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return reduced;
    },
    addEventListener: (_: string, listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) =>
      listeners.delete(listener),
  }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: typeof intersect) {
        intersect = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const view = render(<LibraryAtmosphere empty={false} />);
  act(() => intersect([{ isIntersecting: true }]));
  expect(screen.queryByTestId('side-ray')).not.toBeInTheDocument();
  view.rerender(<LibraryAtmosphere empty />);
  expect(screen.getByTestId('side-ray')).toBeInTheDocument();
  expect(renderer).toHaveBeenLastCalledWith(
    expect.objectContaining(
      personalLibrarySideRayRendererProps(productionPersonalLibrarySideRay),
    ),
  );
  act(() => {
    reduced = true;
    listeners.forEach((listener) => listener());
  });
  expect(screen.queryByTestId('side-ray')).not.toBeInTheDocument();
  expect(view.container.firstChild).toHaveAttribute(
    'data-library-atmosphere',
    'empty',
  );
  view.unmount();
  expect(disconnect).toHaveBeenCalledTimes(1);
  expect(listeners.size).toBe(0);
});

function activate() {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(
        private callback: (entries: { isIntersecting: boolean }[]) => void,
      ) {}
      observe() {
        this.callback([{ isIntersecting: true }]);
      }
      disconnect() {}
    },
  );
  input.rows = [1, 2, 3].map((id) => [
    { movieId: String(id), src: `/${id}.jpg` },
  ]);
}
it('keeps the renderer identity through populated navigation, revalidation and filtered no-results, while pausing loading', () => {
  activate();
  const view = render(<LibraryAtmosphere empty={false} populated />);
  const grid = screen.getByTestId('grid-motion');
  view.rerender(<LibraryAtmosphere empty={false} />);
  expect(screen.getByTestId('grid-motion')).toBe(grid);
  expect(renderer).toHaveBeenLastCalledWith(
    expect.objectContaining({ paused: true }),
  );
  view.rerender(<LibraryAtmosphere empty={false} populated />);
  expect(screen.getByTestId('grid-motion')).toBe(grid);
  expect(renderer).toHaveBeenLastCalledWith(
    expect.objectContaining({
      paused: false,
      rows: 3,
      speed: 5,
      angle: -8,
      gap: 8,
    }),
  );
  expect(screen.queryByTestId('side-ray')).toBeNull();
  view.rerender(<LibraryAtmosphere empty populated={false} />);
  expect(screen.queryByTestId('grid-motion')).toBeNull();
  expect(screen.getByTestId('side-ray')).toBeInTheDocument();
});
it('uses static fallback for sparse artwork, actual failure and shared reduced-motion preference', () => {
  activate();
  const view = render(<LibraryAtmosphere empty={false} populated />);
  view.rerender(<LibraryAtmosphere empty={false} populated failed />);
  expect(screen.queryByTestId('grid-motion')).toBeNull();
  expect(view.container.firstChild).toHaveAttribute(
    'data-library-atmosphere',
    'static',
  );
  input.rows = input.rows.slice(0, 2);
  view.rerender(<LibraryAtmosphere empty={false} populated />);
  expect(screen.queryByTestId('grid-motion')).toBeNull();
  input.disabled = true;
  view.rerender(<LibraryAtmosphere empty />);
  expect(screen.queryByTestId('side-ray')).toBeNull();
  expect(view.container.firstChild).toHaveAttribute(
    'data-library-atmosphere',
    'empty',
  );
});
it('recovers renderer exceptions to the static layer without altering empty presentation', () => {
  activate();
  input.fail = true;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const view = render(<LibraryAtmosphere empty={false} populated />);
  expect(screen.queryByTestId('grid-motion')).toBeNull();
  expect(view.container.firstChild).toHaveAttribute(
    'data-library-atmosphere',
    'static',
  );
  view.rerender(<LibraryAtmosphere empty />);
  expect(screen.getByTestId('side-ray')).toBeInTheDocument();
});

it('retires genuinely expired/unusable artwork after image fallback without confusing it with an empty collection', () => {
  activate();
  const view = render(<LibraryAtmosphere empty={false} populated />);
  expect(view.container.firstChild).toHaveAttribute(
    'data-library-artwork-count',
    '3',
  );
  const props = renderer.mock.lastCall![0] as {
    onArtworkError: (id: string) => void;
  };
  act(() => {
    for (const id of ['1', '2', '3']) props.onArtworkError(id);
  });
  expect(screen.queryByTestId('grid-motion')).toBeNull();
  expect(screen.queryByTestId('side-ray')).toBeNull();
  expect(view.container.firstChild).toHaveAttribute(
    'data-library-atmosphere',
    'static',
  );
  expect(view.container.firstChild).toHaveAttribute(
    'data-library-artwork-count',
    '0',
  );
});

it('selects single, diptych and grid from eligible identities, with empty precedence and static reduced motion', () => {
  activate();
  const all = input.rows;
  input.rows = all.slice(0, 1);
  const view = render(<LibraryAtmosphere empty={false} populated />);
  const mode = (value: string) =>
    expect(view.container.firstChild).toHaveAttribute(
      'data-library-atmosphere',
      value,
    );
  mode('single');
  const first = view.container.querySelector('img')!;
  input.rows = all.slice(0, 2);
  view.rerender(<LibraryAtmosphere empty={false} populated />);
  mode('diptych');
  expect(view.container.querySelectorAll('img')).toHaveLength(2);
  expect(
    [...view.container.querySelectorAll('img')].map((image) =>
      image.getAttribute('data-movie-id'),
    ),
  ).toEqual(['1', '2']);
  expect(view.container.querySelector('img')).toBe(first);
  input.rows = all;
  view.rerender(<LibraryAtmosphere empty={false} populated />);
  mode('grid');
  input.disabled = true;
  view.rerender(<LibraryAtmosphere empty={false} populated />);
  mode('diptych');
  input.disabled = false;
  input.rows = all.slice(0, 2);
  view.rerender(<LibraryAtmosphere empty={false} populated />);
  mode('diptych');
  input.rows = all.slice(0, 1);
  view.rerender(<LibraryAtmosphere empty={false} populated />);
  mode('single');
  view.rerender(<LibraryAtmosphere empty populated />);
  mode('empty');
  input.rows = [];
  view.rerender(<LibraryAtmosphere empty={false} populated />);
  mode('static');
});

it('uses poster fallback once, then retires failed static artwork without repeating the other film', () => {
  activate();
  input.rows = [
    [{ movieId: '1', src: '/one.jpg', fallbackSrc: '/poster.jpg' }],
    [{ movieId: '2', src: '/two.jpg' }],
  ];
  const view = render(<LibraryAtmosphere empty={false} populated />);
  const first = view.container.querySelector('img')!;
  fireEvent.error(first);
  expect(first.getAttribute('src')).toBe('/poster.jpg');
  fireEvent.error(first);
  expect(view.container.firstChild).toHaveAttribute(
    'data-library-atmosphere',
    'single',
  );
  expect(view.container.querySelectorAll('img')).toHaveLength(1);
  fireEvent.error(view.container.querySelector('img')!);
  expect(view.container.firstChild).toHaveAttribute(
    'data-library-atmosphere',
    'static',
  );
});
