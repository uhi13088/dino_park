import { Container } from 'pixi.js';
import { Frustum, Group, InstancedMesh, Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { ParkOperationsResponse } from '@dino-park/shared';
import { ClayGuests, getDeckRoute, isStarterDeck } from './ClayGuests';
import { toClay } from './ClaySpace';
import { gridToScreen } from './IsometricGrid';
import { getHarborGateTrail, getParkEntranceFrame } from './ParkExterior';
import { createParkVisitor, ParkHarbor } from './ParkHarbor';
import { projectHarborTrail } from './ParkHarborRoute';

const bay: Parameters<typeof getDeckRoute>[0] = {
  layout: {
    pier: [
      [7.925, 19.642],
      [6.084, 24.552],
    ],
  },
  tracks: [
    [7.925, 19.642],
    [6.91, 16],
    [3.15, 12.38],
    [1, 8],
  ],
};
const schedule: NonNullable<ParkOperationsResponse['harbor']> = {
  level: 1,
  shipSize: 'small',
  shipCount: 1,
  seatsPerShip: 108,
  roundTripSeconds: 180,
  visitorsPerMinute: 36,
  upgrade: null,
};
function setup(x = 1, legacy = false) {
  const entranceFrame = getParkEntranceFrame(20, 20, {
    x,
    y: 16,
    width: 4,
    height: 4,
    onBoundary: true,
    side: 'bottom',
  })!;
  const clayTrail = getHarborGateTrail(20, 20, entranceFrame, null, 'crescent-v2');
  const path = projectHarborTrail(
    legacy ? getHarborGateTrail(20, 20, entranceFrame, null, 'legacy') : clayTrail,
  );
  const inside = gridToScreen(x + 2, 10);
  const route = {
    arrival: [...path].reverse().concat(inside),
    departure: [inside, ...path],
    gate: { index: path.length - 1, lanes: 1, spanAxis: { x: 32, y: -16 } },
  };
  const scenery = {
    harbor: new ParkHarbor({}, new Container(), false),
    visitors: new Container(),
    clayTrail,
    entranceFrame,
  };
  const boat = new Group();
  const guests = new ClayGuests(boat, bay);
  const people = guests.group.children.find(
    (mesh): mesh is InstancedMesh => mesh instanceof InstancedMesh,
  )!;
  const view = new Frustum();
  for (const plane of view.planes) plane.constant = 100;
  let time = 0;
  function tick(ms: number) {
    scenery.harbor.update(ms);
    time += ms / 1000;
    guests.update(scenery, time, view);
    const pose = new Matrix4();
    people.getMatrixAt(0, pose);
    return new Vector3().setFromMatrixPosition(pose);
  }
  return { scenery, boat, people, guests, route, tick };
}

describe('Wildwood live guests', () => {
  it.each([
    { x: 1, legacy: false },
    { x: 11, legacy: false },
    { x: 11, legacy: true },
  ])(
    'follows the pier to the active gate at tile $x, then the actual visitor path (legacy $legacy)',
    ({ x, legacy }) => {
      const { scenery, boat, people, guests, route, tick } = setup(x, legacy);
      expect(isStarterDeck(scenery.entranceFrame)).toBe(x === 1);
      const path = getDeckRoute(bay, scenery.entranceFrame, scenery.clayTrail);
      expect(path[0].x).toBeCloseTo(bay.layout.pier[0][0]);
      const gate = toClay(scenery.entranceFrame.center.x, scenery.entranceFrame.center.y);
      expect(path.at(-1)?.x).toBeCloseTo(gate.x);
      expect(path.at(-1)?.z).toBeCloseTo(gate.z);
      scenery.harbor.sync(schedule, true, false, [route], 12, legacy ? 'legacy' : 'crescent-v2');
      tick(0);
      expect(people.visible).toBe(false);
      const dock = tick(7200);
      expect(boat.position.z).toBeCloseTo(25.927);
      expect(dock.z).toBeCloseTo(25, 0);
      const inbound = tick(2600);
      expect(inbound.z).toBeLessThan(dock.z);
      expect(inbound.z).toBeGreaterThan(gate.z);
      const [ferry] = scenery.harbor.crossings;
      let reachedDisplay = false;
      let walkedBack = false;
      let passedGate = false;
      for (let i = 0; i < 400; i++) {
        const pose = tick(250);
        if (!ferry.guests[0].visible) break;
        const passage = ferry.passage[0];
        if (passage.progress >= 0) {
          if (Math.hypot(pose.x - gate.x, pose.z - gate.z) < 0.6) passedGate = true;
          if (reachedDisplay && pose.z > 23) walkedBack = true;
        } else {
          const pos = toClay(ferry.guests[0].x, ferry.guests[0].y);
          expect(pose.x).toBeCloseTo(pos.x);
          expect(pose.z).toBeCloseTo(pos.z);
          if (pose.z < gate.z - 3) reachedDisplay = true;
        }
      }
      expect(passedGate).toBe(true);
      expect(reachedDisplay).toBe(true);
      expect(walkedBack).toBe(true);
      tick(18000);
      expect(boat.visible).toBe(false);
      expect(people.visible).toBe(false);
      guests.dispose();
    },
  );

  it('has no demo crowds, respects live fleet upgrades and positions regular park visitors', () => {
    const { scenery, boat, people, guests, route, tick } = setup();
    tick(10000);
    expect(boat.visible).toBe(false);
    expect(people.visible).toBe(false);
    scenery.harbor.sync(
      { ...schedule, level: 3, shipCount: 2, shipSize: 'large' },
      false,
      false,
      [route],
      12,
      'crescent-v2',
    );
    const walker = scenery.visitors.addChild(createParkVisitor(0));
    walker.position.set(320, 160);
    const visitor = tick(500);
    expect(boat.visible).toBe(true);
    expect(boat.scale.x).toBeGreaterThan(1);
    expect(guests.group.children.filter((c) => c instanceof Group && c.visible)).toHaveLength(2);
    expect(visitor.x).toBeCloseTo(toClay(320, 160).x);
    expect(visitor.z).toBeCloseTo(toClay(320, 160).z);
    walker.visible = false;
    tick(500);
    expect(people.visible).toBe(false);
    guests.dispose();
  });
});
