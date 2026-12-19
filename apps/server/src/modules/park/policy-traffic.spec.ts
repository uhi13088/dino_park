import {
  ICE_CREAM_STALL_ID,
  PARK_DINOSAUR_RIDES,
  PARK_RESORT,
  PARK_SHUTTLE,
} from '@dino-park/shared';
import { AT, building, busyHarborWorld, dinosaur } from './park-admission.fixtures';
import { admissionSnapshot, admissionDiagnosis } from './park-admission.logic';
import { MARINE_OBSERVATION_FLAG } from '../story/story-scene-gates';
import { setup } from './park-operations.fixtures';
import { journal } from './park-outcomes';
import { trafficPolicies } from './policy-traffic';
import { step, type Course } from './policy-traffic-course';
import { TrafficLedger, readTraffic, totalVisits } from './policy-traffic-ledger';
import { firstChoice, newWindow, resetExpired } from './policy-traffic-windows';
import type { PolicyContext, PolicyPlan } from './policy-types';

function parkWithPolicy(plan: PolicyPlan) {
  const s = setup();
  s.park.level = 20;
  s.park.buildings.push(building('near', 'habitat-grassland', 14, 11));
  s.park.dinosaurs.push({ ...dinosaur('trike', 'triceratops'), positionX: 15, positionY: 12 });
  s.currency.gold = 1000;
  Object.assign(s.park, { growthJournal: { ...journal(null), policy: plan } });
  return {
    ...s,
    data: () => readTraffic(s.park.harborService),
    readings: (seconds: number) =>
      trafficPolicies({
        park: s.park,
        now: AT + seconds * 1000,
        gold: s.currency.gold,
        ...plan,
      } as unknown as PolicyContext),
  };
}

