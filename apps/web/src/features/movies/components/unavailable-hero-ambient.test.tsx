import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { UnavailableHeroAmbient } from './unavailable-hero-ambient';
const state = vi.hoisted(() => ({
  disabled: false,
  running: true,
  fail: false,
  props: {} as Record<string, unknown>,
}));
vi.mock('@/state/motion-preference', () => ({
  useMotionPreference: () => ({ disabled: state.disabled }),
}));
vi.mock('@/components/visual/use-ambient-activity', () => ({
  useAmbientActivity: (_ref: unknown, _paused: boolean, disabled: boolean) => ({
    staticOnly: disabled,
    mount: !disabled,
    running: !disabled && state.running,
  }),
}));
vi.mock('next/dynamic', () => ({
  default: () => (props: Record<string, unknown>) => {
    if (state.fail) throw new Error('renderer unavailable');
    state.props = props;
    return <canvas data-testid="silk" />;
  },
}));
afterEach(() => {
  state.disabled = false;
  state.running = true;
  state.fail = false;
  vi.restoreAllMocks();
});
it('pauses when inactive and retires the renderer on context loss', () => {
  const view = render(<UnavailableHeroAmbient />);
  expect(view.container.firstChild).toHaveAttribute('aria-hidden', 'true');
  state.running = false;
  view.rerender(<UnavailableHeroAmbient />);
  expect(state.props.paused).toBe(true);
  fireEvent(
    screen.getByTestId('silk'),
    new Event('webglcontextlost', { cancelable: true }),
  );
  expect(screen.queryByTestId('silk')).toBeNull();
  expect(view.container.firstChild).toHaveAttribute('data-status', 'fallback');
});
it('uses the approved amethyst settings and retires the renderer for reduced motion', () => {
  const view = render(<UnavailableHeroAmbient />);
  expect(state.props).toMatchObject({
    scale: 1,
    speed: 5,
    color: '#5227FF',
    sheen: 0.4375,
    paused: false,
  });
  expect(screen.getByTestId('silk').parentElement).toHaveStyle({
    filter: 'saturate(0.75)',
  });
  state.disabled = true;
  view.rerender(<UnavailableHeroAmbient />);
  expect(screen.queryByTestId('silk')).toBeNull();
  expect(view.container.firstChild).toHaveAttribute('data-status', 'static');
});
it('keeps a static fallback when the renderer fails', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  state.fail = true;
  const view = render(<UnavailableHeroAmbient />);
  expect(view.container.firstChild).toHaveAttribute('data-status', 'fallback');
});
