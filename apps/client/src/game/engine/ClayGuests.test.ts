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

describe('Opening trip on the live 3D canvas', () => {
  it.each([false, true])(
    'uses the server trip clock through polling and reload (legacy %s)',
    (legacy) => {
      const { scenery, guests, route, tick } = setup(1, legacy);
      const sync = (openingElapsedSeconds: number) =>
        scenery.harbor.sync(
          { ...schedule, openingElapsedSeconds },
          true,
          false,
          [route],
          12,
          legacy ? 'legacy' : 'crescent-v2',
        );
      sync(0);
      tick(6500);
      expect(guests.frame).toMatchObject({
        ships: 1,
        landed: 0,
        gate: 0,
        inside: 0,
        exhibit: 0,
        regular: 0,
      });
      sync(5); // a delayed heartbeat must not restart the voyage
      tick(1000);
      expect(guests.frame).toMatchObject({ landed: 1, inside: 0 });
      sync(15);
      const queued = tick(0);
      expect(guests.frame).toMatchObject({ gate: 1, inside: 0 });
      const reload = setup(1, legacy);
      reload.scenery.harbor.sync(
        { ...schedule, openingElapsedSeconds: 15 },
        true,
        false,
        [reload.route],
        12,
        legacy ? 'legacy' : 'crescent-v2',
      );
      const restored = reload.tick(0);
      expect(restored.x).toBeCloseTo(queued.x);
      expect(restored.z).toBeCloseTo(queued.z);
      expect(reload.guests.frame).toEqual(guests.frame);
      tick(4900);
      expect(guests.frame).toMatchObject({ gate: 3, inside: 0, exhibit: 0 });
      tick(200);
      expect(guests.frame).toMatchObject({ gate: 2, inside: 1, exhibit: 0 });
      sync(25);
      tick(100);
      expect(guests.frame).toMatchObject({ gate: 1, inside: 1, exhibit: 1 });
      sync(55);
      tick(0);
      expect(guests.frame.landed).toBe(0);
      guests.dispose();
      reload.guests.dispose();
    },
  );

  it('keeps a fractional-rate opening finite and shows one representative', () => {
    const { scenery, guests, route, tick } = setup();
    scenery.harbor.sync(
      { ...schedule, openingElapsedSeconds: 0 },
      true,
      false,
      [route],
      0.1,
      'crescent-v2',
    );
    tick(20010);
    expect(guests.frame).toMatchObject({ gate: 0, inside: 1 });
    tick(5000);
    expect(guests.frame.exhibit).toBe(1);
    tick(50000);
    expect(guests.frame.ships).toBe(0);
    guests.dispose();
  });
});

describe('Server passenger manifests on both map projections', () => {
  const departure = 1_800_000_000_000;
  const voyage = { departAt: departure, ship: 0, count: 6, processed: 0, intervalMs: 500 };
  const visit = {
    departAt: departure,
    seat: 0,
    enteredAt: departure + 20000,
    leavesAt: departure + 140000,
    price: 3,
  };
  const packet = (age: number, processed = 0) => ({
    ...schedule,
    traffic: {
      at: departure + age,
      voyages: [{ ...voyage, processed }],
      visits: processed ? [visit] : [],
      waiting: 6 - processed,
      approaching: 0,
      nextTicketAt: departure + 20000,
    },
  });
  it.each([false, true])('never extrapolates a ticket from a local timer (legacy %s)', (legacy) => {
    const { scenery, guests, route, tick } = setup(1, legacy);
    const sync = (age: number, processed = 0) =>
      scenery.harbor.sync(
        packet(age, processed),
        true,
        false,
        [route],
        12,
        legacy ? 'legacy' : 'crescent-v2',
      );
    sync(0);
    tick(7000);
    expect(guests.frame).toMatchObject({ ships: 1, landed: 0, inside: 0 });
    tick(1200);
    expect(guests.frame.landed).toBe(3);
    tick(22800);
    const ferry = scenery.harbor.crossings[0];
    expect(guests.frame).toMatchObject({ landed: 0, gate: 6, inside: 0, exhibit: 0, regular: 0 });
    expect(ferry.guests.filter((g) => g.visible)).toHaveLength(6);
    expect(ferry.passage.every((p) => p.progress > 0 && p.progress < 1)).toBe(true);
    const first = ferry.guests[0];
    const queued = { x: first.x, y: first.y };
    sync(31000, 1);
    tick(0);
    expect(ferry.guests).toContain(first);
    expect(first).toMatchObject(queued);
    expect(guests.frame.gate).toBe(6);
    tick(550);
    expect(guests.frame).toMatchObject({ gate: 5, inside: 1, exhibit: 0, regular: 0 });
    sync(30000); // stale response cannot put the same rider back into the queue
    tick(4600);
    expect(guests.frame).toMatchObject({ gate: 5, inside: 0, exhibit: 1 });
    sync(141000, 1);
    tick(0);
    expect(guests.frame).toMatchObject({ returning: 1, gate: 5, inside: 0 });
    tick(15000);
    expect(guests.frame).toMatchObject({ returning: 0, gate: 5 });
    guests.dispose();
  });
  it('does not drop passengers from a two-ship backlog over the old instance limit', () => {
    const { scenery, guests, route, tick } = setup();
    const manifest = packet(125000);
    const full = { ...voyage, count: 144, intervalMs: 100 };
    manifest.traffic.voyages = [full, { ...full, ship: 1, departAt: departure + 90000 }];
    scenery.harbor.sync(
      { ...manifest, shipCount: 2, shipSize: 'large', level: 3 },
      true,
      false,
      [{ ...route, gate: { ...route.gate, lanes: 5 } }],
      36,
      'crescent-v2',
    );
    tick(0);
    expect(guests.frame).toMatchObject({ gate: 288, inside: 0, exhibit: 0, regular: 0 });
    const all = scenery.harbor.crossings.flatMap((f) => f.guests);
    expect(new Set(all.map((g) => g.x.toFixed(2) + ',' + g.y.toFixed(2))).size).toBe(288);
    guests.dispose();
  });
  it('restores already admitted guests without an active voyage', () => {
    const { scenery, guests, route, tick } = setup();
    const manifest = packet(35000, 1);
    manifest.traffic.voyages = [];
    manifest.traffic.visits[0] = { ...visit, departAt: 0 };
    scenery.harbor.sync(manifest, false, true, [route], 0, 'crescent-v2');
    tick(0);
    expect(guests.frame).toMatchObject({ gate: 0, exhibit: 1, regular: 0 });
    guests.dispose();
  });
});
