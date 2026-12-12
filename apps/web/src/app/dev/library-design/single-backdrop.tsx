/* eslint-disable @next/next/no-img-element -- Local decorative artwork in a development-only study. */
'use client';
import dynamic from 'next/dynamic';
import { useRef, useState } from 'react';
import { useAmbientActivity } from '@/components/visual/use-ambient-activity';
import styles from './library-design.module.css';

const GridDistortion = dynamic(
  () => import('@/components/visual/gallery-vendor/GridDistortion'),
  { ssr: false },
);
export function SingleBackdrop({
  src,
  enabled,
  still,
  strength,
  intensity,
}: {
  src: string;
  enabled: boolean;
  still: boolean;
  strength: number;
  intensity: number;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState<{
    src: string;
    width: number;
    height: number;
  } | null>(null);
  const activity = useAmbientActivity(root, false, still);
  return (
    <div
      className={styles.singleBackdrop}
      style={{
        aspectRatio:
          dimensions?.src === src
            ? `${dimensions.width} / ${dimensions.height}`
            : '1920 / 650',
      }}
      ref={root}
      data-running={enabled && activity.running}
      data-artwork={enabled ? src : 'fallback'}
      aria-hidden="true"
    >
      {enabled && (
        <div className={styles.singleImage} style={{ opacity: intensity }}>
          <img
            src={src}
            alt=""
            onLoad={(e) =>
              setDimensions({
                src,
                width: e.currentTarget.naturalWidth,
                height: e.currentTarget.naturalHeight,
              })
            }
            onError={(e) => {
              e.currentTarget.style.visibility = 'hidden';
            }}
          />
          {activity.running && (
            <GridDistortion
              imageSrc={src}
              grid={14}
              strength={strength}
              relaxation={0.91}
              softness={0.9}
              chroma={0}
              idle={0}
              clickRipple={false}
              intro={false}
            />
          )}
        </div>
      )}
      <div className={styles.singleShade} />
    </div>
  );
}
