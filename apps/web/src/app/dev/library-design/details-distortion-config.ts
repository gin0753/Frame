import {
  approvedMovieBackdropDistortion,
  type MovieBackdropDistortionConfig,
} from '@/components/visual/cinematic-design-config';

export type DetailsDistortionConfig = MovieBackdropDistortionConfig;
export const detailsDistortionPresets: Record<
  'subtle' | 'standard',
  DetailsDistortionConfig
> = {
  subtle: approvedMovieBackdropDistortion,
  standard: {
    grid: 24,
    strength: 0.09,
    radius: 0.22,
    recoveryMs: 240,
    response: 'drag',
  },
};

// Renderer decay is retention^(dt * 60). Expose its physical half-life in ms.
export const recoveryRetention = (halfLifeMs: number) =>
  Math.exp(Math.log(0.5) / (halfLifeMs * 0.001 * 60));

/** The native shader centers its cover crop. A clipped full-image surface lets
 * it match Stage 5's object-position: 60% center without changing the vendor. */
export function detailsBackdropSurface(
  width: number,
  height: number,
  aspect: number,
) {
  const surfaceWidth = Math.max(width, height * aspect);
  const surfaceHeight = Math.max(height, width / aspect);
  return {
    width: surfaceWidth,
    height: surfaceHeight,
    left: (width - surfaceWidth) * 0.6,
    top: (height - surfaceHeight) * 0.5,
  };
}
