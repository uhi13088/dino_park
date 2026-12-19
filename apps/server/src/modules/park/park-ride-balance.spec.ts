import { PARK_DINOSAUR_RIDES } from '@dino-park/shared';
import { support } from '../great-figure/figure-support';
import { AT, building, busyHarborWorld, dinosaur } from './park-admission.fixtures';
import { admissionDiagnosis, admissionSnapshot } from './park-admission.logic';
import { setup } from './park-operations.fixtures';
import { journal } from './park-outcomes';
import { TrafficLedger, readTraffic } from './policy-traffic-ledger';
import { ParkRideSettlement } from './park-ride-settlement';

const crew = ['gf-018', 'gf-022', 'gf-047', 'gf-050'].map((figureId) => ({
  figureId,
  level: 10,
  assignedBuildingId: figureId === 'gf-018' ? 'gate' : figureId === 'gf-050' ? 'office' : null,
}));

function ridePark(staff: boolean, offline: boolean, lowDemand = false) {
  const s = setup();
  Object.assign(s.tx.greatFigureActivity, { findMany: async () => [] });
  Object.assign(s.park, busyHarborWorld(), {
    level: 50,
    leaderId: 'mateo',
    harborService: { targetLevel: 3, completesAt: AT },
    user: { greatFigures: staff ? crew : [] },
  });
  s.park.buildings.push(building('office', 'operation-admin-office', 1, 14));
  if (lowDemand) for (const d of s.park.dinosaurs) d.competitiveStats = null;
  if (offline) s.park.onlineUntil = new Date(AT);

  const snap = admissionSnapshot(s.park, AT);
  const id = 'station';
  s.park.buildings.push(building(id, PARK_DINOSAUR_RIDES.buildingTypeId, 14, 14));
  s.park.rideVenues.push({
    id,
    parkId: s.park.id,
    buildingId: id,
    dinosaurId: s.park.dinosaurs[0].id,
    speciesId: 'parasaurolophus',
    enabled: true,
    offlineThirds: 0,
    totalRiders: 0,
    totalGold: 0,
    nextAvailableAt: null,
    pendingReadyAt: null,
    pendingDinosaurId: null,
    pendingPrice: null,
    waitingDinosaurId: null,
    waitingUntil: null,
    createdAt: new Date(AT),
    updatedAt: new Date(AT),
  });
  return { ...s, snap };
}

// Replay each admission from the real park queue at its exact timestamp. Price-only
// counterfactuals are upper bounds, without constructing or funding five hybrid venues.
async function observations(staff: boolean, offline: boolean, lowDemand = false) {
  const s = ridePark(staff, offline, lowDemand);
  const snap = s.snap;
  const offers = jest.spyOn(ParkRideSettlement.prototype, 'offerToPaidVisitor');
  try {
    const result = await s.settle(3600);
    const calls = offers.mock.calls.slice();
    return { calls, result, snap };
  } finally {
    offers.mockRestore();
  }
}

function replay(
  calls: Parameters<ParkRideSettlement['offerToPaidVisitor']>[],
  prices: number[],
  offline: boolean,
) {
  const venues = prices.map((_, i) => ({
    id: String(i),
    speciesId: 'species-' + i,
    dinosaurId: 'dino-' + i,
    nextAvailableAt: null,
    pendingDinosaurId: null,
    pendingReadyAt: null,
    pendingPrice: null,
  }));
  const rides = new ParkRideSettlement(venues, offline ? AT : Infinity);
  rides.setOperatingVenuePrices(new Map(venues.map((v, i) => [v.id, prices[i]])));
  let net = 0;
  const checkout = (at: number) => {
    while (rides.nextCheckoutAt() <= at) net += rides.checkout(rides.nextCheckoutAt(), Infinity);
  };
  for (const args of calls) {
    checkout(args[1]);
    rides.offerToPaidVisitor(...args);
  }
  checkout(AT + 3600000);
  return [rides.paid.length, net];
}

it('shares real paid demand across all venues, even with the strongest demand boost', async () => {
  const boost = support(crew, 'demand').percent;
  expect(boost).toBe(20);
  const table = [];
  for (const [offline, lowDemand] of [
    [false, false],
    [true, false],
    [false, true],
  ]) {
    for (const staff of [false, true]) {
      const { calls, result, snap } = await observations(staff, offline, lowDemand);
      const byCapacity = [1, 2, 3, 4, 5].map((n) => replay(calls, Array(n).fill(30), offline));
      const byTier = [10, 15, 20, 25, 30].map((p) => replay(calls, [p], offline));
      const mixed = replay(calls, [10, 15, 20, 25, 30], offline);
      expect(byTier[0][1]).toBe(result.rideGold);
      expect(byTier[0][1]).toBeGreaterThan(0);
      for (const [i, [riders, net]] of byCapacity.entries()) {
        expect(riders).toBeLessThanOrEqual(
          Math.min(Math.floor(result.visitors / 20), 60 * (i + 1)),
        );
        expect(net).toBeLessThanOrEqual((riders * 13) / (offline ? 3 : 1));
      }
      table.push({
        boost: staff ? boost : 0,
        offline,
        lowDemand,
        vpm: snap.visitorsPerMinute,
        admitted: result.visitors,
        gate: result.gross,
        byCapacity,
        byTier,
        mixed,
      });
    }
  }
  if (process.env.RIDE_REPORT) process.stdout.write(JSON.stringify(table) + '\n');
});

