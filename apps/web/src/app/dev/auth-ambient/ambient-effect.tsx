'use client';

import dynamic from 'next/dynamic';
import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAmbientActivity } from '@/components/visual/use-ambient-activity';
import styles from './auth-ambient.module.css';
import {
  livingNebulaFragment,
  directedNebulaFragment,
} from './nebula-v3-shader';
import {
  volumetricNebulaFragment,
  cinematicFlowFragment,
} from './nebula-v2-shader';

const OriginalOGL = dynamic(
  () =>
    import('@/components/visual/cinematic-ambient-background').then(
      (module) => module.CinematicAmbientBackground,
    ),
  { ssr: false },
);
const DarkVeil = dynamic(
  () => import('@/components/visual/ambient-vendor/DarkVeil'),
  { ssr: false },
);
const Aurora = dynamic(
  () => import('@/components/visual/ambient-vendor/Aurora'),
  { ssr: false },
);

// Explicit client imports keep each vendor in an independently requested chunk.
const GhostFibers = dynamic(
  () => import('@/components/visual/gallery-vendor/GhostFibers'),
  { ssr: false },
);
const Silk = dynamic(() => import('@/components/visual/gallery-vendor/Silk'), {
  ssr: false,
});
const Orb = dynamic(() => import('@/components/visual/gallery-vendor/Orb'), {
  ssr: false,
});
const LightPillar = dynamic(
  () => import('@/components/visual/gallery-vendor/LightPillar'),
  { ssr: false },
);
const SideRays = dynamic(
  () => import('@/components/visual/gallery-vendor/SideRays'),
  { ssr: false },
);
const SoftAurora = dynamic(
  () => import('@/components/visual/gallery-vendor/SoftAurora'),
  { ssr: false },
);
const Galaxy = dynamic(
  () => import('@/components/visual/gallery-vendor/Galaxy'),
  { ssr: false },
);
const GridDistortion = dynamic(
  () => import('@/components/visual/gallery-vendor/GridDistortion'),
  { ssr: false },
);
const GridMotion = dynamic(
  () => import('@/components/visual/gallery-vendor/GridMotion'),
  { ssr: false },
);
const Lightning = dynamic(
  () => import('@/components/visual/gallery-vendor/Lightning'),
  { ssr: false },
);
const MagicRings = dynamic(
  () => import('@/components/visual/gallery-vendor/MagicRings'),
  { ssr: false },
);
const Radar = dynamic(
  () => import('@/components/visual/gallery-vendor/Radar'),
  { ssr: false },
);

export const groups = [
  {
    name: 'Atmospheric',
    effects: [
      'Original OGL',
      'V2-A Volumetric',
      'V2-B Cinematic Flow',
      'V3-A — Organic Nebula Flow',
      'V3-B — Directed Nebula Flow',
      'Dark Veil',
      'Aurora',
      'Ghost Fibers',
      'Silk',
      'Soft Aurora',
    ],
  },
  {
    name: 'Cosmic & Light',
    effects: [
      'Orb',
      'Light Pillar',
      'Side Rays',
      'Galaxy',
      'Lightning',
      'Magic Rings',
    ],
  },
  {
    name: 'Content & Interaction',
    effects: ['Grid Distortion', 'Grid Motion', 'Radar'],
  },
] as const;
export type Candidate = (typeof groups)[number]['effects'][number];
const nativeControls: Record<
  Candidate,
  { label: string; min: number; max: number; step: number; initial: number }
