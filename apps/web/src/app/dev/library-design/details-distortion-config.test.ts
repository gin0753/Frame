import { describe, expect, it } from 'vitest';
import {
  detailsBackdropSurface,
  recoveryRetention,
} from './details-distortion-config';

describe('Movie Details distortion mappings', () => {
  it('matches Stage 5 cover cropping at 60% horizontally on desktop and mobile', () => {
    for (const [width, height, aspect] of [
      [1440, 672, 16 / 9],
      [390, 700, 16 / 9],
      [1840, 672, 2.4],
    ]) {
      const surface = detailsBackdropSurface(width, height, aspect);
      expect(surface.width / surface.height).toBeCloseTo(aspect);
      expect(surface.width).toBeGreaterThanOrEqual(width);
      expect(surface.height).toBeGreaterThanOrEqual(height);
      expect(surface.left).toBeCloseTo((width - surface.width) * 0.6);
      expect(surface.top).toBeCloseTo((height - surface.height) * 0.5);
    }
  });
  it('maps recovery half-life to the native time-normalized retention at different frame rates', () => {
    for (const halfLifeMs of [50, 140, 240, 1200]) {
      const retention = recoveryRetention(halfLifeMs);
      expect(retention).toBeGreaterThan(0);
      expect(retention).toBeLessThan(0.995);
      for (const fps of [30, 60, 120])
        expect(
          Math.pow(Math.pow(retention, 60 / fps), (fps * halfLifeMs) / 1000),
        ).toBeCloseTo(0.5);
    }
  });
});
