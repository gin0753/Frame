import { expect, it } from 'vitest';
import {
  livingNebulaFragment,
  directedNebulaFragment,
  orbitalNebulaFragment,
  dualSceneFragment,
} from './nebula-v3-shader';

it('keeps organic motion while replacing both directed motion and starfield sections', () => {
  expect(livingNebulaFragment).toContain('vec2 flow = vec2(');
  expect(livingNebulaFragment).toContain('step(0.955, seed)');
  expect(directedNebulaFragment).not.toContain('vec2 flow = vec2(');
  expect(directedNebulaFragment).toContain('vec2 direction = normalize(');
  expect(directedNebulaFragment).toContain('step(0.91, seed)');
  expect(directedNebulaFragment).toContain('step(0.001, uStars)');
  expect(directedNebulaFragment).toContain('float strand = pow(');
  expect(livingNebulaFragment).toContain('float strands = pow(');
});

it('creates orbital and dual-scene variants without changing the directional source', () => {
  expect(orbitalNebulaFragment).toContain('vec2 offset =');
  expect(directedNebulaFragment).not.toContain('vec2 offset =');
  expect(dualSceneFragment(orbitalNebulaFragment)).toContain(
    'uniform float uScene;',
  );
  expect(dualSceneFragment(orbitalNebulaFragment)).toContain(
    'clamp(uScene, 0.0, 1.0)',
  );
});
