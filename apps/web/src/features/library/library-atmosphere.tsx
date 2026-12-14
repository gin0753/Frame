'use client';
import dynamic from 'next/dynamic';
import { useRef } from 'react';
import { useAmbientActivity } from '@/components/visual/use-ambient-activity';
import {
  approvedPersonalLibrarySideRay as ray,
  personalLibrarySideRayRendererProps,
} from '@/components/visual/personal-library-side-ray-config';
import { useMotionPreference } from '@/state/motion-preference';
import styles from './personal-library.module.css';

const SideRays = dynamic(
  () => import('@/components/visual/gallery-vendor/SideRays'),
  { ssr: false },
);

/** Static approved warm atmosphere; Stage 7.3C can replace only this layer. */
export function LibraryAtmosphere({ empty }: { empty: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const { disabled } = useMotionPreference();
  const activity = useAmbientActivity(root, !empty, disabled);
  return (
    <div
      ref={root}
      aria-hidden="true"
      data-library-atmosphere={empty ? 'empty' : 'static'}
      className={empty ? styles.emptyAtmosphere : styles.ambient}
    >
      {empty && activity.running && (
        <SideRays
          {...personalLibrarySideRayRendererProps(ray)}
          maxDevicePixelRatio={1}
          style={{
            height: ray.height,
            maskImage: `linear-gradient(90deg, rgba(0,0,0,${1 - ray.maskStrength}), #000 42%)`,
          }}
        />
      )}
    </div>
  );
}
