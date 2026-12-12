/** Stage 7.1 Owner-approved presentation values. Passive data only: importing
 * this module does not activate any production renderer. Stage 7.3 integrates
 * these values subject to the existing licensing and production-release gates.
 */
export const approvedSearchSilkIntensity = 0.875;
export const approvedWideCatalogColumns = '6';

export const approvedHomepageUnavailableSilk = Object.freeze({
  saturation: 0.75,
  highlights: 0.875,
});

export type MovieBackdropDistortionConfig = {
  grid: number;
  strength: number;
  radius: number;
  recoveryMs: number;
  response: 'drag' | 'push' | 'swirl' | 'off';
};
export const approvedMovieBackdropDistortion: Readonly<MovieBackdropDistortionConfig> =
  Object.freeze({
    grid: 32,
    strength: 0.025,
    radius: 0.18,
    recoveryMs: 140,
    response: 'drag',
  });

export type LibraryGridMotionConfig = {
  width: number;
  height: number;
  x: number;
  y: number;
  opacity: number;
  fadeStrength: number;
  fadeStart: number;
  rotation: number;
  tileSize: number;
  spacing: number;
  speed: number;
};
export const approvedLibraryGridMotion: Readonly<LibraryGridMotionConfig> =
  Object.freeze({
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
