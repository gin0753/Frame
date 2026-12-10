/** Single-pass living nebula. Time affects internal sampling,
 * while the large composition masks and the star positions stay fixed. */
export const livingNebulaFragment = `
precision highp float;
uniform vec2 uResolution;
uniform float uTime;
uniform float uIntensity;
uniform float uStars;
uniform vec3 uBlue;
uniform vec3 uPurple;

float hash(vec2 p) { return fract(sin(dot(p, vec2(83.17, 219.43))) * 17683.71); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
float cloud(vec2 p) {
  float n = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) {
    n += a * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.7;
    a *= 0.5;
  }
  return n;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  float aspect = uResolution.x / uResolution.y;
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
  // Spatially varying, bounded waves deform sampling rather than translating
  // the whole scene. Incommensurate frequencies avoid a short repeated loop.
  float t = uTime;
  vec2 flow = vec2(
    sin(p.y * 4.1 + p.x * 1.2 - t * 1.25) + 0.45 * sin(p.y * 7.0 + t * 0.71),
    0.7 * sin(p.x * 3.3 - p.y * 1.7 - t * 0.91) + 0.3 * cos(p.y * 5.0 + t * 0.53)
  );
  vec2 warp = vec2(noise(p * 2.1 + 1.3), noise(p * 2.1 + vec2(8.2, 3.1)));
  vec2 q = p + (warp - 0.45) * 0.27;
  vec2 moving = q + flow * 0.095;
  float broad = cloud(moving * 4.2);
  float detail = cloud((q + flow * 0.15) * 9.0 + 4.0);
  vec2 mainPos = (uv - vec2(0.79, 0.48)) / vec2(0.34, 0.47);
  vec2 smallPos = (uv - vec2(0.52, 0.18)) / vec2(0.23, 0.22);
  float mainShape = 1.0 - smoothstep(0.35, 1.12, length(mainPos) + (broad - 0.47) * 0.55);
  float smallShape = 1.0 - smoothstep(0.32, 1.12, length(smallPos) + (detail - 0.47) * 0.45);
  float density = clamp((broad - 0.27) * 1.9 + (detail - 0.45) * 0.38, 0.0, 1.0);
  float body = clamp(mainShape * density + smallShape * density * 0.48, 0.0, 1.0);
  float rim = mainShape * (1.0 - mainShape) * smoothstep(0.38, 0.72, detail);
  float depth = smoothstep(0.32, 0.72, broad) * body;
  vec3 color = vec3(0.006, 0.010, 0.022);
  vec3 cloudColor = mix(uBlue * 1.35, uPurple * 1.18, smoothstep(0.25, 0.75, warp.y));
  color += cloudColor * (body * 0.78 + depth * 0.65 + rim * 0.65) * uIntensity;
  float curve = moving.y * 14.0 + sin(moving.x * 3.0 + broad * 3.0) * 1.7 + broad * 3.4;
  float strands = pow(max(0.0, 1.0 - abs(sin(curve))), 14.0);
  float fine = pow(max(0.0, 1.0 - abs(sin(curve * 1.73 + detail * 2.0))), 22.0);
  float light = smoothstep(0.35, 0.65, broad + 0.12 * detail);
  color += mix(uBlue, uPurple, 0.35) * (strands * 0.32 + fine * 0.12) * body * light * uIntensity;
  // Jittered cells with a low deterministic occupancy; radii are in pixels.
  // Cell centres are inset so each point is fully contained in its own cell.
  vec2 pixel = uv * uResolution;
  float cellSize = max(24.0, uResolution.y / 19.0);
  vec2 cell = floor(pixel / cellSize);
  vec2 local = fract(pixel / cellSize);
  vec2 point = 0.18 + 0.64 * vec2(hash(cell + 11.0), hash(cell + 27.0));
  float seed = hash(cell + 49.0);
  float radius = mix(0.45, 1.15, hash(cell + 71.0));
  float distancePx = length(local - point) * cellSize;
  float star = 1.0 - smoothstep(max(0.0, radius - 0.65), radius + 0.65, distancePx);
  float present = step(0.955, seed) * step(0.001, uStars);
  float brightness = mix(0.12, 0.38, step(0.994, seed));
  color += vec3(0.60, 0.69, 0.85) * star * present * brightness * (1.0 - body * 0.55);
  gl_FragColor = vec4(color, 1.0);
}`;

// Derive the directed study from the original shader so its shared cloud,
// color and lighting code remains identical. The original string is untouched.
const organicMotion = `  vec2 flow = vec2(
    sin(p.y * 4.1 + p.x * 1.2 - t * 1.25) + 0.45 * sin(p.y * 7.0 + t * 0.71),
    0.7 * sin(p.x * 3.3 - p.y * 1.7 - t * 0.91) + 0.3 * cos(p.y * 5.0 + t * 0.53)
  );
  vec2 warp = vec2(noise(p * 2.1 + 1.3), noise(p * 2.1 + vec2(8.2, 3.1)));
  vec2 q = p + (warp - 0.45) * 0.27;
  vec2 moving = q + flow * 0.095;
  float broad = cloud(moving * 4.2);
  float detail = cloud((q + flow * 0.15) * 9.0 + 4.0);`;
