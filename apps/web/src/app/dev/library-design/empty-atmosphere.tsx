'use client';
import dynamic from 'next/dynamic';
import { useRef } from 'react';
import { useAmbientActivity } from '@/components/visual/use-ambient-activity';
import styles from './library-design.module.css';
import { originalSideRay } from './side-ray-controls';
import {
  approvedPersonalLibrarySideRay,
  personalLibrarySideRayRendererProps,
  type PersonalLibrarySideRayConfig,
} from '@/components/visual/personal-library-side-ray-config';

const SideRays = dynamic(
  () => import('@/components/visual/gallery-vendor/SideRays'),
  { ssr: false },
);

export function EmptyAtmosphere({
  still,
  tuning = approvedPersonalLibrarySideRay,
  original = false,
}: {
  still: boolean;
  tuning?: PersonalLibrarySideRayConfig;
  original?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const activity = useAmbientActivity(root, false, still);
  const ray = original ? originalSideRay : tuning;
  return (
    <div
      ref={root}
      className={styles.emptyAtmosphere}
      aria-hidden="true"
      data-running={activity.running}
      data-ray-variant={original ? 'original' : 'refined'}
      style={{
        width: `${ray.width}%`,
        maxWidth: original ? 1300 : undefined,
        height: ray.height,
        right: ray.x,
        top: ray.y,
        maskImage: `linear-gradient(to bottom, #000 ${ray.fadeStart}%, transparent 100%)`,
      }}
    >
      {activity.running && (
        <SideRays
          {...personalLibrarySideRayRendererProps(ray)}
          style={{
            maskImage: `linear-gradient(90deg, rgba(0,0,0,${1 - ray.maskStrength}), #000 42%)`,
          }}
          maxDevicePixelRatio={1}
        />
      )}
    </div>
  );
}
