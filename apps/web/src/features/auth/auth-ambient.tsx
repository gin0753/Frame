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
import { orbitalNebulaFragment } from '@/components/visual/nebula-v3-shader';
import styles from './auth-ambient.module.css';

const Nebula = dynamic(
  () =>
    import('@/components/visual/cinematic-ambient-background').then(
      (module) => module.CinematicAmbientBackground,
    ),
  { ssr: false },
);
const SoftAurora = dynamic(
  () => import('@/components/visual/gallery-vendor/SoftAurora'),
  { ssr: false },
);
const pointerQuery = '(hover: hover) and (pointer: fine)';
const subscribePointer = (notify: () => void) => {
  const media = window.matchMedia(pointerQuery);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
};
const finePointer = () => window.matchMedia(pointerQuery).matches;
const noPointer = () => false;
const settings = {
  speed: 0.35,
  intensity: 0.8,
  stars: 0.35,
  palette: 'indigo',
} as const;

export function AuthAmbient({
  progress,
  mode,
  travelling,
}: {
  progress: MotionValue<number>;
  mode: 'login' | 'register';
  travelling: boolean;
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
  const [auroraStatus, setAuroraStatus] = useState<
    'initializing' | 'ready' | 'fallback'
  >('initializing');
  const [atRegister, setAtRegister] = useState(progress.get() >= 0.999);
  const [atLogin, setAtLogin] = useState(progress.get() <= 0.001);
  const atRegisterRef = useRef(atRegister);
  const atLoginRef = useRef(atLogin);
  useMotionValueEvent(progress, 'change', (value) => {
    const register = value >= 0.999;
    if (register !== atRegisterRef.current) {
      atRegisterRef.current = register;
      setAtRegister(register);
    }
    const login = value <= 0.001;
    if (login !== atLoginRef.current) {
      atLoginRef.current = login;
      setAtLogin(login);
    }
  });
  const auroraOpacity = useTransform(
    progress,
    [0, 0.32, 0.68, 1],
    [0, 0, 1, 1],
  );
  const oglOpacity = useTransform(progress, [0, 0.32, 0.68, 1], [1, 1, 0, 0]);
  const onOglStatus = useCallback(
    (status: 'ready' | 'fallback') => setOglStatus(status),
    [],
  );

  useEffect(() => {
    if (!activity.mount) {
      // A later reduced-motion change mounts fresh canvases; wait for them again.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOglStatus('initializing');
      setAuroraStatus('initializing');
    }
  }, [activity.mount]);

  useEffect(() => {
    const layer = auroraRoot.current;
    if (!activity.mount || !layer) return;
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
  }, [activity.mount]);

  const ready = auroraStatus === 'ready';
  const oglRunning =
    activity.running && (!ready || mode === 'login' || !atRegister);
  const auroraRunning = activity.running && (mode === 'register' || !atLogin);
  const interactive =
    ready &&
    activity.running &&
    pointerAvailable &&
    mode === 'register' &&
    atRegister &&
    !travelling;

  return (
    <div
      ref={root}
      className={styles.effect}
      aria-hidden="true"
      data-auth-ambient
      data-ogl-status={oglStatus}
      data-aurora-status={auroraStatus}
      data-ogl-running={oglRunning}
      data-aurora-running={auroraRunning}
      data-aurora-interactive={interactive}
    >
      {activity.mount && (
        <>
          <motion.div
            className={styles.layer}
            style={{ opacity: ready ? oglOpacity : 1 }}
          >
            {oglStatus !== 'fallback' && (
              <Nebula
                settings={settings}
                running={oglRunning}
                onStatus={onOglStatus}
                fragmentSource={orbitalNebulaFragment}
              />
            )}
          </motion.div>
          {auroraStatus !== 'fallback' && (
            <motion.div
              ref={auroraRoot}
              className={styles.layer}
              style={{ opacity: ready ? auroraOpacity : 0 }}
            >
              <SoftAurora
                bandSpread={1}
                speed={auroraRunning ? 0.3 : 0}
                intro={false}
                enableMouseInteraction={interactive}
                clickPulse={false}
              />
            </motion.div>
          )}
        </>
      )}
    </div>
  );
}