// Recreate the walking paths from the five-exhibit playtest, without a saved account.
// Near the gate two routes fit the visit, at the far site none can return in time.
function fiveExhibits(active: number[], offline: boolean, far = false, manual: string[] = []) {
  const s = ridePark(false, offline);
  s.currency.gold = 500;
  const path = [
    [3, 15],
    [4, 15],
    [3, 14],
    [4, 13],
    [5, 12],
    [6, 11],
    [6, 10],
    [7, 10],
    [6, 9],
    [6, 8],
    [6, 7],
    [7, 7],
    [8, 7],
    [8, 6],
    [8, 5],
    [8, 4],
    [8, 3],
  ];
  Object.assign(s.park, {
    growthJournal: { ...journal(null), policy: { active, manual } },
    technologyResearch: [{ technologyId: 'ops-flow', completesAt: new Date(AT) }],
    roadLayout: path.map(([x, y]) => ({ x, y })),
    buildings: [
      { ...building('gate', 'operation-entrance-gate', 1, 16), level: 5 },
      building('A', 'habitat-grassland', 8, 8),
      building('B', 'visitor-viewing-platform', 7, 9),
      { ...building('security', 'operation-security-center', 14, 13), level: 5 },
      building('C', 'habitat-marine-aquarium', 7, 11),
      building('H', 'habitat-hybrid-zone', 0, 12),
      building('K', 'habitat-grassland', 5, 1),
      building('N', 'habitat-grassland', 5, 4),
      building('station', PARK_DINOSAUR_RIDES.buildingTypeId, far ? 4 : 5, far ? 7 : 14),
    ],
    dinosaurs: [
      dinosaur(s.park.dinosaurs[0].id),
      { ...dinosaur('igua', 'iguanodon'), positionX: 10 },
      { ...dinosaur('sea', 'ichthyosaurus'), positionX: 8, positionY: 12 },
      { ...dinosaur('hybrid', 'stegoceratops'), positionX: 1, positionY: 13 },
      { ...dinosaur('stego', 'stegosaurus'), positionX: 6, positionY: 2 },
      { ...dinosaur('trike', 'triceratops'), positionX: 6, positionY: 5 },
    ],
  });
  return s;
}

it.each([true, false])(
  'routes existing requests on the 110-second park tour (offline %s)',
  async (offline) => {
    const s = fiveExhibits([38], offline);
    const snap = admissionSnapshot(s.park, AT);
    expect(snap.visitSeconds).toBe(110);
    expect(snap.exhibits.size).toBe(5);
    const result = await s.settle(3600);
    const { rideBookings, rideRequests } = readTraffic(s.park.harborService);
    const paid = s.park.rideVenues[0].totalRiders;
    expect(rideRequests).toBe(Math.floor(result.visitors / 20));
    expect(rideBookings).toBeLessThanOrEqual(rideRequests);
    expect(paid).toBeLessThanOrEqual(60);
    expect(result.rideGold).toBe(paid * (offline ? 2 : 6));
    if (offline) expect(paid).toBe(rideRequests);
    else expect(paid).toBeGreaterThan(47); // Before routing, 47 of 170 requests finished.
    const split = fiveExhibits([38], offline);
    for (const at of [121, 685, 1632, 3600]) await split.settle(at);
    expect(split.park.rideVenues).toEqual(s.park.rideVenues);
    expect(split.park.totalVisitors).toBe(result.visitors);
  },
);

it('does not sell a ride past the return deadline or at a manually assigned venue', async () => {
  const far = fiveExhibits([38], true, true);
  const manual = fiveExhibits([38], true, false, ['station']);
  for (const s of [far, manual]) {
    const result = await s.settle(3600);
    const info = readTraffic(s.park.harborService);
    expect(result.visitors).toBeGreaterThan(200);
    expect(info.rideRequests).toBe(s === far ? Math.floor(result.visitors / 20) : 0);
    expect(info.rideBookings).toBe(0);
    expect(result.rideGold).toBe(0);
  }
});

it('respects protected first stops, manual targets, trials and rest before diverting a ticket', () => {
  const s = fiveExhibits([38], false);
  const snap = admissionSnapshot(s.park, AT);
  const rows = admissionDiagnosis(snap, undefined, AT).exhibits;
  function route(active: number[], target?: string) {
    const traffic = new TrafficLedger(null, { policy: { active, target } }, Infinity);
    traffic.configure(s.park, snap, rows, new Set(snap.exhibits.keys()), AT);
    const rides = new ParkRideSettlement(s.park.rideVenues);
    rides.setOperatingVenuePrices(new Map([['station', 10]]));
    traffic.rideSchedule = rides;
    const offer = (ticket: number, manual = false) =>
      traffic.offer(ticket, AT, 110, 'A', 'A', manual, { online: true, price: 3 });
    return { traffic, rides, offer };
  }
  const original = route([38]);
  expect(original.offer(20).id).toBe('A');
  const pinned = route([12, 38], 'parasaurolophus');
  pinned.offer(1);
  expect(pinned.offer(20).id).toBe('A');
  const booked = route([38]);
  booked.offer(1);
  expect(booked.offer(20, true).id).toBe('A');
  booked.rides.observation.add('station');
  expect(booked.offer(40).id).toBe('A');
  booked.rides.observation.clear();
  booked.rides.trials = [
    {
      building: 'station',
      dinosaur: s.park.dinosaurs[0].id,
      at: AT + 30_000,
      finish: AT + 60_000,
      restUntil: AT + 90_000,
    },
  ];
  expect(booked.offer(60).id).toBe('A');
  booked.rides.trials = [];
  const g = booked.offer(80);
  expect(g.id).toBe('H');
  expect(g.option).toBe(38);
  expect(booked.rides.hasPendingRide()).toBe(false);
  booked.traffic.followRide(g, booked.rides);
  expect(booked.traffic.data.rideBookings).toBe(1);
  expect(booked.rides.hasPendingRide()).toBe(true);
  expect(booked.offer(100).id).toBe('A');
});
