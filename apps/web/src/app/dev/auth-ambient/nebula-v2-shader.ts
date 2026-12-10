/** Development-only V2 studies. Both share the same cloud field; FLOW adds
 * directional strands and highlights without ray marching or another pass. */
const nebulaV2 = (flow: boolean) => `
precision highp float;
uniform vec2 uResolution;
uniform float uTime;
uniform float uIntensity;
uniform float uStars;
uniform vec3 uBlue;
uniform vec3 uPurple;
#define FLOW ${flow ? '1' : '0'}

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
  float t = uTime * 0.16;
  vec2 drift = vec2(t * 0.12, -t * 0.045);
  vec2 warp = vec2(noise(p * 2.1 + drift), noise(p * 2.1 + vec2(8.2, 3.1) - drift));
  vec2 q = p + (warp - 0.45) * 0.27;
  float broad = cloud(q * 4.2 + drift);
  float detail = cloud(q * 9.0 - drift * 0.6 + 4.0);
  // Two overlapping, irregular volumes, weighted towards the right edge.
  vec2 mainPos = (uv - vec2(0.79, 0.48)) / vec2(0.34, 0.47);
  vec2 smallPos = (uv - vec2(0.52, 0.18)) / vec2(0.23, 0.22);
  float mainShape = 1.0 - smoothstep(0.35, 1.12, length(mainPos) + (broad - 0.47) * 0.85);
  float smallShape = 1.0 - smoothstep(0.32, 1.12, length(smallPos) + (detail - 0.47) * 0.65);
  float density = clamp((broad - 0.27) * 1.9 + (detail - 0.45) * 0.38, 0.0, 1.0);
  float body = clamp(mainShape * density + smallShape * density * 0.48, 0.0, 1.0);
  float rim = mainShape * (1.0 - mainShape) * smoothstep(0.38, 0.72, detail);
  float depth = smoothstep(0.32, 0.72, broad) * body;
  vec3 color = vec3(0.006, 0.010, 0.022);
  vec3 cloudColor = mix(uBlue * 1.35, uPurple * 1.18, smoothstep(0.25, 0.75, warp.y));
  color += cloudColor * (body * 0.78 + depth * 0.65 + rim * 0.65) * uIntensity;
#if FLOW == 1
  // Curved, translucent contours move through the same warped cloud field.
  float curve = q.y * 14.0 + sin(q.x * 3.0 + broad * 3.0) * 1.7 + broad * 3.4 - t * 1.3;
  float strands = pow(max(0.0, 1.0 - abs(sin(curve))), 14.0);
  float fine = pow(max(0.0, 1.0 - abs(sin(curve * 1.73 + detail * 2.0))), 22.0);
  float light = smoothstep(0.35, 0.65, broad + sin(q.x * 2.0 - t * 0.5) * 0.12);
  color += mix(uBlue, uPurple, 0.35) * (strands * 0.32 + fine * 0.12) * body * light * uIntensity;
#endif
  vec2 grid = uv * vec2(aspect, 1.0) * 85.0;
  vec2 cell = floor(grid);
  vec2 point = vec2(hash(cell + 11.0), hash(cell + 27.0));
  float star = 1.0 - smoothstep(0.01, 0.09, length(fract(grid) - point));
  star *= step(1.0 - uStars * 0.012, hash(cell + 49.0)) * step(0.001, uStars);
  color += vec3(0.35, 0.42, 0.55) * star * 0.4;
  gl_FragColor = vec4(color, 1.0);
}`;

export const volumetricNebulaFragment = nebulaV2(false);
export const cinematicFlowFragment = nebulaV2(true);
