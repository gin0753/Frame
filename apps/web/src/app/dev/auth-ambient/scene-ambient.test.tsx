import { act, render, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { motionValue } from 'motion/react';
import { SceneAmbient } from './scene-ambient';

vi.stubGlobal('matchMedia', () => ({
  matches: true,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));

vi.mock('next/dynamic', () => ({
  default:
    () =>
    (props: {
      running?: boolean;
      speed?: number;
      enableMouseInteraction?: boolean;
    }) => (
      <canvas
        data-gallery-ready="true"
        data-running={String(props.running)}
        data-speed={String(props.speed)}
        data-interactive={String(props.enableMouseInteraction)}
      />
    ),
}));
vi.mock('@/components/visual/use-ambient-activity', () => ({
  useAmbientActivity: () => ({ mount: true, running: true, staticOnly: false }),
}));

it('keeps the OGL canvas across progress and scene reversal', () => {
  const progress = motionValue(0);
  const view = render(
    <SceneAmbient
      progress={progress}
      scene="dual-ogl"
      flow="orbital"
      starfield
      mode="login"
    />,
  );
  const canvas = view.container.querySelector('canvas');
  expect(canvas).not.toBeNull();
  act(() => progress.set(0.5));
  view.rerender(
    <SceneAmbient
      progress={progress}
      scene="dual-ogl"
      flow="orbital"
      starfield
      mode="register"
    />,
  );
  act(() => progress.set(0.2));
  expect(view.container.querySelector('canvas')).toBe(canvas);
});

it('prewarms Aurora and pauses hidden renderers across reversals', async () => {
  const progress = motionValue(0);
  const renderScene = (mode: 'login' | 'register') => (
    <SceneAmbient
      progress={progress}
      scene="soft-aurora"
      flow="orbital"
      starfield
      mode={mode}
    />
  );
  const view = render(renderScene('login'));
  const [ogl, aurora] = view.container.querySelectorAll('canvas');
  await waitFor(() =>
    expect(view.container.firstChild).toHaveAttribute(
      'data-aurora-status',
      'ready',
    ),
  );
  expect(aurora).toHaveAttribute('data-speed', '0');
  expect(aurora).toHaveAttribute('data-interactive', 'false');
  view.rerender(renderScene('register'));
  act(() => progress.set(0.5));
  expect(aurora).toHaveAttribute('data-speed', '0.3');
  expect(aurora).toHaveAttribute('data-interactive', 'false');
  act(() => progress.set(1));
  expect(ogl).toHaveAttribute('data-running', 'false');
  expect(aurora).toHaveAttribute('data-interactive', 'true');
  view.rerender(renderScene('login'));
  expect(aurora).toHaveAttribute('data-interactive', 'false');
  act(() => progress.set(0.5));
  expect(ogl).toHaveAttribute('data-running', 'true');
  expect(aurora).toHaveAttribute('data-speed', '0.3');
  act(() => progress.set(0));
  expect(aurora).toHaveAttribute('data-speed', '0');
  expect(view.container.querySelectorAll('canvas')[0]).toBe(ogl);
  expect(view.container.querySelectorAll('canvas')[1]).toBe(aurora);
});
