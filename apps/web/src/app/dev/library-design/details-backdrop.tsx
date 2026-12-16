/* eslint-disable @next/next/no-img-element -- Existing local, licensed development artwork only. */
'use client';

import dynamic from 'next/dynamic';
import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useAmbientActivity } from '@/components/visual/use-ambient-activity';
import {
  detailsBackdropSurface,
  recoveryRetention,
  type DetailsDistortionConfig,
} from './details-distortion-config';
import styles from './library-design.module.css';

const GridDistortion = dynamic(
  () => import('@/components/visual/gallery-vendor/GridDistortion'),
  { ssr: false },
);

const touchQueries = [
  '(hover: none) and (pointer: coarse)',
  '(any-pointer: fine)',
];
const subscribePointer = (notify: () => void) => {
  const queries = touchQueries.map((query) => window.matchMedia?.(query));
  queries.forEach((query) => query?.addEventListener('change', notify));
  return () =>
    queries.forEach((query) => query?.removeEventListener('change', notify));
};
const touchOnly = () =>
  Boolean(
    window.matchMedia?.(touchQueries[0]).matches &&
    !window.matchMedia?.(touchQueries[1]).matches,
  );
const serverTouchOnly = () => true;

class DistortionBoundary extends Component<
  { children: ReactNode; onFailure: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFailure();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function DetailsBackdrop({
  src,
  animated,
  still,
  config,
}: {
  src: string;
  animated: boolean;
  still: boolean;
  config: DetailsDistortionConfig;
}) {
  return (
    <BackdropAttempt
      key={src}
      src={src}
      animated={animated}
      still={still}
      config={config}
    />
  );
}

function BackdropAttempt({
  src,
  animated,
  still,
  config,
}: {
  src: string;
  animated: boolean;
  still: boolean;
  config: DetailsDistortionConfig;
}) {
  const root = useRef<HTMLDivElement>(null);
  const coarseOnly = useSyncExternalStore(
    subscribePointer,
    touchOnly,
    serverTouchOnly,
  );
  const activity = useAmbientActivity(root, false, still || coarseOnly);
  const [image, setImage] = useState<{ src: string; aspect: number } | null>(
    null,
  );
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [lost, setLost] = useState(false);
  const [canvasReady, setCanvasReady] = useState(false);
  const [missing, setMissing] = useState(false);
  const fail = useCallback(() => setLost(true), []);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const picture = element.querySelector('img');
    // A directly visited, server-rendered study can finish loading its still
    // before hydration attaches onLoad. Seed the same dimensions in that case.
    if (picture?.complete && picture.naturalWidth > 0) {
      setImage({ src, aspect: picture.naturalWidth / picture.naturalHeight });
    }
    const resize = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight }),
    );
    const onLost = (event: Event) => {
      event.preventDefault();
      fail();
    };
    resize.observe(element);
    element.addEventListener('webglcontextlost', onLost, true);
    return () => {
      resize.disconnect();
      element.removeEventListener('webglcontextlost', onLost, true);
    };
  }, [fail, src]);
  const ready = image?.src === src && size.width > 0 && size.height > 0;
  const running = animated && activity.running && !coarseOnly && ready && !lost;
  useEffect(() => {
    const element = root.current;
    if (!element || !running) return;
    const canvases = new Set<HTMLCanvasElement>();
    const release = () =>
      queueMicrotask(() => {
        for (const canvas of canvases) {
          if (!canvas.isConnected) {
            // Native teardown deletes normal allocations. Retire the detached
            // context as well, including resources from partial initialization.
            canvas
              .getContext('webgl2')
              ?.getExtension('WEBGL_lose_context')
              ?.loseContext();
          }
        }
      });
    const check = () => {
      const canvas = element.querySelector('canvas');
      if (canvas) canvases.add(canvas);
      setCanvasReady(canvas?.dataset.galleryReady === 'true');
      if (canvas?.dataset.galleryFailed) fail();
      release();
    };
    const observer = new MutationObserver(check);
    observer.observe(element, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-gallery-ready', 'data-gallery-failed'],
    });
    const timer = window.setTimeout(() => {
      if (element.querySelector('canvas')?.dataset.galleryReady !== 'true')
        fail();
    }, 10000);
    check();
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
      release();
    };
  }, [running, fail]);
  return (
    <div
      ref={root}
      className={styles.detailsBackdrop}
      data-details-backdrop
      data-running={running}
      data-status={
        missing
          ? 'missing-artwork'
          : lost
            ? 'fallback'
            : !animated || activity.staticOnly || coarseOnly
              ? 'static'
              : !activity.running
                ? 'suspended'
                : canvasReady
                  ? 'ready'
                  : 'loading'
      }
      style={{ background: 'linear-gradient(135deg, #1c1e22, #101113)' }}
      aria-hidden="true"
    >
      <img
        className={styles.detailStudyImage}
        src={src}
        alt=""
        onLoad={(event) =>
          setImage({
            src,
            aspect:
              event.currentTarget.naturalWidth /
              event.currentTarget.naturalHeight,
          })
        }
        onError={(event) => {
          event.currentTarget.style.visibility = 'hidden';
          setImage(null);
          setMissing(true);
        }}
      />
      {running && (
        <div
          className={styles.detailsDistortionSurface}
          style={{
            ...detailsBackdropSurface(size.width, size.height, image.aspect),
            opacity: canvasReady ? 1 : 0,
          }}
        >
          <DistortionBoundary onFailure={fail}>
            <GridDistortion
              imageSrc={src}
              grid={config.grid}
              radius={config.radius}
              strength={config.response === 'off' ? 0 : config.strength}
              mode={config.response === 'off' ? 'drag' : config.response}
              relaxation={recoveryRetention(config.recoveryMs)}
              softness={0.95}
              chroma={0}
              idle={0}
              clickRipple={false}
              intro={false}
            />
          </DistortionBoundary>
        </div>
      )}
    </div>
  );
}