describe('paid admission policies', () => {
  test('본점 두 전시에 각각 처음 도착할 때 05, 걸어서 30명이 도착할 때 06을 받는다', async () => {
    const s = parkWithPolicy({ active: [] });
    const traffic = new TrafficLedger(null, s.park.growthJournal, Infinity);
    const snap = admissionSnapshot(s.park, AT);
    traffic.configure(
      s.park,
      snap,
      admissionDiagnosis(snap, undefined, AT).exhibits,
      new Set(['grass', 'near']),
      AT,
    );
    Object.assign(s.park, { harborService: { traffic: traffic.data } });
    const visit = (n: number, id: string) =>
      traffic.offer(n, AT + (n - 1) * 120000, 120, id, id, false, { price: 3, online: true });
    for (let i = 1; i <= 29; i++) visit(i, 'grass');
    const last = visit(30, 'near');
    expect(s.data().walks).toBe(29);
    const before = (await s.readings(29 * 120)).earned;
    expect(before).not.toContain(5);
    expect(before).not.toContain(6);
    traffic.advance(last.at);
    expect(s.data().walks).toBe(30);
    expect(s.data().arrivalsByExhibit).toEqual({ grass: 29, near: 1 });
    expect((await s.readings((last.at - AT) / 1000)).earned).toEqual(
      expect.arrayContaining([5, 6]),
    );
  });

  test('셔틀과 지점 방문은 본점 도보 횟수에 더하지 않고 두 카드의 문턱을 따로 센다', async () => {
    const s = parkWithPolicy({ active: [] });
    const branch = {
      gate: { x: 2, y: 2 },
      guests: [],
      parcelIds: ['branch'],
      road: { tiles: [] },
      traffic: { ...readTraffic(null), walks: 100, arrivalsByExhibit: { a: 50, b: 50 } },
    };
    const traffic = {
      ...readTraffic(null),
      walks: 29,
      boardings: 30,
      arrivalsByExhibit: { grass: 59, near: 0 },
    };
    Object.assign(s.park, { harborService: { traffic, branch } });
    const first = (await s.readings(0)).earned;
    expect(first).not.toContain(5);
    expect(first).not.toContain(6);
    traffic.arrivalsByExhibit = { grass: 58, near: 1 };
    const split = (await s.readings(0)).earned;
    expect(split).toContain(5);
    expect(split).not.toContain(6);
    traffic.arrivalsByExhibit = { grass: 60, near: 0 };
    traffic.walks = 30;
    const walking = (await s.readings(0)).earned;
    expect(walking).toContain(6);
    expect(walking).not.toContain(5);
  });

  test('actual gate tickets take time to reach a visible animal, even on a Lv.1 park', async () => {
    const s = parkWithPolicy({ active: [5] });
    s.park.level = 1;
    await s.settle(5);
    expect(s.park.totalVisitors).toBeGreaterThan(0);
    expect(totalVisits(s.data())).toBe(0);
    const due = s.data().current[0].at - AT;
    await s.settle(due / 1000);
    expect(totalVisits(s.data())).toBe(1);
    expect(s.data().sightings).toEqual({});
    await s.settle(due / 1000 + 3);
    expect(Object.values(s.data().sightings)).toEqual([1]);
  });

  test('shortest, popular and ten-ticket directions leave the same gate receipts', async () => {
    const quick = parkWithPolicy({ active: [5] });
    const star = parkWithPolicy({ active: [12], target: 'parasaurolophus' });
    const ten = parkWithPolicy({
      active: [12],
      target: 'parasaurolophus',
      once: 5,
      throughTicket: 10,
    });
    for (const s of [quick, star, ten]) await s.settle(600);
    const a = quick.data(),
      b = star.data(),
      c = ten.data();
    expect(quick.park.totalAdmissionGold).toBe(star.park.totalAdmissionGold);
    expect(star.park.totalAdmissionGold).toBe(ten.park.totalAdmissionGold);
    const mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length;
    expect(mean(a.first)).toBeLessThan(mean(b.first));
    expect(a.arrivalsByExhibit.grass).toBeGreaterThan(0);
    expect(b.arrivalsByExhibit.near).toBeGreaterThan(0);
    expect(a.arrivalsByExhibit.near).toBeGreaterThan(30);
    expect(b.arrivalsByExhibit.grass).toBeGreaterThan(30);
    expect(c.arrivalsByExhibit.near).toBeGreaterThan(b.arrivalsByExhibit.near);
    expect(c.arrivalsByExhibit.near).toBeLessThanOrEqual(b.arrivalsByExhibit.near + 10);
    expect(c.arrivalsByExhibit.grass).toBeGreaterThan(30);
    expect(c.voyages.reduce((sum, v) => sum + v.gate, 0)).toBe(ten.park.totalAdmissionGold);
    const reply = await quick.readings(600);
    expect(reply.rows.map((r) => r.id)).toEqual([5, 6, 12, 13, 18, 19, 24, 25, 36, 38, 39, 44, 47]);
    expect(reply.rows.find((r) => r.id === 47)?.status).toBe('done');
  });

  test('split online and offline settlement carries reservations once and pays real room checkouts', async () => {
    const joined = parkWithPolicy({ active: [39, 44] });
    const split = parkWithPolicy({ active: [39, 44] });
    for (const s of [joined, split]) {
      s.park.buildings.pop();
      s.park.dinosaurs.pop();
      s.park.buildings.push(building('lodge', PARK_RESORT.buildingTypeId, 15, 10));
      s.park.harborService = { targetLevel: 3, completesAt: AT };
      s.park.onlineUntil = new Date(AT + 700000);
    }
    const end = 1200 + PARK_RESORT.staySeconds;
    await joined.settle(end);
    for (const second of [11, 50, 104, 210, 360, 470, end]) {
      await split.settle(second);
      split.park.harborService = JSON.parse(JSON.stringify(split.park.harborService));
    }
    const a = joined.data(),
      b = split.data();
    expect(a.online.arrived).toBeGreaterThan(0);
    expect(a.offline.arrived).toBeGreaterThan(0);
    expect(a.overnight).toBeGreaterThan(0);
    expect(a.checkedIn).toBeGreaterThan(0);
    expect(a.voyages.some((v) => v.resort > 0)).toBe(true);
    expect(a.viewing).toEqual(b.viewing);
    expect(a.voyages).toEqual(b.voyages);
    expect(a.online).toEqual(b.online);
    expect(a.offline).toEqual(b.offline);
    expect(a.sightings).toEqual(b.sightings);
    expect(joined.currency).toEqual(split.currency);
  });
  test('a Lv.50 twelve-exhibit hour keeps only occupied tickets and recent departures', async () => {
    const s = parkWithPolicy({ active: [13, 24, 44] });
    Object.assign(s.park, busyHarborWorld(), {
      level: 50,
      leaderId: 'sora',
      harborService: { targetLevel: 3, completesAt: AT },
    });
    await s.settle(3600);
    const a = s.data();
    expect(s.park.totalAdmissionGold).toBe(3 * s.park.totalVisitors);
    expect(a.online.tickets).toBe(s.park.totalVisitors);
    expect(a.online.tickets).toBe(a.online.settled + a.current.length);
    expect(a.current.length).toBeLessThanOrEqual(
      admissionSnapshot(s.park, AT + 3600000).occupancyCapacity,
    );
    expect(a.online).toMatchObject({ tickets: 3720, settled: 3596, arrived: 3596, missed: 0 });
    expect(a.current).toHaveLength(124);
    expect(a.first).toHaveLength(100);
    expect(a.voyages.length).toBeLessThanOrEqual(24);
    expect((await s.readings(3600)).earned).toContain(38);
    expect(a.featured).toBe(0);
  });
});

