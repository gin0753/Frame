import { expect, it } from 'vitest';
import {
  approvedHomepageUnavailableSilk,
  approvedLibraryGridMotion,
  approvedMovieBackdropDistortion,
  approvedSearchSilkIntensity,
  approvedWideCatalogColumns,
} from './cinematic-design-config';
import {
  approvedPersonalLibrarySideRay,
  productionPersonalLibrarySideRay,
  personalLibrarySideRayRendererProps,
} from './personal-library-side-ray-config';

it('retains the Owner-frozen page-specific presentation contracts', () => {
  expect(approvedSearchSilkIntensity).toBe(0.875);
  expect(approvedWideCatalogColumns).toBe('6');
  expect(approvedHomepageUnavailableSilk).toEqual({
    saturation: 0.75,
    highlights: 0.875,
  });
  expect(approvedMovieBackdropDistortion).toEqual({
    grid: 32,
    strength: 0.025,
    radius: 0.18,
    recoveryMs: 140,
    response: 'drag',
  });
  expect(approvedLibraryGridMotion).toEqual({
    width: 100,
    height: 480,
    x: -40,
    y: -40,
    opacity: 0.85,
    fadeStrength: 0.55,
    fadeStart: 45,
    rotation: -8,
    tileSize: 6,
    spacing: 8,
    speed: 5,
  });
  expect(Object.isFrozen(approvedMovieBackdropDistortion)).toBe(true);
});

it('preserves exact Side Ray public values and angle mapping', () => {
  expect(approvedPersonalLibrarySideRay).toEqual({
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
  const renderer = personalLibrarySideRayRendererProps(
    approvedPersonalLibrarySideRay,
  );
  expect(renderer.tilt).toBeCloseTo(-2.90647, 4);
  expect(renderer).toMatchObject({
    rayColor1: '#e9c7a2',
    rayColor2: '#a76132',
    intensity: 2.3,
    speed: 2,
    followMouse: false,
  });
});

it('applies only the owner-approved production beam intensity increase', () => {
  expect(productionPersonalLibrarySideRay).toEqual({
    ...approvedPersonalLibrarySideRay,
    intensity: 2.6,
  });
  expect(
    productionPersonalLibrarySideRay.intensity /
      approvedPersonalLibrarySideRay.intensity,
  ).toBeCloseTo(1.13, 2);
});
