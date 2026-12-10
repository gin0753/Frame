import { act, render, waitFor } from '@testing-library/react';
import { motionValue } from 'motion/react';
import { afterEach, expect, it, vi } from 'vitest';
import { orbitalNebulaFragment } from '@/components/visual/nebula-v3-shader';
import { AuthAmbient } from './auth-ambient';

const state = vi.hoisted(() => ({
  mount: true,
  running: true,
  props: [] as Record<string, unknown>[],
}));
vi.mock('@/components/visual/use-ambient-activity', () => ({
  useAmbientActivity: () => ({
    mount: state.mount,
    running: state.running,
    staticOnly: !state.mount,
  }),
}));
vi.mock('next/dynamic', () => ({
  default: () => (props: Record<string, unknown>) => {
    state.props.push(props);
    return (
      <canvas
        data-gallery-ready="true"
        data-ogl={String('fragmentSource' in props)}
        data-running={String(props.running)}
        data-speed={String(props.speed)}
        data-interactive={String(props.enableMouseInteraction)}
      />
    );
  },
}));
vi.stubGlobal('matchMedia', () => ({
  matches: true,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));
afterEach(() => {
  state.mount = true;
  state.running = true;
  state.props = [];
});

it('uses the selected settings, preserves canvases, and gates pointer and activity across reversal', async () => {
  const progress = motionValue(0);
  const view = render(
    <AuthAmbient progress={progress} mode="login" travelling={false} />,
  );
  await waitFor(() =>
    expect(view.container.firstChild).toHaveAttribute(
      'data-aurora-status',
      'ready',
    ),
  );
  const [ogl, aurora] = view.container.querySelectorAll('canvas');
  const nebula = state.props.find((p) => p.fragmentSource);
  expect(nebula?.fragmentSource).toBe(orbitalNebulaFragment);
  expect(nebula?.settings).toEqual({
    speed: 0.35,
    intensity: 0.8,
    stars: 0.35,
    palette: 'indigo',
  });
  expect(state.props.find((p) => 'bandSpread' in p)).toMatchObject({
    bandSpread: 1,
    intro: false,
    clickPulse: false,
  });
  expect(aurora).toHaveAttribute('data-speed', '0');
  view.rerender(<AuthAmbient progress={progress} mode="register" travelling />);
  act(() => progress.set(0.5));
  expect(aurora).toHaveAttribute('data-interactive', 'false');
  expect(aurora).toHaveAttribute('data-speed', '0.3');
  act(() => progress.set(1));
  expect(aurora).toHaveAttribute('data-interactive', 'false');
  view.rerender(
    <AuthAmbient progress={progress} mode="register" travelling={false} />,
  );
  expect(ogl).toHaveAttribute('data-running', 'false');
  expect(aurora).toHaveAttribute('data-interactive', 'true');
  view.rerender(<AuthAmbient progress={progress} mode="login" travelling />);
  act(() => progress.set(0.5));
  expect(aurora).toHaveAttribute('data-interactive', 'false');
  expect(ogl).toHaveAttribute('data-running', 'true');
  expect(view.container.querySelectorAll('canvas')[0]).toBe(ogl);
  expect(view.container.querySelectorAll('canvas')[1]).toBe(aurora);
});

it('keeps the gradient without mounting canvases under reduced-motion policy', () => {
  state.mount = false;
  state.running = false;
  const view = render(
    <AuthAmbient progress={motionValue(0)} mode="login" travelling={false} />,
  );
  expect(view.container.querySelectorAll('canvas')).toHaveLength(0);
  expect(view.container.firstChild).toHaveAttribute(
    'data-aurora-interactive',
    'false',
  );
});

it('keeps the nebula visible if Aurora loses its context', async () => {
  const view = render(
    <AuthAmbient
      progress={motionValue(1)}
      mode="register"
      travelling={false}
    />,
  );
  await waitFor(() =>
    expect(view.container.firstChild).toHaveAttribute(
      'data-aurora-status',
      'ready',
    ),
  );
  const [nebula, aurora] = view.container.querySelectorAll('canvas');
  act(() => {
    aurora.dispatchEvent(
      new Event('webglcontextlost', { bubbles: true, cancelable: true }),
    );
  });
  expect(view.container.firstChild).toHaveAttribute(
    'data-aurora-status',
    'fallback',
  );
  expect(view.container.querySelectorAll('canvas')).toHaveLength(1);
  expect(view.container.querySelector('canvas')).toBe(nebula);
  expect(nebula.parentElement).toHaveStyle({ opacity: '1' });
});
