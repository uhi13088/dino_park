import { describe, expect, it, vi } from 'vitest';
import { Graphics } from 'pixi.js';
import type { ParkOperationsResponse } from '@dino-park/shared';
import { gridToScreen, IsometricGrid, screenToGridPoint } from './IsometricGrid';
import { containsIslandLand, getIslandCoastClearance, getIslandScreenBounds } from './IslandWorld';
import { getVisitorRoute, ParkScenery } from './ParkScenery';
import {
  drawParkBoundary,
  getEntranceApproachOutline,
  getEntranceThresholdOutline,
  getGateFacadeSpan,
  getHarborGateTrail,
  getParkEntranceFrame,
} from './ParkExterior';

const entrance = { id: 'gate', x: 2, y: 6, width: 2, height: 2, onBoundary: true };
const closedPark: ParkOperationsResponse = {
  isOpen: false,
  canOpen: true,
  openingRequirements: [],
  ticketPrice: 20,
  visitorsPerMinute: 0,
  demandPerMinute: 19.5,
  capacity: 12,
  totalVisitors: 100,
  totalAdmissionGold: 2000,
  hourlyMaintenance: 95,
  gold: 9000,
  parkLevel: 5,
  firstVisitorsGoal: { current: 10, target: 10, rewarded: true },
  pathTiles: [
    { x: 2, y: 5 },
    { x: 2, y: 4 },
  ],
  entrance,
  suggestedEntrance: null,
  viewingPlatform: null,
  occupancy: { current: 8, capacity: 24, visitSeconds: 120 },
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

describe('park exterior', () => {
  it.each(['bottom', 'left'] as const)(
    'keeps the reserved plot and grows the gate façade between the %s rails',
    (side) => {
      const gate = {
        ...entrance,
        x: side === 'left' ? 0 : 11,
        y: 16,
        width: 4,
        height: 4,
        side,
      };
      const starter = getParkEntranceFrame(20, 20, gate)!;
      const approach = getHarborGateTrail(20, 20, starter, null);
      expect(approach.length).toBeGreaterThan(2);
      const back = new Graphics();
      const front = new Graphics();
      const center = screenToGridPoint(starter.center.x, starter.center.y);
      const railAt = (offset: number) => {
        const point =
          side === 'left'
            ? gridToScreen(center.x, center.y + offset)
            : gridToScreen(center.x + offset, center.y);
        return front.containsPoint({ x: point.x, y: point.y - 9 });
      };
      for (const [rank, halfWidth] of [1.1, 1.32, 1.54, 1.76, 1.98].entries()) {
        const level = rank + 1;
        const outerLane = rank * 0.31;
        const frame = getParkEntranceFrame(20, 20, { ...gate, level })!;
        expect(frame).toEqual({ ...starter, lanes: level });
        const span = getGateFacadeSpan(level);
        expect(span.left).toBeCloseTo(-halfWidth);
        expect(span.right).toBeCloseTo(halfWidth);
        const threshold = getEntranceThresholdOutline(20, 20, frame, gate, []);
        const axis = side === 'left' ? 'y' : 'x';
        expect(threshold[3][axis] - threshold[0][axis]).toBeCloseTo(
          2 * Math.max(0.93, outerLane + 0.74),
        );
        expect(getHarborGateTrail(20, 20, frame, null)).toEqual(approach);
        drawParkBoundary(back, front, 20, 20, frame);
        const { left, right } = span;
        // A corner post beside the façade can overhang a few pixels in projection.
        expect(railAt(left - 0.14)).toBe(true);
        expect(railAt(left + 0.25)).toBe(false);
        expect(railAt(right - 0.25)).toBe(false);
        expect(railAt(right + 0.14)).toBe(true);
        expect(railAt(0)).toBe(false);
      }
      back.destroy();
      front.destroy();
    },
  );

  it.each([
    { side: 'top', x: 2, y: 0, normal: 'y', limit: -0.5, sign: -1, egress: { x: 3, y: 2 } },
    { side: 'left', x: 0, y: 2, normal: 'x', limit: -0.5, sign: -1, egress: { x: 2, y: 3 } },
    { side: 'bottom', x: 2, y: 6, normal: 'y', limit: 7.5, sign: 1, egress: { x: 3, y: 5 } },
    { side: 'right', x: 6, y: 2, normal: 'x', limit: 7.5, sign: 1, egress: { x: 5, y: 3 } },
  ] as const)('connects the rail opening and both directions of road on the $side edge', (test) => {
    const gate = { ...entrance, x: test.x, y: test.y };
    const frame = getParkEntranceFrame(8, 8, gate)!;
    const along = test.normal === 'x' ? 'y' : 'x';
    const endpoint = (tile: number) =>
      test.normal === 'x' ? gridToScreen(test.limit, tile) : gridToScreen(tile, test.limit);
    expect(frame).toEqual({
      side: test.side,
      from: 2,
      to: 4,
      lanes: 1,
      start: endpoint(1.5),
      end: endpoint(3.5),
      center: endpoint(2.5),
    });
    const outline = getEntranceApproachOutline(8, 8, frame);
    const start = outline[0];
    const end = outline[outline.length - 1];
    expect(start[test.normal]).toBe(test.limit);
    expect(end[test.normal]).toBe(test.limit);
    expect((start[along] + end[along]) / 2).toBe(2.5);
    expect(outline.every((point) => (point[test.normal] - test.limit) * test.sign >= 0)).toBe(true);

    const throat = getEntranceThresholdOutline(8, 8, frame, gate, [test.egress]);
    expect(throat[0]).toEqual(start);
    expect(throat[3]).toEqual(end);
    expect(throat[1][test.normal]).toBe(test.egress[test.normal]);
    expect(throat[2][test.normal]).toBe(test.egress[test.normal]);
    expect((throat[1][along] + throat[2][along]) / 2).toBe(test.egress[along]);
  });

  it('keeps just one fence opening at a corner and skips an interior gate', () => {
    const backFence = new Graphics();
    const frontFence = new Graphics();
    const frame = getParkEntranceFrame(8, 8, { ...entrance, x: 6, y: 6 })!;
    expect(frame.side).toBe('bottom');
    drawParkBoundary(backFence, frontFence, 8, 8, frame);
    const rightRail = gridToScreen(7.5, 6.5);
    expect(backFence.containsPoint({ x: rightRail.x, y: rightRail.y - 3 })).toBe(true);
    expect(frontFence.containsPoint({ x: frame.center.x, y: frame.center.y - 3 })).toBe(false);
    expect(getParkEntranceFrame(8, 8, { ...entrance, x: 6, y: 0 })?.side).toBe('right');
    expect(getParkEntranceFrame(8, 8, { ...entrance, x: 0, y: 0 })?.side).toBe('top');
    expect(getParkEntranceFrame(8, 8, { ...entrance, onBoundary: false })).toBeNull();
    backFence.destroy();
    frontFence.destroy();
  });

  it('draws the foreground and background boundaries on their corresponding layers', () => {
    const backFence = new Graphics();
    const frontFence = new Graphics();
    drawParkBoundary(backFence, frontFence, 8, 8, null);
    const railAt = (x: number, y: number) => {
      const rail = gridToScreen(x, y);
      const point = { x: rail.x, y: rail.y - 3 };
      return [backFence.containsPoint(point), frontFence.containsPoint(point)];
    };
    expect(railAt(-0.5, 3)).toEqual([false, true]);
    expect(railAt(3, 7.5)).toEqual([false, true]);
    expect(railAt(7.5, 3)).toEqual([true, false]);
    expect(railAt(3, -0.5)).toEqual([true, false]);
    backFence.destroy();
    frontFence.destroy();
  });

  it('replaces the cut corners with horizontal and vertical rails while preserving the gate', () => {
    const backFence = new Graphics();
    const frontFence = new Graphics();
    const frame = getParkEntranceFrame(8, 8, entrance)!;
    const topRail = gridToScreen(7.25, -0.5);
    const diagonal = { x: topRail.x, y: topRail.y - 9 };
    const rightCorner = gridToScreen(7, 0);
    const horizontal = { x: rightCorner.x, y: rightCorner.y - 3 };
    const leftCorner = gridToScreen(0, 0);
    const vertical = { x: leftCorner.x, y: leftCorner.y - 7 };
    drawParkBoundary(backFence, frontFence, 8, 8, frame);
    expect(backFence.containsPoint(diagonal)).toBe(true);
    expect(backFence.containsPoint(horizontal)).toBe(false);
    expect(frontFence.containsPoint(vertical)).toBe(false);

    drawParkBoundary(backFence, frontFence, 8, 8, frame, [
      { tile: { x: 0, y: 0 }, corner: 'nw' },
      { tile: { x: 7, y: 0 }, corner: 'ne' },
    ]);
    expect(backFence.containsPoint(diagonal)).toBe(false);
    expect(backFence.containsPoint(horizontal)).toBe(true);
    expect(frontFence.containsPoint(vertical)).toBe(true);
    expect(frontFence.containsPoint({ x: frame.center.x, y: frame.center.y - 3 })).toBe(false);
    backFence.destroy();
    frontFence.destroy();
  });

  it('meets the server path when it starts on a different edge of the corner gate footprint', () => {
    const gate = { ...entrance, x: 0, y: 0, width: 4, height: 4, side: 'left' as const };
    const frame = getParkEntranceFrame(20, 20, gate)!;
    const throat = getEntranceThresholdOutline(20, 20, frame, gate, [
      { x: 2, y: 4 },
      { x: 2, y: 5 },
    ]);
    expect(frame.side).toBe('left');
    expect(throat[1].x).toBe(2);
    expect(throat[2].x).toBe(2);
    expect((throat[1].y + throat[2].y) / 2).toBe(4);
  });

  it('moves a corner gate opening to the selected edge while previewing and restores it on cancel', () => {
    const scene = new ParkScenery();
    const gate = { ...entrance, x: 6, y: 6, side: 'bottom' as const };
    const bottom = getParkEntranceFrame(8, 8, gate)!;
    const right = getParkEntranceFrame(8, 8, { ...gate, side: 'right' })!;
    const hasRail = ({ center, side }: typeof bottom) => {
      const layer = side === 'right' ? scene.backFence : scene.frontFence;
      return layer.containsPoint({ x: center.x, y: center.y - 3 });
    };
    scene.sync(8, 8, { ...closedPark, entrance: gate, pathTiles: [] });
    expect([hasRail(bottom), hasRail(right)]).toEqual([false, true]);

    scene.previewEntrance(8, 8, right);
    expect([hasRail(bottom), hasRail(right)]).toEqual([true, false]);

    scene.previewEntrance(8, 8, null);
    expect([hasRail(bottom), hasRail(right)]).toEqual([false, true]);
    scene.frontFence.destroy();
    scene.backFence.destroy();
    scene.ground.destroy();
    scene.exterior.destroy({ children: true });
  });

  it('keeps the authored coastline fixed and every supported lot corner on land', () => {
    const coast = getIslandCoastClearance({ x: -0.5, y: 20 }, 'x', -1);
    expect(coast).toBeGreaterThan(1);
    expect(Number.isFinite(coast)).toBe(true);
    expect(containsIslandLand({ x: -0.6 - coast, y: 20 })).toBe(false);
    const points = Array.from({ length: 101 * 101 }, (_, index) => ({
      x: (index % 101) - 0.5,
      y: Math.floor(index / 101) - 0.5,
    }));
    expect(points.every((point) => containsIslandLand(point))).toBe(true);
    const bounds = getIslandScreenBounds();
    expect(bounds.right - bounds.left).toBeGreaterThan(7400);
    expect(bounds.bottom - bounds.top).toBeGreaterThan(4000);
  });

  it.each([20, 40, 100])('keeps gate approaches dry for a %s-tile plot', (size) => {
    for (const place of [
      { side: 'top', x: 9, y: 0 },
      { side: 'left', x: 0, y: 16 },
      { side: 'bottom', x: 11, y: size - 4 },
      { side: 'right', x: size - 4, y: 12 },
    ] as const) {
      const gate = getParkEntranceFrame(size, size, {
        ...entrance,
        ...place,
        width: 4,
        height: 4,
      })!;
      const outline = getEntranceApproachOutline(size, size, gate, 0.16);
      expect(outline.every((point) => containsIslandLand(point))).toBe(true);
    }
  });

  it('draws the outside behind playable ground and leaves map input to the grid', () => {
    const grid = new IsometricGrid(8, 8);
    const scenery = new ParkScenery();
    grid.attachScenery(scenery);
    expect(grid.getChildIndex(scenery.exterior)).toBe(0);
    expect(grid.getChildIndex(scenery.ground)).toBeGreaterThan(0);
    expect(grid.getChildIndex(scenery.frontFence)).toBeGreaterThan(
      grid.getChildIndex(scenery.backFence),
    );
    expect(scenery.exterior.eventMode).toBe('none');
    grid.destroy({ children: true });
  });
});

describe('visitor road walk', () => {
  it.each([
    { level: 1, throughput: 16, side: 'bottom', lanes: [0] },
    { level: 2, throughput: 26, side: 'bottom', lanes: [-0.31, 0.31] },
    { level: 3, throughput: 36, side: 'bottom', lanes: [-0.62, 0, 0.62] },
    { level: 4, throughput: 36, side: 'bottom', lanes: [-0.93, -0.31, 0.31, 0.93] },
    { level: 5, throughput: 36, side: 'bottom', lanes: [-1.24, -0.62, 0, 0.62, 1.24] },
    { level: 5, throughput: 36, side: 'left', lanes: [-1.24, -0.62, 0, 0.62, 1.24] },
    { level: 5, throughput: 0.4, side: 'bottom', lanes: [0] },
  ] as const)(
    'uses completed Lv.$level $side gate lanes at $throughput guests per minute',
    ({ level, throughput, side, lanes }) => {
      const scenery = new ParkScenery();
      const gate = {
        ...entrance,
        x: side === 'left' ? 0 : 11,
        y: 16,
        width: 4,
        height: 4,
        side,
        level,
        connected: true,
      };
      const frame = getParkEntranceFrame(20, 20, gate)!;
      const center = screenToGridPoint(frame.center.x, frame.center.y);
      const span = side === 'left' ? 'y' : 'x';
      const depth = side === 'left' ? 'x' : 'y';
      const sign = side === 'left' ? -1 : 1;
      const pathTiles =
        side === 'left'
          ? [
              { x: 4, y: 18 },
              { x: 5, y: 18 },
            ]
          : [
              { x: 13, y: 15 },
              { x: 13, y: 14 },
            ];
      scenery.sync(20, 20, {
        ...closedPark,
        isOpen: true,
        visitorsPerMinute: throughput,
        harbor,
        entrance: gate,
        pathTiles,
      });
      const observed = new Set<number>();
      let waiters = 0;
      let reachedRoad = false;
      for (let frameIndex = 0; frameIndex < 2000; frameIndex++) {
        scenery.update(20);
        let waiting = 0;
        for (const guest of scenery.harborTraffic.children) {
          if (!guest.visible || guest.label !== 'ferry-passenger') continue;
          const point = screenToGridPoint(guest.x, guest.y);
          const distanceFromGate = (point[depth] - center[depth]) * sign;
          if (distanceFromGate >= 0 && distanceFromGate < 0.07) {
            observed.add(Math.round((point[span] - center[span]) / 0.21));
          }
          if (distanceFromGate > 0.5 && distanceFromGate < 2.1 && guest.scale.y === 1.55) {
            waiting++;
          }
          if (distanceFromGate < -4) reachedRoad = true;
        }
        waiters = Math.max(waiters, waiting);
        if (reachedRoad && observed.size === lanes.length) break;
      }
      expect([...observed].sort((a, b) => a - b)).toEqual(
        lanes.map((offset) => Math.round(offset / 0.21)),
      );
      expect(waiters).toBeGreaterThanOrEqual(lanes.length);
      expect(reachedRoad).toBe(true);
    },
  );

  it('does not create arrivals when the vault pauses admission or the entrance is disconnected', () => {
    const park: ParkOperationsResponse = {
      ...closedPark,
      isOpen: true,
      visitorsPerMinute: 16,
      harbor,
      entrance: {
        ...entrance,
        x: 11,
        y: 16,
        width: 4,
        height: 4,
        level: 5,
        connected: true,
      },
      pathTiles: [
        { x: 13, y: 15 },
        { x: 13, y: 14 },
      ],
      occupancy: { current: 0, capacity: 44, visitSeconds: 120 },
    };
    for (const overrides of [
      { goldVault: { admissionPaused: true, capacity: 10_000 } },
      { entrance: { ...park.entrance!, connected: false } },
    ]) {
      const scenery = new ParkScenery();
      scenery.sync(20, 20, { ...park, ...overrides });
      scenery.update(25_000);
      expect(
        scenery.harborTraffic.children.some(
          (child) => child.label === 'ferry-passenger' && child.visible,
        ),
      ).toBe(false);
    }
  });

  it('keeps an ordered route inside the connected road, including a branching union', () => {
    const tiles = [
      { x: 2, y: 5 },
      { x: 2, y: 4 },
      { x: 2, y: 3 },
      { x: 3, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 3 },
      { x: 9, y: 9 }, // A disconnected tile must never teleport the walker.
    ];
    const route = getVisitorRoute(tiles, entrance);
    expect(route[0]).toEqual({ x: 2, y: 5 });
    expect(route.length).toBeGreaterThan(3);
    expect(route).not.toContainEqual({ x: 9, y: 9 });
    for (let i = 1; i < route.length; i++) {
      expect(tiles).toContainEqual(route[i]);
      expect(Math.abs(route[i].x - route[i - 1].x) + Math.abs(route[i].y - route[i - 1].y)).toBe(1);
    }
  });
  it('draws no walk when there is no gate or road', () => {
    expect(getVisitorRoute([], entrance)).toEqual([]);
    expect(getVisitorRoute([{ x: 1, y: 1 }], null)).toEqual([]);
  });

  it('keeps remaining visitors visible after closing and clears them when they depart', () => {
    const scenery = new ParkScenery();
    scenery.sync(8, 8, closedPark);
    expect(scenery.visitors.children).toHaveLength(2);
    scenery.sync(8, 8, {
      ...closedPark,
      occupancy: { current: 0, capacity: 24, visitSeconds: 120 },
    });
    expect(scenery.visitors.children).toHaveLength(0);
  });

  it('places ice cream guests at the actual roadside stop and removes them when it disconnects', () => {
    const scenery = new ParkScenery();
    const stop = { x: 4, y: 5 };
    const iceCream: NonNullable<ParkOperationsResponse['iceCream']> = {
      buildingId: 'ice-cream',
      connected: true,
      path: [{ x: 3, y: 5 }, stop],
      stop,
      bay: 'side',
      currentGuests: 3,
      served: 5,
      missed: 0,
      litter: 2,
      supplyGold: 5,
      mainRoadStopSeconds: 0,
      cleaner: { gold: 1200, hours: 12, activeUntil: null, removed: 0, revision: 0 },
    };
    const operations = {
      ...closedPark,
      roadsAuthored: true,
      occupancy: { current: 3, capacity: 24, visitSeconds: 120 },
    };
    scenery.sync(8, 8, { ...operations, iceCream });
    const [group] = scenery.visitors.children;
    const point = gridToScreen(stop.x, stop.y);
    expect(group).toMatchObject({ x: point.x, y: point.y });
    expect('children' in group && group.children).toHaveLength(3);
    scenery.sync(8, 8, { ...operations, iceCream: { ...iceCream, connected: false } });
    expect(scenery.visitors.children).toHaveLength(0);
  });

  it('shows the larger exhibit group at its destination and clears its queue after an upgrade', () => {
    const hybridRoute = [...closedPark.pathTiles, { x: 2, y: 3 }, { x: 2, y: 2 }];
    const grasslandRoute = [...closedPark.pathTiles, { x: 3, y: 4 }, { x: 4, y: 4 }];
    const hybrid = {
      id: 'hybrid',
      dinosaurIds: ['stegoceratops'],
      visitorPath: hybridRoute,
      visitors: 41,
      viewingCapacity: 20,
      crowdingPercent: 51,
      satisfactionPercent: 65,
    };
    const grassland = {
      id: 'grassland',
      dinosaurIds: ['iguanodon'],
      visitorPath: grasslandRoute,
      visitors: 3,
      viewingCapacity: 12,
      crowdingPercent: 0,
      satisfactionPercent: 75,
    };
    const admission = {
      gatePerMinute: 100,
      exhibitPerMinute: 22,
      exhibitCount: 2,
      bottlenecks: ['exhibit' as const],
      entranceResearchCompleted: false,
      exhibitedDinosaurIds: ['stegoceratops', 'iguanodon'],
      exhibits: [hybrid, grassland],
      platformImpact: null,
    };
    const state = {
      ...closedPark,
      isOpen: true,
      occupancy: { current: 44, capacity: 44, visitSeconds: 120 },
      pathTiles: [...hybridRoute, ...grasslandRoute.slice(2)],
      admission,
    };
    const scenery = new ParkScenery();
    scenery.sync(8, 8, state);
    const people = scenery.visitors.children.slice();
    const near = (tile: { x: number; y: number }) => {
      const position = gridToScreen(tile.x, tile.y);
      return people.filter(
        (person) => Math.hypot(person.x - position.x, person.y - position.y) < 35,
      );
    };
    expect(near({ x: 2, y: 2 }).length).toBeGreaterThan(near({ x: 4, y: 4 }).length);
    expect(near({ x: 4, y: 4 })).toHaveLength(1);
    expect(scenery.crowdMarkers.children).toHaveLength(1);

    scenery.sync(8, 8, {
      ...state,
      admission: {
        ...admission,
        exhibits: [
          { ...hybrid, viewingCapacity: 40, crowdingPercent: 2, satisfactionPercent: 84 },
          grassland,
        ],
      },
    });
    expect(scenery.crowdMarkers.children).toHaveLength(0);
    expect(scenery.visitors.children).toHaveLength(people.length);
    expect(scenery.visitors.children[0]).toBe(people[0]);
    expect(near({ x: 2, y: 2 })).not.toHaveLength(0);

    scenery.sync(8, 8, {
      ...state,
      occupancy: { current: 0, capacity: 44, visitSeconds: 120 },
      admission: {
        ...admission,
        exhibits: [
          { ...hybrid, visitors: 0 },
          { ...grassland, visitors: 0 },
        ],
      },
    });
    expect(scenery.visitors.children).toHaveLength(0);
  });

  it('freezes legacy walkers with reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    try {
      const scenery = new ParkScenery();
      scenery.sync(8, 8, closedPark);
      const before = scenery.visitors.children.map(({ x, y }) => ({ x, y }));
      scenery.update(2000);
      expect(scenery.visitors.children.map(({ x, y }) => ({ x, y }))).toEqual(before);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('walks through the corner, pauses beside each face, and returns toward the entrance', () => {
    const approach = [...closedPark.pathTiles, { x: 2, y: 3 }];
    const frontage = [
      { x: 2, y: 3 },
      { x: 3, y: 3 },
      { x: 4, y: 3 },
      { x: 4, y: 2 },
      { x: 4, y: 1 },
    ];
    const edges = [
      ...approach.slice(1).map((to, index) => ({ from: approach[index], to })),
      ...frontage.slice(1).map((to, index) => ({ from: frontage[index], to })),
    ];
    const scenery = new ParkScenery();
    scenery.sync(8, 8, {
      ...closedPark,
      pathTiles: [...approach, ...frontage.slice(1)],
      pathEdges: edges,
      admission: {
        ...closedPark.admission,
        gatePerMinute: 100,
        exhibitPerMinute: 12,
        exhibitCount: 1,
        bottlenecks: [],
        entranceResearchCompleted: false,
        exhibitedDinosaurIds: ['para'],
        exhibits: [
          {
            id: 'grassland',
            dinosaurIds: ['para'],
            visitorPath: approach,
            viewingPath: frontage,
            viewingCornerIndex: 2,
            visitors: 1,
            viewingCapacity: 12,
            crowdingPercent: 0,
            satisfactionPercent: 75,
          },
        ],
        platformImpact: null,
      },
    });

    const [visitor] = scenery.visitors.children;
    const spots = frontage.map(({ x, y }) => gridToScreen(x, y));
    const samples = Array.from({ length: 200 }, () => {
      scenery.update(100);
      return { x: visitor.x, y: visitor.y };
    });
    type Point = (typeof spots)[number];
    const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
    const matches = (a: Point, b: Point) => distance(a, b) < 0.01;
    const between = (point: Point, start: Point, end: Point) =>
      !matches(point, start) &&
      !matches(point, end) &&
      Math.abs(distance(start, point) + distance(point, end) - distance(start, end)) < 0.01;
    for (const spot of [spots[0], spots[1], spots[4]]) {
      expect(samples.filter((point) => matches(point, spot)).length).toBeGreaterThan(8);
    }
    expect(samples.some((point) => between(point, spots[0], spots[1]))).toBe(true);
    expect(samples.some((point) => between(point, spots[2], spots[3]))).toBe(true);
    expect(samples.filter((point) => matches(point, spots[2])).length).toBeLessThan(3);
    const lastStop = samples.findIndex((point) => matches(point, spots[4]));
    const [roadStart, roadNext] = approach.map(({ x, y }) => gridToScreen(x, y));
    expect(samples.slice(lastStop).some((point) => between(point, roadNext, roadStart))).toBe(true);
  });
});

describe('Crescent Bay empty-park opening', () => {
  const path = Array.from({ length: 6 }, (_, i) => ({ x: 3, y: 15 - i }));
  function open(elapsed: number | undefined, current: number): ParkOperationsResponse {
    return {
      ...closedPark,
      isOpen: true,
      visitorsPerMinute: 12,
      totalVisitors: current,
      entrance: { ...entrance, x: 1, y: 16, width: 4, height: 4, side: 'bottom', connected: true },
      islandLayout: 'crescent-v2',
      occupancy: { current, capacity: 24, visitSeconds: 120 },
      harbor: { ...harbor, openingElapsedSeconds: elapsed },
      pathTiles: path,
      admission: {
        gatePerMinute: 16,
        exhibitPerMinute: 12,
        exhibitCount: 1,
        bottlenecks: [],
        entranceResearchCompleted: false,
        exhibitedDinosaurIds: ['para'],
        platformImpact: null,
        exhibits: [
          {
            id: 'meadow',
            dinosaurIds: ['para'],
            visitorPath: path,
            visitors: current,
            crowdingPercent: 40,
            satisfactionPercent: 75,
          },
        ],
      },
    };
  }

  it('reserves the first visitors for the ferry and starts additional walkers at the gate one by one', () => {
    const scene = new ParkScenery();
    const visible = () => scene.visitors.children.filter((g) => g.visible);
    scene.sync(20, 20, open(0, 0));
    for (const t of [5, 10, 15, 20]) {
      scene.sync(20, 20, open(t, t === 20 ? 1 : 0));
      expect(visible()).toHaveLength(0);
      expect(scene.crowdMarkers.visible).toBe(false);
    }
    scene.sync(20, 20, open(25, 2));
    expect(scene.harbor.crossings[0].passage[0].stage).toBe('exhibit');
    expect(visible()).toHaveLength(0);
    expect(scene.crowdMarkers.visible).toBe(true);
    scene.sync(20, 20, open(26, 24));
    expect(visible()).toHaveLength(1);
    const gate = scene.entranceFrame!.center;
    expect(visible()[0]).toMatchObject(gate);
    scene.update(450);
    expect(visible()).toHaveLength(1);
    expect(visible()[0].x).not.toBe(gate.x);
    scene.update(500);
    expect(visible()).toHaveLength(2);
    expect(visible()[1]).toMatchObject(gate);
    scene.sync(20, 20, open(30, 24));
    expect(visible().length).toBeLessThanOrEqual(3);
    scene.update(50000);
    scene.sync(20, 20, open(undefined, 24));
    expect(scene.harbor.crossings[0].voyage).toBeNull();
    expect(scene.visitors.visible).toBe(true);
  });

  it('restores occupied parks and only replays the arrival after an empty reopening', () => {
    const scene = new ParkScenery();
    scene.sync(20, 20, open(undefined, 12));
    expect(scene.visitors.children.filter((g) => g.visible)).toHaveLength(4);
    scene.sync(20, 20, { ...open(undefined, 8), isOpen: false, visitorsPerMinute: 0 });
    expect(scene.visitors.children.filter((g) => g.visible)).toHaveLength(3);
    scene.sync(20, 20, open(undefined, 8));
    expect(scene.harbor.firstVisit).toBeUndefined();
    scene.sync(20, 20, { ...open(undefined, 0), isOpen: false, visitorsPerMinute: 0 });
    scene.sync(20, 20, { ...open(0, 0), totalVisitors: 80 });
    expect(scene.harbor.firstVisit?.elapsed).toBe(0);
    expect(scene.visitors.visible).toBe(false);
    scene.update(10000);
    expect(scene.harbor.crossings[0].guests[0].visible).toBe(true);
    scene.sync(20, 20, { ...open(undefined, 0), isOpen: false, visitorsPerMinute: 0 });
    expect(scene.harbor.crossings[0].guests[0].visible).toBe(false);
    scene.sync(20, 20, open(0, 0));
    expect(scene.harbor.crossings[0].sailing).toBe(-1);
  });

  it('uses the static server count without waiting for motion when movement is disabled', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    try {
      const scene = new ParkScenery();
      scene.sync(20, 20, open(0, 0));
      expect(scene.visitors.children).toHaveLength(0);
      scene.sync(20, 20, open(25, 2));
      expect(scene.visitors.children.filter((g) => g.visible)).toHaveLength(1);
      expect(scene.harbor.crossings[0].guests.every((g) => !g.visible)).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('Manifest-based park crowds', () => {
  const path = Array.from({ length: 6 }, (_, i) => ({ x: 3, y: 15 - i }));
  const stamp = 1_800_000_000_000;
  const visit = {
    departAt: stamp,
    seat: 0,
    enteredAt: stamp + 20000,
    leavesAt: stamp + 140000,
    price: 3,
  };
  const state: ParkOperationsResponse = {
    ...closedPark,
    isOpen: true,
    visitorsPerMinute: 12,
    entrance: { ...entrance, x: 1, y: 16, width: 4, height: 4, side: 'bottom', connected: true },
    islandLayout: 'crescent-v2',
    harbor: {
      ...harbor,
      traffic: {
        at: stamp + 20000,
        voyages: [{ departAt: stamp, count: 4, ship: 0, processed: 0, intervalMs: 500 }],
        visits: [],
        waiting: 4,
        approaching: 0,
        nextTicketAt: stamp + 21000,
      },
    },
    pathTiles: path,
    admission: {
      gatePerMinute: 16,
      exhibitPerMinute: 12,
      exhibitCount: 1,
      bottlenecks: [],
      entranceResearchCompleted: false,
      exhibitedDinosaurIds: ['para'],
      platformImpact: null,
      exhibits: [
        {
          id: 'meadow',
          dinosaurIds: ['para'],
          visitorPath: path,
          visitors: 24,
          crowdingPercent: 50,
          satisfactionPercent: 70,
        },
      ],
    },
  };
  it('uses actual visits once, hides the marker until arrival and preserves the queue on disconnection', () => {
    const scene = new ParkScenery();
    scene.sync(20, 20, state);
    expect(scene.visitors.children).toHaveLength(0);
    expect(scene.crowdMarkers.children[0].visible).toBe(false);
    expect(scene.harbor.crossings[0].guests).toHaveLength(4);
    const traffic = state.harbor!.traffic!;
    const ticketed = {
      ...state,
      harbor: {
        ...harbor,
        traffic: {
          ...traffic,
          at: stamp + 21000,
          visits: [visit],
          voyages: [{ ...traffic.voyages[0], processed: 1 }],
        },
      },
    };
    scene.sync(20, 20, ticketed);
    scene.update(8000);
    expect(scene.visitors.children).toHaveLength(0);
    expect(scene.harbor.crossings[0].guests).toHaveLength(4);
    expect(scene.crowdMarkers.children[0].visible).toBe(true);
    scene.sync(20, 20, {
      ...ticketed,
      roadsAuthored: true,
      pathTiles: [],
      visitorsPerMinute: 0,
      admission: undefined,
    });
    const ferry = scene.harbor.crossings[0];
    expect(ferry.passage.filter((p) => p.stage === 'gate')).toHaveLength(3);
    expect(ferry.passage.filter((p) => p.stage === 'exhibit')).toHaveLength(1);
    scene.sync(20, 20, { ...state, harbor });
    expect(scene.visitors.children).toHaveLength(8);
    expect(scene.visitors.visible).toBe(true);
  });
  it('keeps a reduced-motion queue still and admits only the confirmed seat', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    try {
      const scene = new ParkScenery();
      scene.sync(20, 20, state);
      const [ferry] = scene.harbor.crossings;
      const locations = ferry.guests.map((g) => [g.x, g.y]);
      scene.update(35000);
      expect(ferry.guests.map((g) => [g.x, g.y])).toEqual(locations);
      scene.sync(20, 20, {
        ...state,
        harbor: {
          ...harbor,
          traffic: { ...state.harbor!.traffic!, at: stamp + 40000, visits: [visit] },
        },
      });
      expect(ferry.guests).toHaveLength(4);
      expect(ferry.passage.filter((p) => p.stage === 'exhibit')).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
