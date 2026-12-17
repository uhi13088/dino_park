import { describe, expect, it } from 'vitest';
import { BuildingStatus } from '@dino-park/shared';
import { gridToScreen } from '../engine/IsometricGrid';
import { findParasaurolophusWalk, sampleParasaurolophusWalk } from './parasaurolophusWalk';

const para = { id: 'para', positionX: 9, positionY: 9, isInPark: true };
const grassland = {
  id: 'grassland',
  typeId: 'habitat-grassland',
  positionX: 8,
  positionY: 8,
  status: BuildingStatus.ACTIVE,
};
const grid = { width: 20, height: 20 };

describe('Parasaurolophus enclosure motion', () => {
  it('keeps its projected track inside the grassland and rejects a missing, unbuilt or distant enclosure', () => {
    const corner = { ...para, positionX: 8, positionY: 10 };
    const route = findParasaurolophusWalk(corner, [grassland], [corner], grid);
    expect(route?.home).toEqual(gridToScreen(8, 10));
    expect(route?.destination.y).toBe(route?.home.y);
    // Riding farther along the horizontal projected row would take a foot outside the fence.
    expect(Math.abs((route?.destination.x ?? 0) - gridToScreen(8, 10).x)).toBeCloseTo(0.28 * 64);
    expect(findParasaurolophusWalk(para, [], [para], grid)).toBeNull();
    expect(
      findParasaurolophusWalk(
        para,
        [{ ...grassland, status: BuildingStatus.CONSTRUCTING }],
        [para],
        grid,
      ),
    ).toBeNull();
    expect(
      findParasaurolophusWalk({ ...para, positionX: 12 }, [grassland], [para], grid),
    ).toBeNull();
  });

  it('takes the other direction when a nearby dinosaur occupies its route, or stays idle if both are blocked', () => {
    const right = { ...para, id: 'right', positionX: 10 };
    const left = { ...para, id: 'left', positionX: 8 };
    const route = findParasaurolophusWalk(para, [grassland], [para, right], grid);
    expect(route?.destination.x).toBeLessThan(route?.home.x ?? 0);
    expect(findParasaurolophusWalk(para, [grassland], [para, right, left], grid)).toBeNull();
    expect(
      findParasaurolophusWalk(para, [grassland], [para, { ...right, isInPark: false }], grid)
        ?.destination.x,
    ).toBeGreaterThan(gridToScreen(para.positionX, para.positionY).x);
  });

  it('idles, walks, stops and mirrors the return leg', () => {
    const route = { home: { x: 0, y: 288 }, destination: { x: 27, y: 288 } };
    const sample = (time: number) => sampleParasaurolophusWalk(route, time);
    expect(sample(900)).toEqual({ position: route.home, facingRight: true, walking: false });
    expect(sample(1220).position.x).toBeCloseTo(3.24);
    expect(sample(1220)).toMatchObject({ position: { y: 288 }, facingRight: true, walking: true });
    expect(sample(2200)).toEqual({
      position: route.destination,
      facingRight: true,
      walking: false,
    });
    expect(sample(4000).facingRight).toBe(false);
    expect(sample(4000).position.x).toBeLessThan(27);
    expect(sample(4800)).toEqual({ position: route.home, facingRight: true, walking: false });
  });

  it('shortens the track before entering a new pond and rock tile', () => {
    const road = findParasaurolophusWalk(para, [grassland], [para], grid);
    const shortened = findParasaurolophusWalk(para, [grassland], [para], grid, {}, [
      { x: 8, y: 8 },
      { x: 10, y: 10 },
    ]);
    const home = gridToScreen(para.positionX, para.positionY);
    expect((road?.destination.x ?? home.x) - home.x).toBeGreaterThan(32);
    expect((shortened?.destination.x ?? home.x) - home.x).toBeLessThan(32);
    expect(shortened?.home).toEqual(road?.home);
  });
});