const directedMotion = `  // A diagonal path bends gradually across the panel. Large-scale density
  // moves slowly; medium and fine structures are sampled along that path.
  vec2 warp = vec2(noise(p * 2.1 + 1.3), noise(p * 2.1 + vec2(8.2, 3.1)));
  vec2 q = p + (warp - 0.45) * 0.27;
  vec2 direction = normalize(vec2(1.0, 0.40 + 0.22 * sin(q.x * 2.0)));
  vec2 normal = vec2(-direction.y, direction.x);
  float bend = sin(q.x * 2.8 - q.y * 2.0 - t * 0.45) * 0.07;
  float curl = sin(q.y * 5.0 + q.x * 1.7 - t * 0.67) * 0.035;
  vec2 large = q - direction * t * 0.018 + normal * bend * 0.3;
  vec2 moving = q - direction * t * 0.15 + normal * (bend + curl);
  vec2 finePos = q - direction * t * 0.20 + normal * (bend * 1.2 + curl);
  float broad = cloud(large * 2.0 + moving * 2.2);
  float detail = cloud(finePos * 9.0 + 4.0);`;
const organicStars = `  float radius = mix(0.45, 1.15, hash(cell + 71.0));
  float distancePx = length(local - point) * cellSize;
  float star = 1.0 - smoothstep(max(0.0, radius - 0.65), radius + 0.65, distancePx);
  float present = step(0.955, seed) * step(0.001, uStars);
  float brightness = mix(0.12, 0.38, step(0.994, seed));
  color += vec3(0.60, 0.69, 0.85) * star * present * brightness * (1.0 - body * 0.55);`;
const directedStars = `  float radius = mix(0.95, 1.70, hash(cell + 71.0));
  float distancePx = length(local - point) * cellSize;
  float star = 1.0 - smoothstep(max(0.0, radius - 0.6), radius + 0.7, distancePx);
  float present = step(0.91, seed) * step(0.001, uStars);
  float brightness = mix(0.32, 0.58, step(0.975, seed));
  brightness = mix(brightness, 0.82, step(0.997, seed));
  vec3 starColor = mix(vec3(0.67, 0.76, 0.96), vec3(0.98, 0.85, 0.71), hash(cell + 91.0) * 0.65);
  // Soften stars around the headline while retaining a little cloud occlusion.
  float headline = (1.0 - smoothstep(0.12, 0.54, uv.x)) * smoothstep(0.22, 0.38, uv.y) * (1.0 - smoothstep(0.65, 0.82, uv.y));
  color += starColor * star * present * brightness * (1.0 - body * 0.28) * (1.0 - headline * 0.45);`;
const organicFilaments = `  float curve = moving.y * 14.0 + sin(moving.x * 3.0 + broad * 3.0) * 1.7 + broad * 3.4;
  float strands = pow(max(0.0, 1.0 - abs(sin(curve))), 14.0);
  float fine = pow(max(0.0, 1.0 - abs(sin(curve * 1.73 + detail * 2.0))), 22.0);
  float light = smoothstep(0.35, 0.65, broad + 0.12 * detail);
  color += mix(uBlue, uPurple, 0.35) * (strands * 0.32 + fine * 0.12) * body * light * uIntensity;`;
const readableFilaments = `  // A few broad, curved contours travel with medium-scale density rather
  // than brightening the whole cloud. Fine wisps remain a secondary detail.
  float curve = moving.y * 11.0 - moving.x * 4.4 + sin(moving.x * 2.5 + broad * 2.0) * 1.2;
  float strand = pow(max(0.0, 1.0 - abs(sin(curve))), 5.0);
  float fine = pow(max(0.0, 1.0 - abs(sin(curve * 1.8 + detail * 1.7))), 15.0);
  float light = smoothstep(0.28, 0.58, broad + 0.12 * detail);
  float cloudRegion = clamp(mainShape + smallShape * 0.35, 0.0, 1.0);
  color += mix(uBlue, uPurple, 0.35) * (strand * 0.34 + fine * 0.08) * cloudRegion * light * uIntensity;`;
export const directedNebulaFragment = livingNebulaFragment
  .replace(organicMotion, directedMotion)
  .replace(organicFilaments, readableFilaments)
  .replace(organicStars, directedStars);

// The orbital study retains the same density, stars and lighting; only the
// local flow direction changes. The off-panel focus avoids a rigid vortex.
export const orbitalNebulaFragment = directedNebulaFragment.replace(
  'vec2 direction = normalize(vec2(1.0, 0.40 + 0.22 * sin(q.x * 2.0)));',
  'vec2 offset = (q - vec2(aspect * 0.58, -0.65)) * vec2(0.75, 1.0);\n  vec2 direction = normalize(vec2(-offset.y + 0.35, offset.x * 0.55 + 0.55));',
);

// Scene blending changes cloud colors inside the same shader/program.
export function dualSceneFragment(fragment: string) {
  return fragment
    .replace(
      'uniform float uStars;',
      'uniform float uStars;\nuniform float uScene;',
    )
    .replace(
      'color += cloudColor * (body * 0.78 + depth * 0.65 + rim * 0.65) * uIntensity;',
      'cloudColor = mix(cloudColor, cloudColor * vec3(0.84, 0.80, 1.12) + vec3(0.012, 0.006, 0.025) * (0.4 + 0.6 * warp.y), clamp(uScene, 0.0, 1.0));\n  color += cloudColor * (body * 0.78 + depth * 0.65 + rim * 0.65) * uIntensity;',
    );
}
