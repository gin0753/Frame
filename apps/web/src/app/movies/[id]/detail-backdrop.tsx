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
import { approvedMovieBackdropDistortion as config } from '@/components/visual/cinematic-design-config';
import { useMotionPreference } from '@/state/motion-preference';
import { MovieArtwork } from '@/features/movies/components/movie-artwork';
import type { MovieImage } from '@/features/movies/model';
import styles from './detail.module.css';

const GridDistortion = dynamic(
  () => import('@/components/visual/gallery-vendor/GridDistortion'),
  { ssr: false },
);
const pointerQueries = [
  '(hover: none) and (pointer: coarse)',
  '(any-pointer: fine)',
];
const subscribePointer = (notify: () => void) => {
  const queries = pointerQueries.map((query) => window.matchMedia?.(query));
  queries.forEach((query) => query?.addEventListener('change', notify));
  return () =>
    queries.forEach((query) => query?.removeEventListener('change', notify));
};
const touchOnly = () =>
  Boolean(
    window.matchMedia?.(pointerQueries[0]).matches &&
    !window.matchMedia?.(pointerQueries[1]).matches,
  );
const serverTouchOnly = () => true;
class Boundary extends Component<
  { children: ReactNode; fail: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.fail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function DetailBackdrop({ artwork }: { artwork: MovieImage }) {
  const root = useRef<HTMLDivElement>(null);
  const [aspect, setAspect] = useState(0);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [failed, setFailed] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const { disabled } = useMotionPreference();
  const coarse = useSyncExternalStore(
    subscribePointer,
    touchOnly,
    serverTouchOnly,
  );
  const activity = useAmbientActivity(root, false, disabled || coarse);
  // Only the validated provider backdrop may be enhanced; the ordinary artwork
  // component owns missing-image presentation and never receives a new fallback.
  const eligible = artwork.src.startsWith('https://image.tmdb.org/t/p/w1280/');
  const running =
    eligible &&
    activity.running &&
    aspect > 0 &&
    size.width > 0 &&
    size.height > 0 &&
    !failed;
  const settled = useCallback(() => {
    const image = root.current?.querySelector('img');
    if (image?.complete && image.naturalWidth > 0 && image.naturalHeight > 0) {
      setAspect(image.naturalWidth / image.naturalHeight);
      setImageFailed(false);
    } else {
      setAspect(0);
      if (!image || image.complete) setImageFailed(true);
    }
  }, []);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    settled();
    const resize = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight }),
    );
    resize.observe(element);
    return () => resize.disconnect();
  }, [settled]);
  useEffect(() => {
    const element = root.current;
    if (!element || !running) return;
    const canvases = new Set<HTMLCanvasElement>();
    const release = () =>
      queueMicrotask(() => {
        for (const canvas of canvases)
          if (!canvas.isConnected)
            canvas
              .getContext('webgl2')
              ?.getExtension('WEBGL_lose_context')
              ?.loseContext();
      });
    const check = () => {
      const canvas = element.querySelector('canvas');
      if (canvas) canvases.add(canvas);
      setReady(canvas?.dataset.galleryReady === 'true');
      if (canvas?.dataset.galleryFailed) setFailed(true);
      release();
    };
    const lost = (event: Event) => {
      event.preventDefault();
      setFailed(true);
    };
    const observer = new MutationObserver(check);
    observer.observe(element, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-gallery-ready', 'data-gallery-failed'],
    });
    element.addEventListener('webglcontextlost', lost, true);
    const timer = window.setTimeout(() => {
      if (element.querySelector('canvas')?.dataset.galleryReady !== 'true')
        setFailed(true);
    }, 10000);
    check();
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
      element.removeEventListener('webglcontextlost', lost, true);
      release();
    };
  }, [running]);
  const width = Math.max(size.width, size.height * aspect);
  const height = Math.max(size.height, aspect ? size.width / aspect : 0);
  return (
    <div
      ref={root}
      className={styles.distortionRoot}
      aria-hidden="true"
      data-detail-atmosphere
      data-status={
        failed
          ? 'fallback'
          : !eligible || imageFailed || activity.staticOnly
            ? 'static'
            : !activity.running
              ? 'suspended'
              : running && ready
                ? 'ready'
                : 'loading'
      }
    >
      <MovieArtwork
        artwork={artwork}
        sizes="100vw"
        preload
        onSettled={settled}
      />
      {running && (
        <div
          className={styles.distortionSurface}
          style={{
            width,
            height,
            left: (size.width - width) * 0.6,
            top: (size.height - height) * 0.5,
            opacity: ready ? 1 : 0,
          }}
        >
          <Boundary fail={() => setFailed(true)}>
            <GridDistortion
              // TMDB varies CORS headers by Origin without Vary: Origin. Keep
              // the anonymous texture fetch separate from the still's cache entry.
              imageSrc={`${artwork.src}?frame_webgl=1`}
              grid={config.grid}
              radius={config.radius}
              strength={config.strength}
              mode="drag"
              relaxation={Math.exp(
                Math.log(0.5) / (config.recoveryMs * 0.001 * 60),
              )}
              softness={0.95}
              chroma={0}
              idle={0}
              clickRipple={false}
              intro={false}
            />
          </Boundary>
        </div>
      )}
    </div>
  );
}
