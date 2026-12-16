'use client';
import dynamic from 'next/dynamic';
import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useMotionPreference } from '@/state/motion-preference';
import { useAmbientActivity } from './use-ambient-activity';
import { approvedSearchSilkIntensity } from './cinematic-design-config';
import styles from './catalog-atmosphere.module.css';

const Aurora = dynamic(() => import('./ambient-vendor/Aurora'), { ssr: false });
const Silk = dynamic(() => import('./gallery-vendor/Silk'), { ssr: false });
// The frozen Stage 7.1 Search/Discover study calibration.
const aurora = {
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
  mouseInteraction: false,
  intro: false,
  dpr: 0.75,
};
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
export function CatalogAtmosphere({ mode }: { mode: 'silk' | 'aurora' }) {
  return <Scene key={mode} mode={mode} />;
}
function Scene({ mode }: { mode: 'silk' | 'aurora' }) {
  const root = useRef<HTMLDivElement>(null),
    layer = useRef<HTMLDivElement>(null);
  const { disabled } = useMotionPreference();
  const activity = useAmbientActivity(root, false, disabled);
  const [status, setStatus] = useState<'loading' | 'ready' | 'fallback'>(
    'loading',
  );
  const onStatus = useCallback(
    (value: 'ready' | 'fallback') => setStatus(value),
    [],
  );
  const fail = useCallback(() => setStatus('fallback'), []);
  const mount = activity.mount && status !== 'fallback';
  useEffect(() => {
    const element = layer.current;
    if (!element || !mount) return;
    const check = () => {
      const canvas = element.querySelector('canvas');
      if (canvas?.dataset.galleryReady === 'true') setStatus('ready');
      if (canvas?.dataset.galleryFailed) fail();
    };
    const lost = (event: Event) => {
      event.preventDefault();
      fail();
    };
    const observer = new MutationObserver(check);
    observer.observe(element, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-gallery-ready', 'data-gallery-failed'],
    });
    element.addEventListener('webglcontextlost', lost, true);
    const timer = activity.running
      ? window.setTimeout(
          () =>
            setStatus((current) =>
              current === 'loading' ? 'fallback' : current,
            ),
          10000,
        )
      : undefined;
    check();
    return () => {
      observer.disconnect();
      clearTimeout(timer);
      element.removeEventListener('webglcontextlost', lost, true);
    };
  }, [mount, fail, activity.running]);
  // Match the existing account atmosphere's sustained slow-render fallback.
  useEffect(() => {
    if (!activity.running || status !== 'ready') return;
    let frame = 0,
      start = performance.now() + 1200,
      count = 0,
      slow = 0;
    const reset = () => {
      start = performance.now() + 1000;
      count = 0;
      slow = 0;
    };
    const sample = (now: number) => {
      if (now >= start) {
        count++;
        const elapsed = now - start;
        if (elapsed >= 2000) {
          slow = elapsed / count > 80 ? slow + 1 : 0;
          if (slow >= 3) {
            fail();
            return;
          }
          start = now;
          count = 0;
        }
      }
      frame = requestAnimationFrame(sample);
    };
    frame = requestAnimationFrame(sample);
    window.addEventListener('pointerdown', reset);
    window.addEventListener('keydown', reset);
    window.addEventListener('resize', reset);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointerdown', reset);
      window.removeEventListener('keydown', reset);
      window.removeEventListener('resize', reset);
    };
  }, [activity.running, status, fail]);
  return (
    <div
      ref={root}
      className={styles.atmosphere}
      data-catalog-atmosphere={mode}
      data-status={activity.staticOnly ? 'static' : status}
      aria-hidden="true"
    >
      <div className={styles.gradient} />
      <div
        ref={layer}
        className={styles.layer}
        style={{
          opacity:
            status === 'ready' && mount
              ? mode === 'silk'
                ? approvedSearchSilkIntensity
                : 1
              : 0,
        }}
      >
        {mount && (
          <Boundary fail={fail}>
            {mode === 'aurora' ? (
              <Aurora
                {...aurora}
                paused={!activity.running}
                onStatus={onStatus}
              />
            ) : (
              <Silk
                color="#69503e"
                sheenColor="#d9bd94"
                speed={0.8}
                scale={1.1}
                rotation={25}
                sheen={0.45}
                depth={0.8}
                glow={0.3}
                noiseIntensity={0.18}
                mouseInteraction={false}
                clickRipple={false}
                intro={false}
                paused={!activity.running}
              />
            )}
          </Boundary>
        )}
      </div>
      <div className={styles.shade} />
    </div>
  );
}
