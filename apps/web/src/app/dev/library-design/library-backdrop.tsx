/* eslint-disable @next/next/no-img-element -- Local decorative study tiles. */
'use client';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAmbientActivity } from '@/components/visual/use-ambient-activity';
import styles from './library-design.module.css';
import { allocateArtworkRows, type LibraryArtwork } from './library-artwork';
import {
  approvedLibraryGridMotion,
  type LibraryGridMotionConfig,
} from '@/components/visual/cinematic-design-config';

const GridDistortion = dynamic(
  () => import('@/components/visual/gallery-vendor/GridDistortion'),
  { ssr: false },
);
const GridMotion = dynamic(
  () => import('@/components/visual/gallery-vendor/GridMotion'),
  { ssr: false },
);
const DiverseGridMotion = dynamic(() => import('./library-grid-motion'), {
  ssr: false,
});

export type MotionTuning = LibraryGridMotionConfig;
export const defaultMotionTuning: MotionTuning = approvedLibraryGridMotion;
export function LibraryBackdrop({
  variant,
  images,
  still,
  intensity = 1,
  tuning,
  smallerCells = false,
  diverse = false,
  artwork = [],
  rowArtwork,
}: {
  variant: 'B1' | 'B2';
  images: string[];
  still: boolean;
  intensity?: number;
  tuning?: MotionTuning;
  smallerCells?: boolean;
  diverse?: boolean;
  artwork?: LibraryArtwork[];
  rowArtwork?: LibraryArtwork[][];
}) {
  const root = useRef<HTMLDivElement>(null);
  const activity = useAmbientActivity(root, false, still);
  const [collage, setCollage] = useState<{ key: string; data: string } | null>(
    null,
  );
  const key = images.join('|');
  const motionItems = useMemo(
    () => (key ? key.split('|').map((src) => ({ src, alt: '' })) : []),
    [key],
  );
  useEffect(() => {
    let cancelled = false;
    const urls = variant === 'B1' && key ? key.split('|') : [];
    if (!urls.length) return;
    Promise.all(
      urls.map(
        (src) =>
          new Promise<HTMLImageElement | null>((resolve) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = src;
          }),
      ),
    ).then((loaded) => {
      if (cancelled) return;
      const valid = loaded.filter(
        (img): img is HTMLImageElement => img !== null,
      );
      if (!valid.length) return;
      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 600;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#19191b';
      ctx.fillRect(0, 0, 1200, 600);
      for (let i = 0; i < 12; i++) {
        const img = valid[i % valid.length];
        const w = 200,
          h = 300;
        const scale = Math.max(w / img.width, h / img.height);
        const sw = w / scale,
          sh = h / scale;
        ctx.drawImage(
          img,
          (img.width - sw) / 2,
          (img.height - sh) / 2,
          sw,
          sh,
          (i % 6) * w,
          Math.floor(i / 6) * h,
          w - 4,
          h - 4,
        );
      }
      setCollage({ key, data: canvas.toDataURL('image/webp', 0.8) });
    });
    return () => {
      cancelled = true;
    };
  }, [key, variant]);
  const show = images.length > 0;
  const staticArtwork = diverse
    ? (rowArtwork ?? allocateArtworkRows(artwork, 2)).flatMap((row) =>
        Array.from({ length: 6 }, (_, i) => row[i % row.length]),
      )
    : [];
  const motionProps = {
    style: tuning
      ? {
          opacity: tuning.opacity,
          ...(smallerCells ? { height: '112%', top: '-6%' } : {}),
        }
      : undefined,
    rows: tuning ? 9 - tuning.tileSize + (smallerCells ? 1 : 0) : 3,
    speed: tuning?.speed ?? 5,
    angle: tuning?.rotation ?? -8,
    gap: tuning?.spacing ?? 8,
    parallax: 0.12,
    dim: 0.1,
    fade: 0.12,
  };
  return (
    <div
      className={styles.studyBackdrop}
      style={
        tuning
          ? {
              width: `${tuning.width}%`,
              height: tuning.height,
              right: tuning.x,
              top: tuning.y,
              maskImage: `linear-gradient(90deg, transparent, #000 22%), linear-gradient(180deg, #000 0%, #000 ${tuning.fadeStart}%, transparent 100%)`,
              maskComposite: 'intersect',
              WebkitMaskComposite: 'source-in',
            }
          : { opacity: intensity }
      }
      ref={root}
      data-running={activity.running && show}
      aria-hidden="true"
    >
      {show && (
        <div
          className={styles.staticMatrix}
          style={tuning ? { opacity: tuning.opacity * 0.9 } : undefined}
        >
          {Array.from({ length: 12 }, (_, i) => (
            <img
              key={i}
              src={diverse ? staticArtwork[i]?.src : images[i % images.length]}
              data-movie-id={diverse ? staticArtwork[i]?.movieId : undefined}
              alt=""
              onLoad={(event) => {
                event.currentTarget.style.visibility = '';
              }}
              onError={(e) => {
                const fallback = diverse
                  ? staticArtwork[i]?.fallbackSrc
                  : undefined;
                if (
                  fallback &&
                  e.currentTarget.getAttribute('src') !== fallback
                )
                  e.currentTarget.src = fallback;
                else e.currentTarget.style.visibility = 'hidden';
              }}
            />
          ))}
        </div>
      )}
      {show &&
        activity.running &&
        (variant === 'B1' ? (
          collage?.key === key && (
            <GridDistortion
              key={collage.data}
              imageSrc={collage.data}
              grid={14}
              strength={0.035}
              relaxation={0.9}
              softness={0.85}
              chroma={0}
              idle={0}
              clickRipple={false}
              intro={false}
            />
          )
        ) : diverse ? (
          <DiverseGridMotion
            items={artwork}
            rowArtwork={rowArtwork}
            {...motionProps}
          />
        ) : (
          <GridMotion items={motionItems} {...motionProps} />
        ))}
      <div
        className={styles.studyShade}
        style={
          tuning
            ? {
                background: `linear-gradient(90deg, rgba(16,17,19,${Math.min(1, tuning.fadeStrength + 0.45)}) 0%, rgba(16,17,19,${tuning.fadeStrength}) 45%, rgba(16,17,19,${tuning.fadeStrength * 0.45}) 100%), linear-gradient(180deg, rgba(16,17,19,0.45), transparent 25%, #101113 100%)`,
              }
            : undefined
        }
      />
    </div>
  );
}
