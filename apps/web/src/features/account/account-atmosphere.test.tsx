import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AccountAtmosphere } from './account-atmosphere';
const activity = vi.hoisted(() => ({
  mount: true,
  running: true,
  staticOnly: false,
}));
const renderer = vi.hoisted(() => vi.fn());
vi.mock('@/components/visual/use-ambient-activity', () => ({
  useAmbientActivity: (_ref: unknown, paused: boolean, disabled: boolean) => ({
    mount: activity.mount && !disabled,
    running: activity.running && !paused && !disabled,
    staticOnly: activity.staticOnly || disabled,
  }),
}));
vi.mock('next/dynamic', () => ({
  default: () =>
    function Renderer(props: {
      paused: boolean;
      onStatus: (status: 'ready' | 'fallback') => void;
    }) {
      renderer(props);
      const { paused, onStatus } = props;
      return (
        <div data-testid="aurora" data-paused={paused}>
          <button
            data-testid="renderer-ready"
            onClick={() => onStatus('ready')}
          >
            Ready
          </button>
          <button
            data-testid="renderer-failure"
            onClick={() => onStatus('fallback')}
          >
            Failure
          </button>
        </div>
      );
    },
}));
beforeEach(() => {
  renderer.mockClear();
  activity.mount = true;
  activity.running = true;
  activity.staticOnly = false;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
it('retires initialization that does not become ready within ten seconds', () => {
  vi.useFakeTimers();
  render(<AccountAtmosphere paused={false} enhanced />);
  act(() => vi.advanceTimersByTime(10000));
  expect(screen.queryByTestId('aurora')).not.toBeInTheDocument();
});
it('retains the accepted three-window slow-rendering fallback', () => {
  let next: FrameRequestCallback | undefined;
  vi.spyOn(performance, 'now').mockReturnValue(0);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    next = callback;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  render(<AccountAtmosphere paused={false} enhanced />);
  fireEvent.click(screen.getByTestId('renderer-ready'));
  for (const now of [1200, 3300, 5400]) act(() => next!(now));
  expect(screen.getByTestId('aurora')).toBeInTheDocument();
  act(() => next!(7500));
  expect(screen.queryByTestId('aurora')).not.toBeInTheDocument();
});
it('supports an explicitly static render without creating a renderer or motion control', () => {
  vi.stubEnv('NODE_ENV', 'production');
  render(<AccountAtmosphere paused={false} enhanced={false} />);
  expect(screen.queryByTestId('aurora')).not.toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
it.each(['development', 'production'])(
  'enables the accepted Aurora by default in %s',
  (environment) => {
    vi.stubEnv('NODE_ENV', environment);
    render(<AccountAtmosphere paused={false} />);
    expect(screen.getByTestId('aurora')).toHaveAttribute(
      'data-paused',
      'false',
    );
    expect(renderer).toHaveBeenLastCalledWith(
      expect.objectContaining({
        colorStops: ['#B39B7B', '#B47D50', '#805A40', '#754E43', '#25211F'],
        amplitude: 1.55,
        blend: 0.5,
        speed: 0.65,
        height: 0.63,
        scale: 1.7,
        glow: 0.85,
        brightness: 0.85,
        layers: 2,
        opacity: 0.53,
        dpr: 0.75,
        mouseInteraction: false,
        intro: false,
      }),
    );
  },
);
it('keeps the full static underlay for reduced motion and restarts readiness on restoration', () => {
  const { container, rerender } = render(
    <AccountAtmosphere paused={false} enhanced />,
  );
  fireEvent.click(screen.getByTestId('renderer-ready'));
  expect(container.querySelector('[data-status]')).toHaveAttribute(
    'data-status',
    'ready',
  );
  activity.staticOnly = true;
  activity.mount = false;
  rerender(<AccountAtmosphere paused={false} enhanced />);
  expect(screen.queryByTestId('aurora')).not.toBeInTheDocument();
  expect(container.querySelector('[data-status]')).toHaveAttribute(
    'data-status',
    'static',
  );
  activity.staticOnly = false;
  activity.mount = true;
  rerender(<AccountAtmosphere paused={false} enhanced />);
  expect(container.querySelector('[data-status]')).toHaveAttribute(
    'data-status',
    'loading',
  );
});
it('gated enhancement pauses for dialogs and visibility, respects disablement and falls back on context loss', () => {
  const host = document.createElement('nav');
  document.body.append(host);
  try {
    const { rerender, container, unmount } = render(
      <AccountAtmosphere paused={false} enhanced controlHost={host} />,
    );
    expect(screen.getByTestId('aurora')).toHaveAttribute(
      'data-paused',
      'false',
    );
    rerender(<AccountAtmosphere paused enhanced controlHost={host} />);
    expect(screen.getByTestId('aurora')).toHaveAttribute('data-paused', 'true');
    activity.running = false;
    rerender(<AccountAtmosphere paused={false} enhanced controlHost={host} />);
    expect(screen.getByTestId('aurora')).toHaveAttribute('data-paused', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Background motion' }));
    expect(screen.queryByTestId('aurora')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Background motion' }));
    fireEvent(
      container.querySelector('[data-status]')!,
      new Event('webglcontextlost', { bubbles: true }),
    );
    expect(screen.queryByTestId('aurora')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Background motion' }),
    ).toHaveTextContent('unavailable');
    unmount();
  } finally {
    host.remove();
  }
});
