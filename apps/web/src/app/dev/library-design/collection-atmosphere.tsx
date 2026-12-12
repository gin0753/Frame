'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { EmptyAtmosphere } from './empty-atmosphere';
import { LibraryBackdrop, type MotionTuning } from './library-backdrop';
import styles from './library-design.module.css';
import type { PersonalLibrarySideRayConfig } from '@/components/visual/personal-library-side-ray-config';
import type { LibraryArtwork } from './library-artwork';

// Retain outgoing renderers only for the CSS crossfade, then release their work.
function AtmosphereLayer({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  const [previous, setPrevious] = useState(active);
  const [exiting, setExiting] = useState(false);
  if (previous !== active) {
    setPrevious(active);
    setExiting(previous);
  }
  useEffect(() => {
    if (active || !exiting) return;
    const timer = window.setTimeout(() => setExiting(false), 700);
    return () => window.clearTimeout(timer);
  }, [active, exiting]);
  return (
    <div
      className={styles.atmosphereLayer}
      data-active={active}
      aria-hidden="true"
    >
      {(active || exiting) && children}
    </div>
  );
}

export function CollectionAtmosphere({
  mode,
  images,
  rowArtwork,
  still,
  rayStatic,
  rayOriginal,
  rayTuning,
  tuning,
  smallerCells,
  intensity,
}: {
  mode: 'grid' | 'rays' | 'original';
  images: LibraryArtwork[];
  rowArtwork?: LibraryArtwork[][];
  still: boolean;
  rayStatic: boolean;
  rayOriginal: boolean;
  rayTuning: PersonalLibrarySideRayConfig;
  tuning?: MotionTuning;
  smallerCells: boolean;
  intensity: number;
}) {
  // Keep the outgoing artwork intact even when the last membership is removed.
  // Ordinary filtering/sorting does not change either this snapshot or the mode.
  const [snapshot, setSnapshot] = useState({ images, rowArtwork });
  if (
    mode === 'grid' &&
    (JSON.stringify(images) !== JSON.stringify(snapshot.images) ||
      rowArtwork !== snapshot.rowArtwork)
  ) {
    setSnapshot({ images, rowArtwork });
  }
  return (
    <>
      <AtmosphereLayer active={mode === 'grid'}>
        <LibraryBackdrop
          variant="B2"
          images={snapshot.images.map((item) => item.src)}
          artwork={snapshot.images}
          rowArtwork={snapshot.rowArtwork}
          still={still}
          tuning={tuning}
          smallerCells={smallerCells}
          diverse
          intensity={intensity}
        />
      </AtmosphereLayer>
      <AtmosphereLayer active={mode === 'rays'}>
        <EmptyAtmosphere
          still={still || rayStatic}
          tuning={rayTuning}
          original={rayOriginal}
        />
      </AtmosphereLayer>
    </>
  );
}