test('first choices use two independent windows and reserve only the 85% shortfall', () => {
  const sample = newWindow(0);
  const run = (hits: number) => {
    for (let i = 0; i < 100; i++) firstChoice(sample, 1000, 0.3, true, 0.3, i < hits, false, true);
  };
  run(8);
  expect(sample.status).toBe('low');
  run(8);
  expect(sample.status).toBe('direct');
  expect(sample.quota).toBe(18);
  run(26);
  expect(sample.status).toBe('recovered');
  expect(sample.quota).toBe(0);
  run(8);
  run(8);
  run(8);
  run(8);
  expect(sample.status).toBe('stop');
  resetExpired(sample, 7 * 86400000 + 1000);
  expect(sample.last).toBeUndefined();
  for (const count of [2, 20, 200]) {
    const w = newWindow(0);
    for (let i = 0; i < 20 * count + 100; i++)
      firstChoice(w, i, 1 / count, true, 1 / count, i % count === 0, false, true);
    expect(w.quota).toBe(0);
    expect(w.status).toBe('normal');
  }
});

test('a waiting seat, last seat, 10 second grace and 30 second walking slack use the same clock', () => {
  const c = {
    walk: 40000,
    shuttle: { run: 20000, interval: 20000, busPreferred: false },
  } as Course;
  expect(step(c, 10000, 80000, [25], () => 0)).toEqual({ at: 40000, bus: 20000 });
  expect(step(c, 10000, 80000, [25], () => PARK_SHUTTLE.seats)).toEqual({ at: 50000 });
  expect(step(c, 10000, 80000, [6], () => 0)).toEqual({ at: 50000 });
  expect(step(c, 10000, 79999, [6], () => 0)).toEqual({ at: 40000, bus: 20000 });
});

test('eligibility is invalidated if an exhibit closes while the ticket is on the way', () => {
  const { park } = parkWithPolicy({ active: [5] });
  const traffic = new TrafficLedger(null, park.growthJournal, Infinity);
  const snap = admissionSnapshot(park, AT);
  const rows = admissionDiagnosis(snap, undefined, AT).exhibits;
  traffic.configure(park, snap, rows, new Set(['grass', 'near']), AT);
  const g = traffic.offer(1, AT, 120, 'grass', 'grass', false, { price: 3, online: true });
  expect(g.id).toBe('grass');
  traffic.configure(park, snap, rows, new Set(['near']), AT + 10);
  traffic.advance(AT + 120000);
  expect(traffic.data.online.missed).toBe(1);
  expect(totalVisits(traffic.data)).toBe(0);
  expect(traffic.data.sightings).toEqual({});
});

