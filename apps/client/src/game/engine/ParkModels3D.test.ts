import { describe, expect, it } from 'vitest';
import { OrthographicCamera, Vector3 } from 'three';
import { alignCamera, toClay, bayHome, toPlot, inClayBay } from './ClaySpace';
import { gridToScreen } from './IsometricGrid';

describe('Wildwood park coordinates', () => {
  it.each([
    [844, 390],
    [390, 844],
    [1366, 768],
  ])('starts with gate and pier in the bay at %i × %i', (w, h) => {
    const home = bayHome(w, h);
    expect(inClayBay(home, w, h)).toBe(true);
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 250);
    alignCamera(camera, home, w, h);
    for (const point of [
      new Vector3(2.065, 0, 11.964),
      new Vector3(5.57, 0, 25.927),
      new Vector3(0, 0, -14.14),
    ]) {
      const ndc = point.project(camera);
      expect(Math.abs(ndc.x)).toBeLessThan(1);
      expect(Math.abs(ndc.y)).toBeLessThan(1);
    }
    expect(inClayBay({ ...home, x: 5000 }, w, h)).toBe(false);
  });
  it.each([
    [844, 390, 0.35, 632.5, 152.5],
    [390, 844, 1.25, 576, 0],
    [1366, 768, 2, 704, 272],
  ])('aligns with saved tiles at %i × %i and zoom %f', (width, height, zoom, x, y) => {
    const camera = new OrthographicCamera();
    alignCamera(camera, { x, y, zoom }, width, height);
    for (const [gx, gy] of [
      [0, 0],
      [2.5, 19.5],
      [9, 9],
      [9.65, 9.65],
      [-2, 7],
    ]) {
      const map = gridToScreen(gx, gy);
      const { x: cx, z } = toClay(map.x, map.y);
      const projected = new Vector3(cx, 0, z).project(camera);
      expect(toPlot(cx, z).x).toBeCloseTo(gx);
      expect(toPlot(cx, z).y).toBeCloseTo(gy);
      expect((projected.x * width) / 2).toBeCloseTo((map.x - x) * zoom, 6);
      expect((-projected.y * height) / 2).toBeCloseTo((map.y - y) * zoom, 6);
    }
  });
});
