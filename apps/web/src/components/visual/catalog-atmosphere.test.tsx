import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CatalogAtmosphere } from './catalog-atmosphere';

const state = vi.hoisted(() => ({
  disabled: false,
  running: true,
  fail: false,
  props: {} as Record<string, unknown>,
}));
vi.mock('@/state/motion-preference', () => ({
  useMotionPreference: () => ({ disabled: state.disabled }),
}));
vi.mock('./use-ambient-activity', () => ({
  useAmbientActivity: (_ref: unknown, _paused: boolean, disabled: boolean) => ({
    staticOnly: disabled,
    mount: !disabled,
    running: !disabled && state.running,
  }),
}));
vi.mock('next/dynamic', () => ({
  default: (load: () => unknown) => (props: Record<string, unknown>) => {
    if (state.fail) throw new Error('renderer failure');
    state.props = props;
    return (
      <div
        data-testid={load.toString().includes('Aurora') ? 'aurora' : 'silk'}
      />
    );
  },
}));
afterEach(() => {
  vi.useRealTimers();
  state.disabled = false;
  state.running = true;
  state.fail = false;
  vi.restoreAllMocks();
});
it('does not count time spent paused as renderer initialization failure', () => {
  vi.useFakeTimers();
  state.running = false;
  const view = render(<CatalogAtmosphere mode="silk" />);
  act(() => vi.advanceTimersByTime(15000));
  expect(view.container.firstChild).toHaveAttribute('data-status', 'loading');
  state.running = true;
  view.rerender(<CatalogAtmosphere mode="silk" />);
  act(() => vi.advanceTimersByTime(10000));
  expect(view.container.firstChild).toHaveAttribute('data-status', 'fallback');
});

it('selects the approved renderers, pauses offscreen and respects reduced motion', () => {
  const view = render(<CatalogAtmosphere mode="silk" />);
  expect(screen.getByTestId('silk')).toBeInTheDocument();
  expect(state.props).toMatchObject({
    speed: 0.8,
    color: '#69503e',
    paused: false,
  });
  view.rerender(<CatalogAtmosphere mode="aurora" />);
  expect(screen.getByTestId('aurora')).toBeInTheDocument();
  expect(state.props).toMatchObject({
    amplitude: 1.55,
    opacity: 0.53,
    paused: false,
  });
  state.running = false;
  view.rerender(<CatalogAtmosphere mode="aurora" />);
  expect(state.props.paused).toBe(true);
  state.disabled = true;
  view.rerender(<CatalogAtmosphere mode="aurora" />);
  expect(screen.queryByTestId('aurora')).not.toBeInTheDocument();
  expect(view.container.firstChild).toHaveAttribute('data-status', 'static');
});
it('retains the static fallback after renderer failure', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  state.fail = true;
  const view = render(<CatalogAtmosphere mode="aurora" />);
  expect(view.container.firstChild).toHaveAttribute('data-status', 'fallback');
});
it('accepts the Aurora readiness callback without recreating the renderer', () => {
  const view = render(<CatalogAtmosphere mode="aurora" />);
  const renderer = screen.getByTestId('aurora');
  act(() => (state.props.onStatus as (status: 'ready') => void)('ready'));
  expect(view.container.firstChild).toHaveAttribute('data-status', 'ready');
  expect(screen.getByTestId('aurora')).toBe(renderer);
});