test('a live snack visit follows the first stop and assigns one supply cost to the same voyage', async () => {
  const s = parkWithPolicy({ active: [24] });
  s.park.buildings.pop();
  s.park.dinosaurs.pop();
  s.park.buildings.push(building('stall', ICE_CREAM_STALL_ID, 12, 12));
  await s.settle(26);
  expect(s.data().snackServed).toBe(0);
  await s.settle(420);
  const d = s.data();
  expect(d.snackServed).toBeGreaterThan(0);
  expect(d.voyages.reduce((n, v) => n + v.shop, 0)).toBe(d.snackServed);
  expect(s.park.iceCreamService).toMatchObject({ served: d.snackServed });
});

test('the same Mateo demand is booked after viewing and settled only at the ride finish', async () => {
  const s = parkWithPolicy({ active: [38] });
  s.park.buildings.pop();
  s.park.dinosaurs.pop();
  s.park.leaderId = 'mateo';
  s.park.buildings.push(building('station', PARK_DINOSAUR_RIDES.buildingTypeId, 14, 14));
  s.park.rideVenues.push({
    id: 'ride',
    parkId: 'park',
    buildingId: 'station',
    dinosaurId: 'para',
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
  await s.settle(100);
  expect(s.data().rideRequests).toBe(1);
  const g = s.data().current.find((g) => g.ticket === 20)!;
  const finish = s.data().rides[0]?.due;
  expect(finish).toBeGreaterThan(g.leave + 30000);
  expect(finish).toBeLessThanOrEqual(g.end);
  await s.settle((finish - AT) / 1000 - 1);
  expect(s.park.rideVenues[0].totalRiders).toBe(0);
  await s.settle((finish - AT) / 1000);
  expect(s.park.rideVenues[0].totalRiders).toBe(1);
  expect(s.data().voyages.find((v) => v.departure === g.departAt)?.ride).toBe(6);
});

test('a documented parent and child can complete two exhibits on one ticket', async () => {
  const s = parkWithPolicy({ active: [36] });
  s.park.dinosaurs[0].speciesId = 'stegoceratops';
  s.park.buildings[0].typeId = 'habitat-hybrid-zone';
  await s.settle(600);
  expect(s.data().pairs).toBeGreaterThan(0);
  expect(s.data().paired).toBeGreaterThan(0);
  expect(s.data().paired).toBeLessThanOrEqual(s.data().pairs);
});

test.each([5, 12])(
  'policy %d keeps a first paid marine visit even when the vault fills before arrival',
  async (policy) => {
    const s = parkWithPolicy({ active: [policy], target: 'parasaurolophus' });
    s.park.buildings.pop();
    s.park.dinosaurs.pop();
    s.park.buildings.push(
      building('aquarium', 'habitat-marine-aquarium', 3, 7),
      building('security', 'operation-security-center', 3, 3),
    );
    s.park.dinosaurs.push({ ...dinosaur('aquatic', 'plesiosaurus'), positionX: 4, positionY: 8 });
    s.park.technologyResearch = [
      { technologyId: 'care-marine', level: 1, completesAt: new Date(AT) },
    ];
    s.currency.gold = 24976;
    await s.settle(45);
    expect(s.currency.gold).toBe(25000);
    expect(s.storyFlags.has(MARINE_OBSERVATION_FLAG)).toBe(false);
    await s.settle(180);
    expect(s.data().arrivalsByExhibit.aquarium).toBeGreaterThan(0);
    expect(s.storyFlags.has(MARINE_OBSERVATION_FLAG)).toBe(true);
  },
);

test('v1 ledgers produced before ride tracking keep prior counts and show zero for new counts', async () => {
  const s = parkWithPolicy({ active: [38] });
  s.park.harborService = { traffic: { schema: 1, current: [], rideBookings: null, extra: 7 } };
  expect(s.data()).toMatchObject({ rideRequests: 0, rideBookings: 0, extra: 7, autonomy: {} });
  const result = await s.readings(0);
  expect(result.rows.find((x) => x.id === 38)?.metrics?.[0]).toContain('시간 확보 0/0명');
  expect(JSON.stringify(result)).not.toMatch(/undefined|NaN/);
});

test.each([
  [5, 'near'],
  [5, 'grass'],
  [12, 'near'],
  [12, 'grass'],
] as const)(
  'manual exhibit %s on %s keeps ordinary arrivals with no redirects or family visits',
  async (mode, id) => {
    const normal = parkWithPolicy({ active: [] });
    const opt = parkWithPolicy({ active: [mode, 36, 44], manual: [id], target: 'triceratops' });
    for (const s of [normal, opt]) {
      s.park.dinosaurs[0].speciesId = 'stegoceratops';
      s.park.buildings[0].typeId = 'habitat-hybrid-zone';
      s.park.leaderId = 'sora';
      await s.settle(400);
    }
    expect(opt.data().arrivalsByExhibit[id]).toBeGreaterThan(0);
    expect(opt.data().routed).toBe(0);
    expect(opt.data().paired).toBe(0);
    expect(opt.data().pairs).toBe(0);
    expect(opt.data().current.every((g) => g.base === g.id && !g.extra)).toBe(true);
    expect(opt.park.totalVisitors).toBe(normal.park.totalVisitors);
    const advice = await opt.readings(400);
    expect(advice.rows.some((r) => r.target === id)).toBe(false);
  },
);

test('one featured exhibit receives no more than its observed shortfall across guests on the same boat', () => {
  const { park } = parkWithPolicy({ active: [13] });
  const t = new TrafficLedger(null, park.growthJournal, Infinity);
  const snap = admissionSnapshot(park, AT);
  t.configure(
    park,
    snap,
    admissionDiagnosis(snap, undefined, AT).exhibits,
    new Set(['grass', 'near']),
    AT,
  );
  const window = t.data.windows.grass;
  // Deliberately supply two measured low-attendance samples to exercise the
  // trigger. An ordinary unperturbed park should not exhibit this deficit.
  for (let i = 0; i < 200; i++) firstChoice(window, AT, 0.2, true, 0.2, i % 100 < 12, false, true);
  expect(window.quota).toBe(5);
  for (let i = 0; i < 10; i++)
    t.offer(i + 1, AT + i * 1000, 120, 'near', 'near', false, {
      price: 3,
      online: true,
      ferry: { departAt: AT - 18000, gateAt: AT, seat: i },
    });
  expect(t.data.featured).toBe(5);
  expect(window.quota).toBe(0);
  t.advance(AT + 150000);
  expect(t.data.arrivalsByExhibit).toEqual({ grass: 5, near: 5 });
});

test('a tree on the actual approach hides the resident from the first side only', async () => {
  const s = parkWithPolicy({ active: [18] });
  s.park.buildings.pop();
  s.park.dinosaurs.pop();
  s.park.buildings[0].habitatEnrichment = {
    revision: 1,
    owned: ['tree'],
    props: [{ kind: 'tree', x: 2, y: 2 }],
  };
  await s.settle(420);
  const data = s.data();
  expect(data.obscured.grass).toBeGreaterThan(0);
  expect(data.sightings.parasaurolophus).toBeUndefined();
  const view = await s.readings(420);
  expect(view.rows.find((r) => r.id === 18)).toMatchObject({ status: 'ready', target: 'grass' });
  expect(view.earned).toContain(44);
});

test('the same distant bus route carries only guests for whom the next departure is faster', async () => {
  const a = parkWithPolicy({ active: [6] });
  const b = parkWithPolicy({ active: [25] });
  for (const s of [a, b]) {
    s.park.buildings.pop();
    s.park.dinosaurs.pop();
    s.park.buildings.push(building('far', 'habitat-grassland', 2, 2));
    s.park.dinosaurs.push({ ...dinosaur('trike', 'triceratops'), positionX: 3, positionY: 3 });
    s.park.shuttleService = {
      requestIds: ['first', 'second'],
      routes: [{ exhibitId: 'far', busCount: 2, departureIntervalSeconds: 30 }],
    };
    await s.settle(720);
  }
  expect(a.park.totalVisitors).toBe(b.park.totalVisitors);
  expect(a.data().walks).toBeGreaterThan(b.data().walks);
  expect(b.data().boardings).toBeGreaterThan(a.data().boardings);
  expect(b.data().bookedBus).toBeGreaterThanOrEqual(b.data().boardings);
});

test('a two-sailing queue projection is read-only and never quotes more admissions after filling the vault', async () => {
  const s = parkWithPolicy({ active: [19] });
  s.park.technologyResearch = [];
  await s.settle(70);
  const prior = JSON.stringify(s.park);
  const result = await s.readings(70);
  const metrics = result.rows.find((r) => r.id === 19)?.metrics;
  expect(metrics?.filter((x) => x.includes('회차 말'))).toHaveLength(2);
  expect(JSON.stringify(s.park)).toBe(prior);
  s.currency.gold = 24997;
  expect((await s.readings(70)).rows.find((r) => r.id === 19)?.metrics).toContain(
    '금고가 차면 이후 수속 예측은 멈춰요.',
  );
});

test('first arrival evidence for a powered carnivore habitat requires real security coverage', async () => {
  const s = parkWithPolicy({ active: [] });
  s.park.buildings[2].typeId = 'habitat-carnivore';
  s.park.dinosaurs[1].speciesId = 'tyrannosaurus-rex';
  await s.settle(180);
  expect((await s.readings(180)).earned).not.toContain(40);
  s.park.buildings.push({
    ...building('security', 'operation-security-center', 3, 3),
    createdAt: new Date(AT + 180000),
  });
  await s.settle(360);
  expect(s.data().arrivalsByExhibit.near).toBeGreaterThan(0);
  expect((await s.readings(360)).earned).toContain(40);
});

test('a simultaneous queue cannot oversell the first viewing area, even with policy 44', () => {
  const { park } = parkWithPolicy({ active: [44] });
  const t = new TrafficLedger(null, park.growthJournal, Infinity);
  const snap = admissionSnapshot(park, AT);
  const rows = admissionDiagnosis(snap, undefined, AT).exhibits;
  const capacity = rows.find((x) => x.id === 'near')!.viewingCapacity!;
  expect(capacity).toBeGreaterThan(0);
  t.configure(park, snap, rows, new Set(['near', 'grass']), AT);
  for (let i = 0; i <= capacity; i++)
    t.offer(i + 1, AT, 120, 'near', 'near', false, { price: 3, online: true });
  expect(t.data.current.filter((g) => g.id === 'near')).toHaveLength(capacity);
  expect(t.data.current.filter((g) => g.id === 'grass')).toHaveLength(1);
  expect(t.data.restrained).toBe(1);
});

test('online and offline first choices must reach their own observation thresholds', async () => {
  const s = parkWithPolicy({ active: [13] });
  s.park.onlineUntil = new Date(AT + 180000);
  await s.settle(1200);
  const d = s.data();
  expect(d.windows.grass.n).toBeGreaterThan(0);
  expect(d.offlineWindows.grass.n).toBeGreaterThan(0);
  expect(d.windows.grass.n).toBe(d.online.arrived);
  expect(d.offlineWindows.grass.n).toBe(d.offline.arrived);
  expect(d.featured).toBe(0);
});

test('한 전시에 모두 몰려도 실제로 관람하면 경고 없이 지정 종을 보존한다', async () => {
  const s = parkWithPolicy({ active: [12], target: 'iguanodon' });
  const t = new TrafficLedger(null, s.park.growthJournal, Infinity);
  const snap = admissionSnapshot(s.park, AT);
  t.configure(
    s.park,
    snap,
    admissionDiagnosis(snap, undefined, AT).exhibits,
    new Set(['near']),
    AT,
  );
  for (let n = 0; n < 200; n++) {
    const start = AT + n * 120000;
    t.offer(n + 1, start, 120, 'near', 'near', false, { price: 3, online: true });
    t.advance(start + 120000);
  }
  expect(t.data.arrivalsByExhibit).toEqual({ near: 200 });
  expect(t.data.viewing.online.warning).toBe(false);
  expect(t.data.viewing.online.recent[1].visible).toBe(100);
  expect(t.plan.target).toBe('iguanodon');
  Object.assign(s.park, { harborService: { traffic: t.data } });
  const result = await s.readings(24000);
  expect(result.viewing?.[0].facts[0]).toContain('보이지 않은 손님 0명');
  expect(result.rows.find((x) => x.id === 12)?.summary).toMatch(/이구아노돈.*대신/);
});
