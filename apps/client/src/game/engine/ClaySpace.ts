import { ISO_CONFIG } from './IsometricGrid';
import type { OrthographicCamera } from 'three';
import type { CameraState } from './ParkCamera';
export type { CameraState } from './ParkCamera';

// The shipped Wildwood mesh has its origin at the centre of the original
// 20×20 plot, independent of how far the park has since expanded.
export const tileWidth = ISO_CONFIG.TILE_WIDTH * Math.SQRT1_2;
export const tileDepth = ISO_CONFIG.TILE_HEIGHT * Math.SQRT1_2;
const originX = (19 * ISO_CONFIG.TILE_WIDTH) / 2;

export function toClay(x: number, y: number) {
  return { x: (x - originX) / tileWidth, z: y / tileDepth };
}
export function toPlot(x: number, z: number) {
  return { x: 9.5 + (x - z) * Math.SQRT1_2, y: 9.5 + (x + z) * Math.SQRT1_2 };
}

export function alignCamera(
  camera: OrthographicCamera,
  view: CameraState,
  width: number,
  height: number,
) {
  const center = toClay(view.x, view.y);
  const units = tileWidth * view.zoom;
  camera.right = width / (2 * units);
  camera.left = -camera.right;
  camera.top = height / (2 * units);
  camera.bottom = -camera.top;
  const pitch = Math.asin(((view.depthScale ?? 1) * tileDepth) / tileWidth);
  const yaw = view.yaw ?? 0;
  const radius = 100 * Math.cos(pitch);
  camera.position.set(
    center.x + radius * Math.sin(yaw),
    100 * Math.sin(pitch),
    center.z + radius * Math.cos(yaw),
  );
  camera.lookAt(center.x, 0, center.z);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return pitch;
}

function groundExtents(width: number, height: number, yaw = 0) {
  const c = Math.abs(Math.cos(yaw));
  const s = Math.abs(Math.sin(yaw));
  const x = width / (2 * tileWidth);
  const z = height / (2 * tileDepth);
  return { x: c * x + s * z, z: s * x + c * z };
}

// Keep the whole camera footprint inside the modeled terrain. Zooming out
// never requests the atlas. Only the explicit island view bypasses this limit.
export function constrainBay(view: CameraState, width: number, height: number, pitch?: number) {
  if (!width || !height) return view;
  // Keep the same projection at every magnification, even in portrait.
  // Stop at the last visible patch of 3D terrain instead of tilting the camera.
  const depthScale = pitch === undefined ? 1 : (Math.sin(pitch) * tileWidth) / tileDepth;
  const extent = groundExtents(width, height / depthScale, view.yaw);
  const zoom = Math.max(view.zoom, width / (tileWidth * 66), extent.x / 46, extent.z / 47);
  const { x, z } = toClay(view.x, view.y);
  const dx = extent.x / zoom;
  const dz = extent.z / zoom;
  return {
    ...view,
    depthScale,
    x: originX + tileWidth * Math.max(-52 + dx, Math.min(52 - dx, x)),
    y: tileDepth * Math.max(-53 + dz, Math.min(54 - dz, z)),
    zoom,
  };
}

// The atlas outside the authored bay continues to use the island projection.
export function inClayBay(view: CameraState, width: number, height: number) {
  const { x, z } = toClay(view.x, view.y);
  const half = groundExtents(width, height / (view.depthScale ?? 1), view.yaw);
  const dx = half.x / view.zoom;
  const dz = half.z / view.zoom;
  return Math.abs(x) + dx < 53 && z - dz > -54 && z + dz < 55;
}

export function bayHome(width: number, height: number) {
  const ratio = width / height;
  const span = Math.min(40 * ratio, Math.max(Math.min(45, 32 * ratio + 10), 30.6, 23.45 * ratio));
  return { x: originX, y: tileDepth * 6.17, zoom: width / (tileWidth * span) };
}

// Keep the first habitat, gate and landing together after the placement close-up.
export function bayArrival(width: number, height: number, drawer: number) {
  // In portrait the panel covers the whole map until the player dismisses it.
  const inset = drawer < width * 0.65 ? drawer : 0;
  const zoom = Math.min((width - inset) / (tileWidth * 23), height / (tileDepth * 36));
  return { x: originX + tileWidth * 3 + inset / (2 * zoom), y: tileDepth * 12, zoom };
}