> = {
  'Original OGL': {
    label: 'Intensity / brightness',
    min: 0,
    max: 1.4,
    step: 0.05,
    initial: 0.8,
  },
  'V2-A Volumetric': {
    label: 'Intensity / brightness',
    min: 0,
    max: 1.4,
    step: 0.05,
    initial: 0.8,
  },
  'V2-B Cinematic Flow': {
    label: 'Intensity / brightness',
    min: 0,
    max: 1.4,
    step: 0.05,
    initial: 0.8,
  },
  'V3-A — Organic Nebula Flow': {
    label: 'Intensity / brightness',
    min: 0,
    max: 1.4,
    step: 0.05,
    initial: 0.8,
  },
  'V3-B — Directed Nebula Flow': {
    label: 'Intensity / brightness',
    min: 0,
    max: 1.4,
    step: 0.05,
    initial: 0.8,
  },
  'Dark Veil': { label: 'warp', min: 0, max: 2, step: 0.05, initial: 0.5 },
  Aurora: { label: 'amplitude', min: 0, max: 2, step: 0.05, initial: 0.5 },
  'Ghost Fibers': { label: 'threads', min: 16, max: 80, step: 1, initial: 32 },
  Silk: { label: 'scale', min: 0.5, max: 3, step: 0.1, initial: 1 },
  Orb: { label: 'size', min: 0.3, max: 1.4, step: 0.05, initial: 0.8 },
  'Light Pillar': {
    label: 'pillarWidth',
    min: 0.1,
    max: 2,
    step: 0.1,
    initial: 0.5,
  },
  'Side Rays': { label: 'spread', min: 0.1, max: 2, step: 0.1, initial: 0.8 },
  'Soft Aurora': {
    label: 'bandSpread',
    min: 0.1,
    max: 3,
    step: 0.1,
    initial: 1,
  },
  Galaxy: { label: 'density', min: 0.2, max: 2, step: 0.1, initial: 0.7 },
  Lightning: {
    label: 'intensity',
    min: 0.1,
    max: 0.8,
    step: 0.05,
    initial: 0.45,
  },
  'Magic Rings': { label: 'ringCount', min: 1, max: 8, step: 1, initial: 4 },
  'Grid Distortion': {
    label: 'strength',
    min: 0,
    max: 0.5,
    step: 0.01,
    initial: 0.15,
  },
  'Grid Motion': {
    label: 'Row drift speed (px/s)',
    min: 0,
    max: 30,
    step: 1,
    initial: 8,
  },
  Radar: { label: 'targets', min: 0, max: 20, step: 1, initial: 6 },
};

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
export function AmbientEffect({
  candidate,
  starfield = true,
}: {
  candidate: Candidate;
  starfield?: boolean;
}) {
  const preview = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'initializing' | 'ready' | 'fallback'>(
    'initializing',
  );
  const [failure, setFailure] = useState(false);
  const activity = useAmbientActivity(preview, false, false);
  const legacy =
    candidate === 'Original OGL' ||
    candidate === 'V2-A Volumetric' ||
    candidate === 'V2-B Cinematic Flow' ||
    candidate === 'V3-A — Organic Nebula Flow' ||
    candidate === 'V3-B — Directed Nebula Flow' ||
    candidate === 'Dark Veil' ||
    candidate === 'Aurora';
  const mount =
    (legacy ? activity.mount : activity.running) &&
    !failure &&
    status !== 'fallback';
  const running = activity.running && mount;
  const value = nativeControls[candidate].initial;
  const speed = 0.35,
    brightness = 0.8,
    stars =
      candidate === 'V3-B — Directed Nebula Flow' && !starfield ? 0 : 0.35;
  const palette = 'indigo' as const;
  const colors = ['#3666bc', '#7160cb', '#344e9c'];
  const pointer = false;
  const imageSrc = '/images/films/sintel-backdrop.webp';
  const items = ['sintel', 'spring', 'tears-of-steel'].map((slug) => ({
    src: '/images/films/' + slug + '-poster.webp',
    alt: '',
  }));
  const posters = true;
  useEffect(() => {
    const root = preview.current;
    if (!root || !mount) return;
    const canvases = new Set<HTMLCanvasElement>();
    const collect = () =>
      root.querySelectorAll('canvas').forEach((canvas) => canvases.add(canvas));
    const observer = new MutationObserver(collect);
    observer.observe(root, { childList: true, subtree: true });
    collect();
    const lost = (event: Event) => {
      event.preventDefault();
      setFailure(true);
    };
    root.addEventListener('webglcontextlost', lost, true);
    const timer = window.setTimeout(() => {
      collect();
      if (candidate !== 'Grid Motion' && !canvases.size) setFailure(true);
      for (const canvas of canvases)
        if (canvas.dataset.galleryFailed) setFailure(true);
    }, 30000);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
      root.removeEventListener('webglcontextlost', lost, true);
      queueMicrotask(() =>
        canvases.forEach((canvas) => {
          if (!canvas.isConnected) {
            try {
              (candidate === 'Original OGL' ||
              candidate === 'V2-A Volumetric' ||
              candidate === 'V2-B Cinematic Flow' ||
              candidate === 'V3-A — Organic Nebula Flow' ||
              candidate === 'V3-B — Directed Nebula Flow'
                ? canvas.getContext('webgl')
                : canvas.getContext('webgl2')
              )
                ?.getExtension('WEBGL_lose_context')
                ?.loseContext();
            } catch {
              /* Already disposed. */
            }
          }
        }),
      );
    };
  }, [candidate, mount]);
  let effect: ReactNode;
  switch (candidate) {
    case 'Original OGL':
    case 'V2-A Volumetric':
    case 'V2-B Cinematic Flow':
    case 'V3-A — Organic Nebula Flow':
    case 'V3-B — Directed Nebula Flow':
      effect = (
        <OriginalOGL
          fragmentSource={
            candidate === 'V3-B — Directed Nebula Flow'
              ? directedNebulaFragment
              : candidate === 'V3-A — Organic Nebula Flow'
                ? livingNebulaFragment
                : candidate === 'V2-A Volumetric'
                  ? volumetricNebulaFragment
                  : candidate === 'V2-B Cinematic Flow'
                    ? cinematicFlowFragment
                    : undefined
          }
          settings={{ speed, intensity: value, stars, palette }}
          running={running}
          onStatus={setStatus}
        />
      );
      break;
    case 'Dark Veil':
      effect = (
        <DarkVeil
          color={colors[1]}
          speed={speed}
          brightness={brightness}
          warp={value}
          flow={0.6}
          glow={0.25}
          grain={0.012}
          quality={0.4}
          dpr={0.8}
          intro={false}
          mouseInteraction={pointer}
          paused={!running}
          onStatus={setStatus}
        />
      );
      break;
    case 'Aurora':
      effect = (
        <Aurora
          colorStops={colors}
          speed={speed}
          brightness={brightness}
          amplitude={value}
          blend={0.7}
          height={0.62}
          layers={2}
          dpr={0.8}
          intro={false}
          mouseInteraction={pointer}
          paused={!running}
          onStatus={setStatus}
        />
      );
      break;
    case 'Ghost Fibers':
      effect = (
        <GhostFibers
          threads={value}
          layers={2}
          particles={0}
          glow={0.2}
          dpr={0.75}
          intro={false}
          mouseInteraction={pointer}
        />
      );
      break;
    case 'Silk':
      effect = (
        <Silk
          scale={value}
          speed={1}
          color="#464c85"
          dpr={0.75}
          intro={false}
          mouseInteraction={pointer}
          clickRipple={false}
        />
      );
      break;
    case 'Orb':
      effect = (
        <Orb
          size={value}
          speed={0.3}
          colors={['#4576dd', '#9167d9']}
          dpr={0.75}
          intro={false}
          followCursor={pointer}
          clickPulse={false}
        />
      );
      break;
    case 'Light Pillar':
      effect = (
        <LightPillar
          pillarWidth={value}
          quality="low"
          resolution={0.65}
          rotationSpeed={0.2}
          intro={false}
          interactive={pointer}
          clickPulse={false}
        />
      );
      break;
    case 'Side Rays':
      effect = (
        <SideRays
          spread={value}
          speed={0.3}
          maxDevicePixelRatio={1}
          intro={false}
          followMouse={pointer}
        />
      );
      break;
    case 'Soft Aurora':
      effect = (
        <SoftAurora
          bandSpread={value}
          speed={0.3}
          intro={false}
          enableMouseInteraction={pointer}
          clickPulse={false}
        />
      );
      break;
    case 'Galaxy':
      effect = (
        <Galaxy
          density={value}
          speed={0.3}
          dpr={0.75}
          intro={false}
          mouseInteraction={pointer}
          clickWarp={false}
        />
      );
      break;
    case 'Lightning':
      effect = (
        <Lightning
          intensity={value}
          flicker={0.25}
          speed={0.3}
          dpr={0.75}
          intro={false}
          mouseInteraction={pointer}
          clickStrike={false}
        />
      );
      break;
    case 'Magic Rings':
      effect = (
        <MagicRings
          ringCount={value}
          motion="breathe"
          speed={0.3}
          maxDevicePixelRatio={1}
          intro={false}
          followMouse={pointer}
          clickBurst={false}
        />
      );
      break;
    case 'Grid Distortion':
      effect = (
        <GridDistortion
          imageSrc={imageSrc}
          strength={value}
          mode="drag"
          intro={false}
          clickRipple={false}
        />
      );
      break;
    case 'Grid Motion':
      effect = (
        <GridMotion
          items={items}
          rows={3}
          speed={value}
          aspectRatio={posters ? 2 / 3 : 16 / 9}
          parallax={pointer ? 0.3 : 0}
        />
      );
      break;
    case 'Radar':
      effect = (
        <Radar
          targets={value}
          speed={0.3}
          dpr={0.75}
          intro={false}
          mouseInteraction={pointer}
        />
      );
      break;
  }
  return (
    <div
      ref={preview}
      className={styles.effect}
      data-candidate={candidate}
      data-status={
        activity.staticOnly
          ? 'reduced-motion'
          : failure || status === 'fallback'
            ? 'fallback'
            : 'active'
      }
    >
      {mount && <Boundary>{effect}</Boundary>}
      {(failure || status === 'fallback') && (
        <span className={styles.fallback} role="status">
          Renderer unavailable; showing current gradient.
        </span>
      )}
    </div>
  );
}
