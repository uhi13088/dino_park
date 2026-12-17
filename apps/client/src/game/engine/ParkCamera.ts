// Isometric map coordinates already include the 2:1 foreshortening. Rotate
// in ground space so DOM markers, Pixi and the 3D camera share the same pivot.
export type CameraState = { x: number; y: number; zoom: number; yaw?: number; depthScale?: number };

export function rotateGround(x: number, y: number, yaw = 0) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: c * x - 2 * s * y, y: 0.5 * s * x + c * y };
}

export function projectGround(x: number, y: number, view: CameraState) {
  const point = rotateGround(x, y, view.yaw);
  return { x: point.x, y: point.y * (view.depthScale ?? 1) };
}

export function unprojectGround(x: number, y: number, view: CameraState) {
  return rotateGround(x, y / (view.depthScale ?? 1), -(view.yaw ?? 0));
}
