import { OrthographicCamera, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { alignCamera, bayArrival, bayHome, constrainBay, inClayBay, toClay } from './ClaySpace';
import { projectGround, unprojectGround } from './ParkCamera';

it.each([
  [844, 390, 392],
  [568, 320, 0],
  [390, 844, 370],
  [1366, 768, 392],
])(
  'shows the route from the dock to the first exhibit after opening at %i × %i',
  (width, height, panel) => {
    const view = constrainBay(bayArrival(width, height, panel), width, height);
    const camera = new OrthographicCamera();
    alignCamera(camera, view, width, height);
    for (const point of [
      new Vector3(5.57, 0, 25.927),
      new Vector3(2.065, 0, 11.964),
      new Vector3(0, 0, 0),
    ]) {
      const ndc = point.project(camera);
      const screenX = (width * (ndc.x + 1)) / 2;
      expect(screenX).toBeGreaterThan(0);
      expect(screenX).toBeLessThan(panel < width * 0.65 ? width - panel : width);
      expect(Math.abs(ndc.y)).toBeLessThan(1);
    }
  },
);

it.each([
  [844, 390],
  [365, 628],
  [390, 844],
  [1366, 768],
])('keeps every corner in Wildwood at %i × %i', (width, height) => {
  for (const yaw of [0, 0.55, -1.2, Math.PI / 2, Math.PI]) {
    const home = bayHome(width, height);
    const far = constrainBay({ ...home, yaw, zoom: 0.001 }, width, height);
    expect(far.zoom).toBeLessThan(home.zoom);
    expect(alignCamera(new OrthographicCamera(), far, width, height)).toBeCloseTo(Math.PI / 6);
    expect(far.yaw).toBe(yaw);
    for (const direction of [-1, 1]) {
      const moved = constrainBay(
        { ...far, x: 10000 * direction, y: 10000 * direction },
        width,
        height,
      );
      expect(inClayBay(moved, width, height)).toBe(true);
    }
  }
});

it.each([20, 45, 65])('preserves %i° pitch at the terrain edges', (degrees) => {
  const pitch = (degrees * Math.PI) / 180;
  for (const [width, height] of [
    [844, 390],
    [390, 844],
  ]) {
    for (const yaw of [0, -0.65, Math.PI / 2, Math.PI]) {
      const view = constrainBay({ x: -10000, y: 10000, zoom: 0.01, yaw }, width, height, pitch);
      expect(inClayBay(view, width, height)).toBe(true);
      expect(alignCamera(new OrthographicCamera(), view, width, height)).toBeCloseTo(pitch);
    }
  }
});

it.each([0.85, -1.2, Math.PI / 2, Math.PI])(
  'keeps the ground marker and tap aligned after a turn of %f',
  (yaw) => {
    const camera = new OrthographicCamera();
    const view = { x: 600, y: 120, zoom: 1.4, yaw, depthScale: 1.38 };
    alignCamera(camera, view, 844, 390);
    const offset = projectGround(48, -56, view);
    const point = toClay(view.x + 48, view.y - 56);
    const ndc = new Vector3(point.x, 0, point.z).project(camera);
    expect(ndc.x * 422).toBeCloseTo(offset.x * view.zoom);
    expect(-ndc.y * 195).toBeCloseTo(offset.y * view.zoom);
    const picked = unprojectGround(offset.x, offset.y, view);
    expect(picked.x).toBeCloseTo(48);
    expect(picked.y).toBeCloseTo(-56);
  },
);
