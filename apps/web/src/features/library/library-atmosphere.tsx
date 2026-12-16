'use client';
import dynamic from 'next/dynamic';
import {
  Component,
  useCallback,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAmbientActivity } from '@/components/visual/use-ambient-activity';
import {
  productionPersonalLibrarySideRay as ray,
  personalLibrarySideRayRendererProps,
} from '@/components/visual/personal-library-side-ray-config';
import { useMotionPreference } from '@/state/motion-preference';
import { approvedLibraryGridMotion as grid } from '@/components/visual/cinematic-design-config';
import {
  allocateArtworkRows,
  deduplicateMovieArtwork,
} from '@/components/visual/library-grid-motion/library-artwork';
import { CinematicBackdrop } from './cinematic-backdrop';
import { useAtmosphereArtwork } from './use-atmosphere-artwork';
import styles from './personal-library.module.css';

const SideRays = dynamic(
  () => import('@/components/visual/gallery-vendor/SideRays'),
  { ssr: false },
);
const GridMotion = dynamic(
  () => import('@/components/visual/library-grid-motion/grid-motion'),
  { ssr: false },
);

class RendererBoundary extends Component<
  { children: ReactNode; onFailure?: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFailure?.();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Account-keyed by CollectionView; freshness never controls presentation. */
export function LibraryAtmosphere({
  empty,
  populated = false,
  failed = false,
}: {
  empty: boolean;
  populated?: boolean;
  failed?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const { disabled } = useMotionPreference();
  const activity = useAmbientActivity(root, false, disabled);
  const sourceRows = useAtmosphereArtwork();
  const [unusable, setUnusable] = useState<string[]>([]);
  const [rendererFailed, setRendererFailed] = useState(false);
  const rendererFailure = useCallback(() => setRendererFailed(true), []);
  const markUnusable = useCallback((id: string) => {
    setUnusable((ids) => (ids.includes(id) ? ids : [...ids, id]));
  }, []);
  const rows = useMemo(() => {
    if (!unusable.length) return sourceRows;
    return allocateArtworkRows(
      sourceRows.flat().filter((item) => !unusable.includes(item.movieId)),
      3,
      sourceRows,
    );
  }, [sourceRows, unusable]);
  const eligible = new Set(rows.flat().map((item) => item.movieId)).size;
  const enough = eligible >= 3;
  const showGrid = !empty && populated && enough && !failed && !rendererFailed;
  const artwork = deduplicateMovieArtwork(rows.flat());
  const showBackdrop =
    !empty &&
    populated &&
    !failed &&
    !rendererFailed &&
    eligible > 0 &&
    (!enough || activity.staticOnly);
  return (
    <div
      ref={root}
      aria-hidden="true"
      data-library-artwork-count={eligible}
      data-library-atmosphere={
        empty
          ? 'empty'
          : showBackdrop
            ? eligible === 1
              ? 'single'
              : 'diptych'
            : showGrid && !activity.staticOnly
              ? 'grid'
              : 'static'
      }
      className={empty ? styles.emptyAtmosphere : styles.ambient}
    >
      {empty && activity.running && (
        <RendererBoundary>
          <SideRays
            {...personalLibrarySideRayRendererProps(ray)}
            maxDevicePixelRatio={1}
            style={{
              height: ray.height,
              maskImage: `linear-gradient(90deg, rgba(0,0,0,${1 - ray.maskStrength}), #000 42%)`,
            }}
          />
        </RendererBoundary>
      )}
      {showBackdrop && (
        <CinematicBackdrop
          artwork={artwork.slice(0, 2)}
          onArtworkError={markUnusable}
        />
      )}
      {!empty && !failed && !rendererFailed && enough && activity.mount && (
        <div
          className={styles.gridAtmosphere}
          style={{
            width: `calc(${grid.width}% + 80px)`,
            height: grid.height,
            right: grid.x,
            top: grid.y,
            visibility: showGrid ? 'visible' : 'hidden',
            maskImage: `linear-gradient(90deg, transparent, #000 22%), linear-gradient(180deg, #000 0%, #000 ${grid.fadeStart}%, transparent 100%)`,
            maskComposite: 'intersect',
            WebkitMaskComposite: 'source-in',
          }}
        >
          <RendererBoundary onFailure={rendererFailure}>
            <GridMotion
              rowArtwork={rows}
              rows={9 - grid.tileSize}
              paused={!activity.running || !showGrid}
              onArtworkError={markUnusable}
              speed={grid.speed}
              angle={grid.rotation}
              gap={grid.spacing}
              parallax={0.12}
              dim={0.1}
              fade={0.12}
              style={{ opacity: grid.opacity }}
            />
          </RendererBoundary>
          <div
            className={styles.gridShade}
            style={{
              background: `linear-gradient(90deg, rgba(16,17,19,${Math.min(1, grid.fadeStrength + 0.45)}) 0%, rgba(16,17,19,${grid.fadeStrength}) 45%, rgba(16,17,19,${grid.fadeStrength * 0.45}) 100%), linear-gradient(180deg, rgba(16,17,19,0.45), transparent 25%, #101113 100%)`,
            }}
          />
        </div>
      )}
    </div>
  );
}
