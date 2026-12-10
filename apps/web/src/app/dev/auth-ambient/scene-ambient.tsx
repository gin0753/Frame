'use client';
import dynamic from 'next/dynamic';
import {
  motion,
  useMotionValueEvent,
  useTransform,
  type MotionValue,
} from 'motion/react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useAmbientActivity } from '@/components/visual/use-ambient-activity';
import {
  directedNebulaFragment,
  orbitalNebulaFragment,
  dualSceneFragment,
} from './nebula-v3-shader';
import styles from './auth-ambient.module.css';

const OGL = dynamic(
  () =>
    import('@/components/visual/cinematic-ambient-background').then(
      (m) => m.CinematicAmbientBackground,
    ),
  { ssr: false },
);
const DarkVeil = dynamic(
  () => import('@/components/visual/ambient-vendor/DarkVeil'),
  { ssr: false },
);
const SoftAurora = dynamic(
  () => import('@/components/visual/gallery-vendor/SoftAurora'),
  { ssr: false },
);
const dualDirected = dualSceneFragment(directedNebulaFragment);
const dualOrbital = dualSceneFragment(orbitalNebulaFragment);
const pointerQuery = '(hover: hover) and (pointer: fine)';
const subscribePointer = (notify: () => void) => {
  const media = window.matchMedia(pointerQuery);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
};
const finePointer = () => window.matchMedia(pointerQuery).matches;
const noPointer = () => false;
export type SceneMode = 'single' | 'dual-ogl' | 'veil' | 'soft-aurora';
export type FlowMode = 'directional' | 'orbital';
export function SceneAmbient({
  progress,
  scene,
  flow,
  starfield,
  mode,
}: {
  progress: MotionValue<number>;
  scene: SceneMode;
  flow: FlowMode;
  starfield: boolean;
  mode: 'login' | 'register';
}) {
  const root = useRef<HTMLDivElement>(null);
  const auroraRoot = useRef<HTMLDivElement>(null);
  const activity = useAmbientActivity(root, false, false);
  const pointerAvailable = useSyncExternalStore(
    subscribePointer,
    finePointer,
    noPointer,
  );
  const [oglStatus, setOglStatus] = useState<
    'initializing' | 'ready' | 'fallback'
  >('initializing');
  const [veilStatus, setVeilStatus] = useState<
    'initializing' | 'ready' | 'fallback'
  >('initializing');
  const [auroraStatus, setAuroraStatus] = useState<
    'initializing' | 'ready' | 'fallback'
  >('initializing');
  const [atRegister, setAtRegister] = useState(progress.get() >= 0.999);
  const [atLogin, setAtLogin] = useState(progress.get() <= 0.001);
  const atRegisterRef = useRef(atRegister);
  const atLoginRef = useRef(atLogin);
  useMotionValueEvent(progress, 'change', (value) => {
    const settled = value >= 0.999;
    if (settled !== atRegisterRef.current) {
      atRegisterRef.current = settled;
      setAtRegister(settled);
    }
    const loginSettled = value <= 0.001;
    if (loginSettled !== atLoginRef.current) {
      atLoginRef.current = loginSettled;
      setAtLogin(loginSettled);
    }
  });
  const sceneBlend = useTransform(progress, [0, 0.32, 0.68, 1], [0, 0, 1, 1]);
  const veilOpacity = useTransform(progress, [0, 0.32, 0.68, 1], [0, 0, 1, 1]);
  const oglOpacity = useTransform(progress, [0, 0.32, 0.68, 1], [1, 1, 0, 0]);
  const onOglStatus = useCallback(
    (status: 'ready' | 'fallback') => setOglStatus(status),
    [],
  );
  const onVeilStatus = useCallback(
    (status: 'ready' | 'fallback') => setVeilStatus(status),
    [],
  );
  const veil = scene === 'veil';
  const aurora = scene === 'soft-aurora';
  useEffect(() => {
    const layer = auroraRoot.current;
    if (!aurora || !activity.mount || !layer) return;
    let canvas: HTMLCanvasElement | null = null;
    const checkReady = () => {
      canvas = layer.querySelector('canvas') ?? canvas;
      if (canvas?.dataset.galleryReady === 'true') setAuroraStatus('ready');
    };
    const observer = new MutationObserver(checkReady);
    observer.observe(layer, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-gallery-ready'],
    });
    const onContextLost = (event: Event) => {
      event.preventDefault();
      setAuroraStatus('fallback');
    };
    layer.addEventListener('webglcontextlost', onContextLost, true);
    checkReady();
    const timeout = window.setTimeout(() => {
      if (canvas?.dataset.galleryReady !== 'true') setAuroraStatus('fallback');
    }, 15000);
    return () => {
      window.clearTimeout(timeout);
      observer.disconnect();
      layer.removeEventListener('webglcontextlost', onContextLost, true);
    };
  }, [aurora, activity.mount]);
  const ready =
    (veil && veilStatus === 'ready') || (aurora && auroraStatus === 'ready');
  const running =
    activity.running && (!ready || mode === 'login' || !atRegister);
  const secondaryRunning =
    activity.running && (mode === 'register' || !atLogin);
  const auroraInteractive =
    aurora &&
    ready &&
    activity.running &&
    pointerAvailable &&
    mode === 'register' &&
    atRegister;
  const fragment =
    scene === 'dual-ogl'
      ? flow === 'orbital'
        ? dualOrbital
        : dualDirected
      : flow === 'orbital'
        ? orbitalNebulaFragment
        : directedNebulaFragment;
  return (
    <div
      ref={root}
      className={styles.effect}
      data-scene-ambient={scene}
      data-flow={flow}
      data-ogl-status={oglStatus}
      data-veil-status={veilStatus}
      data-aurora-status={auroraStatus}
      data-ogl-running={running}
      data-secondary-running={secondaryRunning}
      data-aurora-interactive={auroraInteractive}
    >
      {activity.mount && (
        <>
          <motion.div
            className={styles.sceneLayer}
            style={{ opacity: ready ? oglOpacity : 1 }}
          >
            {oglStatus !== 'fallback' && (
              <OGL
                settings={{
                  speed: 0.35,
                  intensity: 0.8,
                  stars: starfield ? 0.35 : 0,
                  palette: 'indigo',
                }}
                running={running}
                onStatus={onOglStatus}
                fragmentSource={fragment}
                sceneProgress={scene === 'dual-ogl' ? sceneBlend : undefined}
              />
            )}
          </motion.div>
          {veil && veilStatus !== 'fallback' && (
            <motion.div
              className={styles.sceneLayer}
              style={{ opacity: ready ? veilOpacity : 0 }}
            >
              <DarkVeil
                color="#7160cb"
                speed={0.35}
                brightness={0.8}
                warp={0.5}
                flow={0.6}
                glow={0.25}
                grain={0.012}
                quality={0.4}
                dpr={0.8}
                intro={false}
                mouseInteraction={false}
                paused={!secondaryRunning}
                onStatus={onVeilStatus}
              />
            </motion.div>
          )}
          {aurora && auroraStatus !== 'fallback' && (
            <motion.div
              ref={auroraRoot}
              className={styles.sceneLayer}
              style={{ opacity: ready ? veilOpacity : 0 }}
            >
              <SoftAurora
                bandSpread={1}
                speed={secondaryRunning ? 0.3 : 0}
                intro={false}
                enableMouseInteraction={auroraInteractive}
                clickPulse={false}
              />
            </motion.div>
          )}
        </>
      )}
      {(oglStatus === 'fallback' ||
        (veil && veilStatus === 'fallback') ||
        (aurora && auroraStatus === 'fallback')) && (
        <span className={styles.fallback} role="status">
          Renderer unavailable; gradient fallback shown.
        </span>
      )}
    </div>
  );
}
