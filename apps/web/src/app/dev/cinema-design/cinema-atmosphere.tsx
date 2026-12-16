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
import { useAmbientActivity } from '@/components/visual/use-ambient-activity';
import styles from './cinema-design.module.css';
import { useStudyMotionDisabled } from './use-study-motion-preference';
import {
  goldenOrbDefaults,
  originalPurpleSilk,
  type GoldenOrbConfig,
  type PurpleSilkConfig,
} from './ambient-study-config';

const Aurora = dynamic(
  () => import('@/components/visual/ambient-vendor/Aurora'),
  { ssr: false },
);
const Silk = dynamic(() => import('@/components/visual/gallery-vendor/Silk'), {
  ssr: false,
});
const Orb = dynamic(() => import('@/components/visual/gallery-vendor/Orb'), {
  ssr: false,
});
const MagicRings = dynamic(
  () => import('@/components/visual/gallery-vendor/MagicRings'),
  { ssr: false },
);
const Galaxy = dynamic(
  () => import('@/components/visual/gallery-vendor/Galaxy'),
  {
    ssr: false,
  },
);
export type CinemaAtmosphereMode =
  'silk' | 'aurora' | 'static' | 'orb' | 'rings' | 'galaxy' | 'purple-silk';

// Same warm palette and native Aurora calibration as Profile / Account Management.
// Page composition supplies coverage and reading masks; no global renderer is mounted.
export const warmAuroraSettings = {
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

class AtmosphereBoundary extends Component<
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

export function CinemaAtmosphere({
  mode,
  compact,
  quiet,
  silkIntensity = 1,
  orb = goldenOrbDefaults,
  purpleSilk = originalPurpleSilk,
}: {
  mode: CinemaAtmosphereMode;
  compact: boolean;
  quiet: boolean;
  silkIntensity?: number;
  orb?: GoldenOrbConfig;
  purpleSilk?: PurpleSilkConfig;
}) {
  return (
    <AtmosphereScene
      key={mode}
      mode={mode}
      compact={compact}
      quiet={quiet}
      silkIntensity={silkIntensity}
      orb={orb}
      purpleSilk={purpleSilk}
    />
  );
}
function AtmosphereScene({
  mode,
  compact,
  quiet,
  silkIntensity,
  orb,
  purpleSilk,
}: {
  mode: CinemaAtmosphereMode;
  compact: boolean;
  quiet: boolean;
  silkIntensity: number;
  orb: GoldenOrbConfig;
  purpleSilk: PurpleSilkConfig;
}) {
  const root = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const motionDisabled = useStudyMotionDisabled();
  const activity = useAmbientActivity(
    root,
    false,
    quiet || mode === 'static' || motionDisabled,
  );
  const [status, setStatus] = useState<'loading' | 'ready' | 'fallback'>(
    'loading',
  );
  const onStatus = useCallback(
    (next: 'ready' | 'fallback') => setStatus(next),
    [],
  );
  const fail = useCallback(() => setStatus('fallback'), []);
  // Rings/Galaxy have no external paused prop. Unmount these optional studies
  // when inactive; other renderers preserve their canvas and pause natively.
  const mount =
    activity.mount &&
    status !== 'fallback' &&
    mode !== 'static' &&
    (!['rings', 'galaxy'].includes(mode) || activity.running);
  useEffect(() => {
    const element = layer.current;
    if (!element || !mount) return;
    const check = () => {
      const canvas = element.querySelector('canvas');
      if (canvas?.dataset.galleryReady === 'true') setStatus('ready');
      if (canvas?.dataset.galleryFailed) setStatus('fallback');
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
    const timer = window.setTimeout(
      () =>
        setStatus((current) => (current === 'loading' ? 'fallback' : current)),
      10000,
    );
    check();
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
      element.removeEventListener('webglcontextlost', lost, true);
    };
  }, [mount, fail]);
  return (
    <div
      ref={root}
      className={styles.atmosphere}
      data-cinema-atmosphere={mode}
      data-compact={compact}
      data-status={activity.staticOnly || mode === 'static' ? 'static' : status}
      data-running={mount && activity.running}
      data-silk-intensity={mode === 'silk' ? silkIntensity : undefined}
      aria-hidden="true"
    >
      <div className={styles.warmGradient} />
      <div
        ref={layer}
        className={styles.animatedLayer}
        style={{
          filter:
            mode === 'purple-silk'
              ? `saturate(${purpleSilk.saturation})`
              : undefined,
          opacity:
            status === 'ready' && mount
              ? mode === 'silk'
                ? silkIntensity
                : 1
              : 0,
        }}
      >
        {mount && (
          <AtmosphereBoundary onFailure={fail}>
            {mode === 'aurora' ? (
              <Aurora
                {...warmAuroraSettings}
                paused={!activity.running}
                onStatus={onStatus}
              />
            ) : mode === 'orb' ? (
              <Orb
                {...orb}
                colors={['#d9bd94', '#b47d50', '#805a40']}
                backgroundColor="#101113"
                bleed={0.65}
                trail={0.35}
                opacity={0.85}
                hoverIntensity={0}
                rotateOnHover={false}
                followCursor={false}
                clickPulse={false}
                intro={false}
                paused={!activity.running}
              />
            ) : mode === 'rings' ? (
              <MagicRings
                color="#d9bd94"
                colorTwo="#95633f"
                ringCount={3}
                motion="breathe"
                speed={0.3}
                glow={0.5}
                opacity={0.55}
                followMouse={false}
                hoverIntensity={0}
                parallax={0}
                clickBurst={false}
                intro={false}
              />
            ) : mode === 'galaxy' ? (
              <Galaxy
                starColors={['#d9bd94', '#b47d50', '#805a40']}
                hueShift={0}
                density={0.65}
                speed={0.3}
                glowIntensity={0.25}
                twinkleIntensity={0.1}
                flareIntensity={0.15}
                mouseInteraction={false}
                mouseRepulsion={false}
                clickWarp={false}
                intro={false}
                transparent
              />
            ) : mode === 'purple-silk' ? (
              <Silk
                scale={1}
                speed={5}
                color="#5227FF"
                sheen={0.5 * purpleSilk.highlights}
                intro={false}
                mouseInteraction={false}
                clickRipple={false}
                paused={!activity.running}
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
          </AtmosphereBoundary>
        )}
      </div>
      <div className={styles.readingShade} />
    </div>
  );
}
