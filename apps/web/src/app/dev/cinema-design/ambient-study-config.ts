import { approvedHomepageUnavailableSilk } from '@/components/visual/cinematic-design-config';

export type PurpleSilkConfig = {
  saturation: number;
  highlights: number;
};

export const originalPurpleSilk: PurpleSilkConfig = {
  saturation: 1,
  highlights: 1,
};
export const mutedPurpleSilk: PurpleSilkConfig =
  approvedHomepageUnavailableSilk;

export type GoldenOrbConfig = {
  size: number;
  glow: number;
  highlight: number;
  speed: number;
  wobble: number;
};
export const goldenOrbDefaults: GoldenOrbConfig = {
  size: 1.35,
  glow: 0.7,
  highlight: 0.65,
  speed: 0.45,
  wobble: 0.45,
};
