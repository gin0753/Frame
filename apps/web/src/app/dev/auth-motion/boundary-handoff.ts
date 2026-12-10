export type HandoffGroup = 'heading' | 'controls' | 'secondary';
export type HandoffScene = 'login' | 'register';
export type HandoffGeometry = {
  visualLeft: number;
  visualWidth: number;
  formLeft: number;
  formWidth: number;
  bounds: Record<HandoffScene, Record<HandoffGroup, [number, number]>>;
};

export function sceneOffset(progress: number, scene: HandoffScene) {
  return scene === 'login'
    ? -16 * Math.min(progress / 0.46, 1)
    : 16 * (1 - Math.max(0, (progress - 0.54) / 0.46));
}

export function boundaryOpacity(
  progress: number,
  geometry: HandoffGeometry | null,
  scene: HandoffScene,
  group: HandoffGroup,
) {
  if (!geometry) return 0;
  const { visualLeft, visualWidth, formLeft, formWidth, bounds } = geometry;
  const expansion = 1 + 0.13 * (1 - Math.abs(2 * progress - 1));
  const curtainLeft =
    visualLeft +
    visualWidth * 0.81818 * progress -
    (visualWidth * (expansion - 1)) / 2;
  const curtainRight = curtainLeft + visualWidth * expansion;
  const position =
    formLeft - formWidth * 1.22222 * progress + sceneOffset(progress, scene);
  const [left, right] = bounds[scene][group].map((x) => x + position);
  const distance = (edge: number) => Math.max(left - edge, edge - right, 0);
  const t = Math.min(
    1,
    Math.min(distance(curtainLeft), distance(curtainRight)) / 18,
  );
  return t * t * (3 - 2 * t);
}
