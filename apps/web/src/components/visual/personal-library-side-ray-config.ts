import type { SideRaysProps } from './gallery-vendor/SideRays';

/** Owner-approved Stage 7.1 presentation contract for future Stage 7.3 integration.
 * This passive module does not activate a renderer or authorize production release.
 * Angles are degrees below the leftward horizontal; width/fadeStart are percent,
 * height/x/y are CSS pixels, and the remaining values use the renderer's public units.
 */
export type PersonalLibrarySideRayConfig = Readonly<{
  origin: 'top-right' | 'right';
  angle: number;
  spread: number;
  falloff: number;
  intensity: number;
  sharpness: number;
  density: number;
  glow: number;
  speed: number;
  opacity: number;
  width: number;
  height: number;
  x: number;
  y: number;
  maskStrength: number;
  fadeStart: number;
  followMouse: boolean;
  mouseInfluence: number;
}>;

export const approvedPersonalLibrarySideRay: PersonalLibrarySideRayConfig =
  Object.freeze({
    origin: 'top-right',
    followMouse: false,
    angle: 35,
    spread: 1,
    falloff: 0.8,
    intensity: 2.3,
    sharpness: 0.65,
    density: 15,
    glow: 0.15,
    speed: 2,
    opacity: 0.7,
    width: 100,
    height: 1100,
    x: 0,
    y: 0,
    maskStrength: 0.55,
    fadeStart: 62,
    mouseInfluence: 0.15,
  });

/** Stage 7.3C owner-directed production refinement: ~13% stronger beams.
 * Preserve the frozen Stage 7.1 study and every other presentation value.
 */
export const productionPersonalLibrarySideRay: PersonalLibrarySideRayConfig =
  Object.freeze({ ...approvedPersonalLibrarySideRay, intensity: 2.6 });

/** Preserve the accepted palette and the pinned renderer's native conversions.
 * Its automatic shader sway remains 0.035 radians (approximately +/-2 degrees).
 * Capability-based rendering policy belongs to integration, not this preset.
 */
export function personalLibrarySideRayRendererProps(
  ray: PersonalLibrarySideRayConfig,
) {
  const baseAngle =
    ray.origin === 'top-right'
      ? 180 - (2.48 * 180) / Math.PI
      : (3.42 * 180) / Math.PI - 180;
  return {
    origin: ray.origin,
    rayColor1: '#e9c7a2',
    rayColor2: '#a76132',
    blend: 0.45,
    tilt: ray.angle - baseAngle,
    spread: ray.spread,
    falloff: ray.falloff,
    intensity: ray.intensity,
    sharpness: ray.sharpness,
    density: ray.density,
    glow: ray.glow,
    speed: ray.speed,
    opacity: ray.opacity,
    followMouse: ray.followMouse,
    mouseInfluence: ray.mouseInfluence,
    intro: false,
  } satisfies SideRaysProps;
}
