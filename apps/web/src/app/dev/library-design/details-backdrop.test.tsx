import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DetailsBackdrop } from './details-backdrop';
import { detailsDistortionPresets } from './details-distortion-config';

const activity = vi.hoisted(() => ({
  mount: true,
  running: true,
  staticOnly: false,
}));
const renderer = vi.hoisted(() => ({ ready: true }));
vi.mock('@/components/visual/use-ambient-activity', () => ({
  useAmbientActivity: () => activity,
}));
vi.mock('next/dynamic', () => ({
  default: () =>
    function NativeRenderer() {
      return (
        <canvas data-gallery-ready={renderer.ready ? 'true' : undefined} />
      );
    },
}));
const loseContext = vi.fn();
beforeEach(() => {
  activity.mount = true;
  activity.running = true;
  activity.staticOnly = false;
  renderer.ready = true;
  loseContext.mockClear();
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1440);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(672);
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(
    1920,
  );
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(
    850,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    getExtension: () => ({ loseContext }),
  } as unknown as WebGL2RenderingContext);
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
});
afterEach(async () => {
  cleanup();
  await Promise.resolve();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const study = (src = '/images/films/charge-backdrop.webp') => (
  <DetailsBackdrop
    src={src}
    animated
    still={false}
    config={detailsDistortionPresets.standard}
  />
);

it('enhances an already-complete server-rendered image without another load event', async () => {
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
  const view = render(study());
  await waitFor(() =>
    expect(
      view.container.querySelector('[data-details-backdrop]'),
    ).toHaveAttribute('data-status', 'ready'),
  );
  expect(view.container.querySelector('canvas')).not.toBeNull();
});

it('keeps the static image through initialization and retires a lost renderer', async () => {
  const view = render(study());
  const image = view.container.querySelector('img')!;
  fireEvent.load(image);
  await waitFor(() =>
    expect(
      view.container.querySelector('[data-details-backdrop]'),
    ).toHaveAttribute('data-status', 'ready'),
  );
  const canvas = view.container.querySelector('canvas')!;
  fireEvent(canvas, new Event('webglcontextlost', { cancelable: true }));
  expect(view.container.querySelector('canvas')).toBeNull();
  expect(view.container.querySelector('img')).toBe(image);
  expect(
    view.container.querySelector('[data-details-backdrop]'),
  ).toHaveAttribute('data-status', 'fallback');
  await waitFor(() => expect(loseContext).toHaveBeenCalled());
});

it('uses the original still when WebGL never becomes ready', () => {
  vi.useFakeTimers();
  renderer.ready = false;
  const view = render(study());
  const image = view.container.querySelector('img')!;
  fireEvent.load(image);
  expect(view.container.querySelector('canvas')?.parentElement).toHaveStyle({
    opacity: '0',
  });
  act(() => vi.advanceTimersByTime(10000));
  expect(view.container.querySelector('canvas')).toBeNull();
  expect(view.container.querySelector('img')).toBe(image);
  expect(
    view.container.querySelector('[data-details-backdrop]'),
  ).toHaveAttribute('data-status', 'fallback');
});

it('keeps missing artwork static and can recover after a new source is selected', async () => {
  const view = render(study());
  fireEvent.error(view.container.querySelector('img')!);
  expect(
    view.container.querySelector('[data-details-backdrop]'),
  ).toHaveAttribute('data-status', 'missing-artwork');
  expect(view.container.querySelector('canvas')).toBeNull();
  view.rerender(study('/images/films/spring-backdrop.webp'));
  fireEvent.load(view.container.querySelector('img')!);
  await waitFor(() =>
    expect(
      view.container.querySelector('[data-details-backdrop]'),
    ).toHaveAttribute('data-status', 'ready'),
  );
});

it('unmounts the renderer when suspended or reduced, retaining the still image', async () => {
  const view = render(study());
  fireEvent.load(view.container.querySelector('img')!);
  await waitFor(() =>
    expect(view.container.querySelector('canvas')).not.toBeNull(),
  );
  activity.running = false;
  view.rerender(study());
  expect(view.container.querySelector('canvas')).toBeNull();
  activity.staticOnly = true;
  view.rerender(study());
  expect(
    view.container.querySelector('[data-details-backdrop]'),
  ).toHaveAttribute('data-status', 'static');
  expect(view.container.querySelector('img')).toBeVisible();
});

it('uses the still image on touch-only devices without disabling fine-pointer hybrids', async () => {
  let finePointer = false;
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('any-pointer') ? finePointer : true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  const view = render(study());
  fireEvent.load(view.container.querySelector('img')!);
  expect(view.container.querySelector('canvas')).toBeNull();
  expect(
    view.container.querySelector('[data-details-backdrop]'),
  ).toHaveAttribute('data-status', 'static');
  finePointer = true;
  view.rerender(study());
  await waitFor(() =>
    expect(view.container.querySelector('canvas')).not.toBeNull(),
  );
});
