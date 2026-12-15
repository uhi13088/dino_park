import { describe, expect, it } from 'vitest';
import { INITIAL_GRID_SIZE, MAX_GRID_SIZE } from '@dino-park/shared';
import { containsIslandLand, projectIslandArt } from './IslandWorld';
import { gridToScreen, screenToGrid, screenToGridPoint } from './IsometricGrid';

describe('coastal park alignment', () => {
  it('anchors the saved starter parcel on the original clearing beside the crescent bay', () => {
    const middle = (INITIAL_GRID_SIZE - 1) / 2;
    const park = gridToScreen(middle, middle);
    const clearing = projectIslandArt({ x: 379, y: 503 });
    const bay = projectIslandArt({ x: 370, y: 614 });
    expect(park.x).toBeCloseTo(clearing.x, -1);
    expect(park.y).toBe(clearing.y);
    const bayTile = screenToGridPoint(bay.x, bay.y);
    expect(containsIslandLand(bayTile)).toBe(false);
  });

  it('preserves tile identity and takes both expansion edges inland', () => {
    const home = gridToScreen(0, 0);
    for (const tile of [
      { x: INITIAL_GRID_SIZE + 3, y: 7 },
      { x: 8, y: INITIAL_GRID_SIZE + 3 },
      { x: MAX_GRID_SIZE - 1, y: 0 },
      { x: 0, y: MAX_GRID_SIZE - 1 },
      { x: MAX_GRID_SIZE - 1, y: MAX_GRID_SIZE - 1 },
    ]) {
      const point = gridToScreen(tile.x, tile.y);
      expect(point.x).toBeGreaterThan(home.x);
      expect(screenToGrid(point.x, point.y)).toEqual(tile);
      expect(containsIslandLand(tile)).toBe(true);
    }
  });
});
