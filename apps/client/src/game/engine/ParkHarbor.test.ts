import { Container, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { ParkOperationsResponse } from '@dino-park/shared';
import { screenToGridPoint } from './IsometricGrid';
import { containsIslandLand, projectIslandArt, starterParkSceneBounds } from './IslandWorld';
import { getHarborGateTrail, getParkEntranceFrame } from './ParkExterior';
import { harborTexturePaths, ParkHarbor } from './ParkHarbor';
import { HARBOR_PIER_HEAD, HARBOR_PIER_LANDFALL, interpolateHarborPoint } from './ParkHarborRoute';

const starterGate = {
  id: 'gate',
  x: 11,
  y: 16,
  width: 4,
  height: 4,
  onBoundary: true,
  side: 'bottom' as const,
};
const harbor: NonNullable<ParkOperationsResponse['harbor']> = {
  level: 1,
  shipSize: 'small',
  shipCount: 1,
  seatsPerShip: 108,
  roundTripSeconds: 180,
  visitorsPerMinute: 36,
  upgrade: null,
};

describe('Crescent Bay land approach', () => {
  it.each([
    { width: 20, gate: starterGate },
    { width: 20, gate: { ...starterGate, x: 0, y: 16, side: 'left' } },
    { width: 100, gate: { ...starterGate, x: 12, y: 0, side: 'top' } },
    { width: 100, gate: { ...starterGate, x: 96, y: 11, side: 'right' } },
  ] as const)('walks from the $gate.side gate to the same pier on dry land', ({ width, gate }) => {
    const frame = getParkEntranceFrame(width, width, gate)!;
    const route = getHarborGateTrail(width, width, frame, null);
    expect(route.length).toBeGreaterThan(2);
    expect(route[0]).toEqual(screenToGridPoint(frame.center.x, frame.center.y));
    expect(route.at(-1)).toEqual(screenToGridPoint(HARBOR_PIER_LANDFALL.x, HARBOR_PIER_LANDFALL.y));
    for (let i = 1; i < route.length; i++) {
      for (let hop = 1; hop <= 50; hop++) {
        const point = interpolateHarborPoint(route[i - 1], route[i], hop / 50);
        expect(containsIslandLand(point), `${point.x}, ${point.y}`).toBe(true);
        expect(
          point.x < -0.5 || point.y < -0.5 || point.x > width - 0.5 || point.y > width - 0.5,
        ).toBe(true);
      }
    }
  });

  it('keeps the shoreline and pier approach in the starting camera', () => {
    const { left, right, top, bottom } = starterParkSceneBounds;
    const nearBay = projectIslandArt({ x: 410, y: 588 });
    for (const { x, y } of [HARBOR_PIER_LANDFALL, nearBay]) {
      expect(x).toBeGreaterThan(left);
      expect(x).toBeLessThan(right);
      expect(y).toBeGreaterThan(top);
      expect(y).toBeLessThan(bottom);
    }
    expect(containsIslandLand(screenToGridPoint(nearBay.x, nearBay.y))).toBe(false);
    expect(containsIslandLand(screenToGridPoint(HARBOR_PIER_HEAD.x, HARBOR_PIER_HEAD.y))).toBe(
      false,
    );
  });
});

describe('Crescent Bay passenger traffic', () => {
  const visit = {
    arrival: [HARBOR_PIER_LANDFALL, { x: 200, y: 1150 }],
    departure: [{ x: 200, y: 1150 }, HARBOR_PIER_LANDFALL],
  };

  it('docks, walks passengers into park, brings them back, and sails away', () => {
    const traffic = new Container();
    const scene = new ParkHarbor({ [harborTexturePaths[0]]: Texture.EMPTY }, traffic, false);
    scene.sync(harbor, true, false, [visit]);
    const ferry = traffic.children[0];
    const guest = traffic.children[1];
    const originalLocation = ferry.x;
    expect(guest.visible).toBe(false);

    scene.update(8000);
    const dockedLocation = ferry.x;
    expect(dockedLocation).toBeGreaterThan(originalLocation);
    expect(guest.visible).toBe(true);
    expect(guest.y).toBeGreaterThan(HARBOR_PIER_HEAD.y - 25);

    scene.update(18000);
    expect(guest.visible).toBe(true);
    expect(guest.x).toBeLessThan(HARBOR_PIER_LANDFALL.x);
    expect(guest.y).toBeLessThan(HARBOR_PIER_LANDFALL.y);
    expect(ferry.x).toBe(dockedLocation);

    scene.sync(harbor, false, true, [visit]);
    scene.update(16000);
    expect(guest.x).toBeGreaterThan(300);
    expect(guest.y).toBeGreaterThan(1200);
    scene.sync(harbor, false, false, [visit]);
    let sawDeparture = false;
    for (let second = 0; second < 35; second++) {
      scene.update(1000);
      if (ferry.visible && ferry.x < dockedLocation) {
        expect(guest.visible).toBe(false);
        sawDeparture = true;
      }
    }
    expect(sawDeparture).toBe(true);
    expect(ferry.visible).toBe(false);
    expect(guest.visible).toBe(false);

    scene.update(10000);
    expect(ferry.visible).toBe(false);
    traffic.destroy({ children: true });
    scene.dock.destroy();
  });

  it('uses an already approaching ferry for outbound guests after admissions pause', () => {
    const traffic = new Container();
    const scene = new ParkHarbor({ [harborTexturePaths[0]]: Texture.EMPTY }, traffic, false);
    scene.sync(harbor, true, false, [visit]);
    scene.update(4000);
    scene.sync(harbor, false, true, [visit]);
    scene.update(4000);
    const guest = traffic.children[1];
    expect(guest.visible).toBe(true);
    expect(guest.x).toBeLessThan(400);
    expect(guest.y).toBeLessThan(HARBOR_PIER_LANDFALL.y);
    traffic.destroy({ children: true });
    scene.dock.destroy();
  });

  it('waits until the next scheduled round trip before bringing another group', () => {
    const traffic = new Container();
    const scene = new ParkHarbor({ [harborTexturePaths[0]]: Texture.EMPTY }, traffic, false);
    scene.sync(harbor, true, false, [visit]);
    const ferry = traffic.children[0];
    for (let second = 0; second < harbor.roundTripSeconds - 1; second++) scene.update(1000);
    expect(ferry.visible).toBe(false);
    scene.update(2000);
    expect(ferry.visible).toBe(true);
    traffic.destroy({ children: true });
    scene.dock.destroy();
  });

  it('builds the second berth and switches to large passenger sprites at the final upgrade', () => {
    const traffic = new Container();
    const textures = Object.fromEntries(harborTexturePaths.map((path) => [path, Texture.EMPTY]));
    const scene = new ParkHarbor(textures, traffic, true);
    scene.sync(harbor, false, false, [visit]);
    expect(traffic.children.map((child) => child.label)).toEqual([
      'crescent-bay-ferry-1',
      'ferry-passenger',
      'ferry-passenger',
      'ferry-passenger',
    ]);
    scene.sync({ ...harbor, level: 3, shipCount: 2, shipSize: 'large' }, true, false, [visit]);
    expect(
      traffic.children.filter((child) => child.label.includes('crescent-bay-ferry')),
    ).toHaveLength(2);
    expect(traffic.children.filter((child) => child.label === 'ferry-passenger')).toHaveLength(10);
    expect(traffic.children.filter((child) => child.visible)).toHaveLength(2);
    traffic.destroy({ children: true });
    scene.dock.destroy();
  });
});
