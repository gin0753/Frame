/* eslint-disable @next/next/no-img-element -- Lightweight test double for MovieArtwork. */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DetailBackdrop } from './detail-backdrop';
const state = vi.hoisted(() => ({
  disabled: false,
  running: true,
  fail: false,
  ready: true,
  props: {} as Record<string, unknown>,
}));
vi.mock('@/state/motion-preference', () => ({
  useMotionPreference: () => ({ disabled: state.disabled }),
}));
vi.mock('@/components/visual/use-ambient-activity', () => ({
  useAmbientActivity: (_ref: unknown, _paused: boolean, disabled: boolean) => ({
    staticOnly: disabled,
    running: !disabled && state.running,
  }),
}));
vi.mock('next/dynamic', () => ({
  default: () => (props: Record<string, unknown>) => {
    if (state.fail) throw new Error('renderer failed');
    state.props = props;
    return (
      <canvas
        data-testid="distortion"
        data-gallery-ready={state.ready ? 'true' : undefined}
      />
    );
  },
}));
vi.mock('@/features/movies/components/movie-artwork', () => ({
  MovieArtwork: ({
    artwork,
    onSettled,
  }: {
    artwork: { src: string };
    onSettled: () => void;
  }) => <img src={artwork.src} alt="" onLoad={onSettled} onError={onSettled} />,
}));
const artwork = {
  src: 'https://image.tmdb.org/t/p/w1280/one.jpg',
  width: 1280,
  height: 720,
};
beforeEach(() => {
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1440);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(672);
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(
    1920,
  );
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(
    1080,
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private callback: ResizeObserverCallback) {}
      observe() {
        this.callback([], this as unknown as ResizeObserver);
      }
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  state.disabled = false;
  state.running = true;
  state.fail = false;
  state.ready = true;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('uses the accepted parameters while retaining the still during initialization and rerenders', async () => {
  state.ready = false;
  const view = render(<DetailBackdrop artwork={artwork} />);
  expect(view.container.querySelector('img')).toBeInTheDocument();
  fireEvent.load(view.container.querySelector('img')!);
  const canvas = screen.getByTestId('distortion');
  expect(canvas.parentElement).toHaveStyle({ opacity: '0' });
  expect(state.props).toMatchObject({
    imageSrc: `${artwork.src}?frame_webgl=1`,
    grid: 32,
    strength: 0.02,
    radius: 0.18,
    mode: 'drag',
    idle: 0,
    clickRipple: false,
  });
  view.rerender(<DetailBackdrop artwork={{ ...artwork }} />);
  expect(screen.getByTestId('distortion')).toBe(canvas);
});
it('falls back on context loss and respects reduced motion', () => {
  const view = render(<DetailBackdrop artwork={artwork} />);
  fireEvent.load(view.container.querySelector('img')!);
  fireEvent(
    screen.getByTestId('distortion'),
    new Event('webglcontextlost', { cancelable: true }),
  );
  expect(screen.queryByTestId('distortion')).toBeNull();
  expect(view.container.firstChild).toHaveAttribute('data-status', 'fallback');
  view.unmount();
  state.disabled = true;
  const reduced = render(<DetailBackdrop artwork={artwork} />);
  expect(reduced.container.firstChild).toHaveAttribute('data-status', 'static');
  expect(screen.queryByTestId('distortion')).toBeNull();
});
it('does not enhance missing artwork and cleans up when identity changes', async () => {
  const view = render(<DetailBackdrop key="one" artwork={artwork} />);
  fireEvent.load(view.container.querySelector('img')!);
  const old = screen.getByTestId('distortion');
  const other = { ...artwork, src: 'https://image.tmdb.org/t/p/w1280/two.jpg' };
  view.rerender(<DetailBackdrop key="two" artwork={other} />);
  expect(old.isConnected).toBe(false);
  expect(view.container.querySelector('img')).toHaveAttribute('src', other.src);
  fireEvent.load(view.container.querySelector('img')!);
  await waitFor(() =>
    expect(state.props.imageSrc).toBe(`${other.src}?frame_webgl=1`),
  );
  view.rerender(
    <DetailBackdrop
      key="missing"
      artwork={{ ...artwork, src: '/fallback.svg' }}
    />,
  );
  expect(screen.queryByTestId('distortion')).toBeNull();
});
it('falls back when the renderer fails or never becomes ready', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  state.fail = true;
  const view = render(<DetailBackdrop artwork={artwork} />);
  fireEvent.load(view.container.querySelector('img')!);
  expect(view.container.firstChild).toHaveAttribute('data-status', 'fallback');
  view.unmount();
  state.fail = false;
  state.ready = false;
  vi.useFakeTimers();
  const timeout = render(<DetailBackdrop artwork={artwork} />);
  fireEvent.load(timeout.container.querySelector('img')!);
  act(() => vi.advanceTimersByTime(10000));
  expect(timeout.container.firstChild).toHaveAttribute(
    'data-status',
    'fallback',
  );
});
it('keeps the artwork fallback when the provider image fails', () => {
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(
    0,
  );
  const view = render(<DetailBackdrop artwork={artwork} />);
  fireEvent.error(view.container.querySelector('img')!);
  expect(screen.queryByTestId('distortion')).toBeNull();
  expect(view.container.firstChild).toHaveAttribute('data-status', 'static');
});
