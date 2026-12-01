import { describe, expect, it } from 'vitest';
import { boundaryOpacity, type HandoffGeometry } from './boundary-handoff';

const bounds = {
  heading: [90, 360],
  controls: [90, 506],
  secondary: [90, 300],
} as const;
const geometry: HandoffGeometry = {
  visualLeft: 0,
  visualWidth: 720,
  formLeft: 720,
  formWidth: 590,
  bounds: {
    login: {
      heading: [...bounds.heading],
      controls: [...bounds.controls],
      secondary: [...bounds.secondary],
    },
    register: {
      heading: [...bounds.heading],
      controls: [...bounds.controls],
      secondary: [...bounds.secondary],
    },
  },
};
describe('boundary-aware visibility', () => {
  it('keeps intersected groups hidden and differentiates narrower text from controls', () => {
    expect(boundaryOpacity(0.7, geometry, 'register', 'controls')).toBe(0);
    expect(
      boundaryOpacity(0.85, geometry, 'register', 'heading'),
    ).toBeGreaterThan(boundaryOpacity(0.85, geometry, 'register', 'controls'));
    expect(boundaryOpacity(1, geometry, 'register', 'controls')).toBe(1);
  });
  it('uses no direction-dependent state and fails closed until measured', () => {
    expect(boundaryOpacity(0.7, null, 'register', 'heading')).toBe(0);
    const first = boundaryOpacity(0.85, geometry, 'register', 'secondary');
    boundaryOpacity(0.3, geometry, 'register', 'secondary');
    expect(boundaryOpacity(0.85, geometry, 'register', 'secondary')).toBe(
      first,
    );
  });
});
