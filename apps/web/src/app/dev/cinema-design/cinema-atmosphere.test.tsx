import { act, fireEvent, render as renderBase } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CinemaAtmosphere } from './cinema-atmosphere';
import { StateProvider } from '@/state/provider';

const render = (ui: React.ReactNode) =>
  renderBase(ui, { wrapper: StateProvider });

const activity = vi.hoisted(() => ({
  mount: true,
  running: true,
  staticOnly: false,
}));
const native = vi.hoisted(() => ({ ready: true }));
vi.mock('@/components/visual/use-ambient-activity', () => ({
  useAmbientActivity: () => activity,
}));
vi.mock('next/dynamic', () => ({
  default: () =>
    function Renderer({
      paused,
      onStatus,
    }: {
      paused: boolean;
      onStatus?: (status: 'ready') => void;
    }) {
      useEffect(() => {
        if (native.ready) onStatus?.('ready');
      }, [onStatus]);
      return (
        <canvas
          data-paused={paused}
          data-gallery-ready={!onStatus && native.ready ? 'true' : undefined}
        />
      );
    },
}));
beforeEach(() => {
  activity.mount = true;
  activity.running = true;
  activity.staticOnly = false;
  native.ready = true;
});
afterEach(() => {
  vi.useRealTimers();
});

it('mounts one page-specific renderer and preserves it while offscreen/hidden', () => {
  const view = render(
    <CinemaAtmosphere mode="silk" compact={false} quiet={false} />,
  );
  const canvas = view.container.querySelector('canvas');
  expect(canvas).toHaveAttribute('data-paused', 'false');
  activity.running = false;
  view.rerender(<CinemaAtmosphere mode="silk" compact quiet={false} />);
  expect(view.container.querySelector('canvas')).toBe(canvas);
  expect(canvas).toHaveAttribute('data-paused', 'true');
  view.rerender(<CinemaAtmosphere mode="aurora" compact quiet={false} />);
  expect(view.container.querySelectorAll('canvas')).toHaveLength(1);
});

it('keeps the native Aurora ready callback authoritative beyond the initialization timeout', () => {
  vi.useFakeTimers();
  const view = render(<CinemaAtmosphere mode="aurora" compact quiet={false} />);
  act(() => vi.advanceTimersByTime(11000));
  expect(
    view.container.querySelector('[data-cinema-atmosphere]'),
  ).toHaveAttribute('data-status', 'ready');
  expect(view.container.querySelectorAll('canvas')).toHaveLength(1);
});

it('retires initialization failures and preserves the warm static underlay on context loss', () => {
  vi.useFakeTimers();
  native.ready = false;
  const view = render(<CinemaAtmosphere mode="silk" compact quiet={false} />);
  act(() => vi.advanceTimersByTime(10000));
  expect(view.container.querySelector('canvas')).toBeNull();
  expect(
    view.container.querySelector('[data-cinema-atmosphere]'),
  ).toHaveAttribute('data-status', 'fallback');
  native.ready = true;
  view.rerender(<CinemaAtmosphere mode="aurora" compact quiet={false} />);
  fireEvent(
    view.container.querySelector('canvas')!,
    new Event('webglcontextlost', { bubbles: false, cancelable: true }),
  );
  expect(view.container.querySelector('canvas')).toBeNull();
  expect(
    view.container.querySelector('[data-cinema-atmosphere]'),
  ).toHaveAttribute('data-status', 'fallback');
});

it('does not mount animated renderers for static and reduced-motion presentations', () => {
  const view = render(<CinemaAtmosphere mode="static" compact quiet={false} />);
  expect(view.container.querySelector('canvas')).toBeNull();
  activity.mount = false;
  activity.staticOnly = true;
  activity.running = false;
  view.rerender(<CinemaAtmosphere mode="aurora" compact={false} quiet />);
  expect(view.container.querySelector('canvas')).toBeNull();
  expect(
    view.container.querySelector('[data-cinema-atmosphere]'),
  ).toHaveAttribute('data-status', 'static');
});
