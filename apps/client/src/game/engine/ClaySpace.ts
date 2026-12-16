import { ISO_CONFIG } from './IsometricGrid';
import type { OrthographicCamera } from 'three';

// The shipped Wildwood mesh has its origin at the centre of the original
// 20×20 plot, independent of how far the park has since expanded.
export const tileWidth = ISO_CONFIG.TILE_WIDTH * Math.SQRT1_2;
export const tileDepth = ISO_CONFIG.TILE_HEIGHT * Math.SQRT1_2;
const originX = (19 * ISO_CONFIG.TILE_WIDTH) / 2;
export type CameraState = { x: number; y: number; zoom: number };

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
  const pitch = Math.asin(ISO_CONFIG.TILE_HEIGHT / ISO_CONFIG.TILE_WIDTH);
  camera.position.set(center.x, 100 * Math.sin(pitch), center.z + 100 * Math.cos(pitch));
  camera.lookAt(center.x, 0, center.z);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

// The atlas outside the authored bay continues to use the island projection.
export function inClayBay(view: CameraState, width: number, height: number) {
  const { x, z } = toClay(view.x, view.y);
  const dx = width / (2 * tileWidth * view.zoom);
  const dz = height / (2 * tileDepth * view.zoom);
  return Math.abs(x) + dx < 53 && z - dz > -54 && z + dz < 55;
}

export function bayHome(width: number, height: number) {
  const ratio = width / height;
  const span = Math.min(46 * ratio, Math.max(Math.min(45, 32 * ratio + 10), 30.6, 23.45 * ratio));
  return { x: originX, y: tileDepth * 6.17, zoom: width / (tileWidth * span) };
}
