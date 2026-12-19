import { ICE_CREAM_STALL_ID } from '@dino-park/shared';
import { AT, building } from './park-admission.fixtures';
import { admissionSnapshot } from './park-admission.logic';
import { ParkIceCreamController } from './park-ice-cream.controller';
import { setup } from './park-operations.fixtures';
import {
  chooseIceCreamRoute,
  iceCreamComfort,
  ParkIceCreamSettlement,
  type IceCreamRoute,
} from './park-ice-cream.logic';

const route: IceCreamRoute = {
  buildingId: 'stall',
  path: [{ x: 2, y: 0 }],
  bay: 'side',
  exhibitIds: ['meadow'],
  share: 1,
};

it('offers a connected turnout before a stall stop on the primary exhibit route', () => {
  const main = [
    { x: 2, y: 1 },
    { x: 2, y: 0 },
  ];
  const side = [...main, { x: 3, y: 0 }];
  const exhibits = new Map([['meadow', { path: main, interest: 12 }]]);
  expect(chooseIceCreamRoute('stall', [main, side], exhibits)).toMatchObject({
    bay: 'side',
    path: side,
    exhibitIds: ['meadow'],
    share: 1,
  });
  expect(chooseIceCreamRoute('stall', [[{ x: 6, y: 5 }]], exhibits).bay).toBeNull();
});

it('charges for visits served and reserves a smaller stop on the main road', () => {
  const main = new ParkIceCreamSettlement(null);
  const side = new ParkIceCreamSettlement(null);
  const admit = (stall: ParkIceCreamSettlement, candidate: IceCreamRoute, gold: number) =>
    Array.from({ length: 20 }, (_, tick) =>
      stall.offer(candidate, tick * 1000, gold),
    ).reduce<number>((sum, amount) => sum + amount, 0);
  expect(admit(main, { ...route, bay: 'main' }, 10)).toBe(1);
  expect(admit(side, route, 10)).toBe(3);
  expect(main.summary(route, 20_000).mainRoadStopSeconds).toBe(25);
  expect(side.summary(route, 20_000)).toMatchObject({
    served: 3,
    missed: 1,
    mainRoadStopSeconds: 0,
  });
  expect(admit(new ParkIceCreamSettlement(null), route, 0)).toBe(0);
});

it('replays cleaning at the scheduled boundary even with no visitor or login', () => {
  const stall = new ParkIceCreamSettlement(null);
  stall.assign(route.buildingId, 0);
  for (let guest = 0; guest < 50; guest++) stall.offer(route, guest * 30_000, 10);
  const started = stall.update();
  const afterLogin = new ParkIceCreamSettlement(started);
  expect(afterLogin.summary(route, 7_199_999).litter).toBe(1);
  afterLogin.advance(12 * 3600_000);
  expect(afterLogin.summary(route, 12 * 3600_000)).toMatchObject({
    litter: 0,
    cleaner: { activeUntil: null, removed: 1 },
  });
  afterLogin.advance(12 * 3600_000);
  expect(afterLogin.summary(route, 12 * 3600_000).cleaner.removed).toBe(1);
});

it('keeps cleaning past 12 hours and retains actual work across dismissal and rehire', () => {
  const hour = 3_600_000;
  const shop = new ParkIceCreamSettlement(null);
  shop.setEmployed('stall', 0, true);
  shop.advance(12 * hour);
  for (let i = 0; i < 50; i++) shop.offer(route, 12 * hour + 30_000 * i, 500);
  expect(shop.summary(route, 13 * hour).litter).toBe(1);
  const returning = new ParkIceCreamSettlement(shop.update());
  returning.advance(14 * hour);
  expect(returning.summary(route, 14 * hour)).toMatchObject({
    litter: 0,
    cleaner: { employed: true, removed: 1 },
  });
  returning.setEmployed('stall', 14 * hour, false);
  for (let i = 0; i < 50; i++) returning.offer(route, 14 * hour + 30_000 * i, 500);
  returning.advance(24 * hour);
  expect(returning.summary(route, 24 * hour)).toMatchObject({
    litter: 1,
    cleaner: { employed: false, removed: 1 },
  });
  returning.setEmployed('stall', 24 * hour, true);
  returning.advance(26 * hour);
  expect(returning.summary(route, 26 * hour)).toMatchObject({
    litter: 0,
    cleaner: { employed: true, removed: 2 },
  });
});

it('keeps a paid cleaner period and its original cleaning schedule across toggles', () => {
  const h = 3_600_000;
  const shop = new ParkIceCreamSettlement(null);
  shop.assign('stall', h);
  shop.setEmployed('stall', 2 * h, true);
  shop.setEmployed('stall', 5 * h, false);
  expect(shop.summary(route, 5 * h).cleaner).toMatchObject({
    activeUntil: new Date(13 * h).toISOString(),
    employed: false,
  });
  shop.setEmployed('stall', 7 * h, true);
  expect(shop.summary(route, 13 * h).cleaner).toMatchObject({ activeUntil: null, employed: true });
  shop.advance(15 * h);
  expect(shop.update()?.cleaner?.rounds).toBe(7);
});

const hour = 3_600_000;
function busyShop(at: number, served = 100) {
  const shop = new ParkIceCreamSettlement(null);
  for (let i = 0; i < served; i++) shop.serve(route, at - (served - i) * 30_000, 100);
  return shop;
}

it('advises from actual litter generation, shortens patrols and allows cutting back when quiet', () => {
  const shop = busyShop(AT);
  const plan = shop.summary(route, AT).cleaner.staffing;
  expect(plan).toMatchObject({ count: 0, recommended: 2, removeEffect: null });
  expect(plan?.reason).toContain('10개');
  expect(plan?.currentEffect).toContain('만족도 −1점');
  expect(plan?.addEffect).toContain('120분');
  expect(shop.summary(route, AT).litter).toBe(10);
  shop.setCount('stall', AT, 1);
  expect(shop.summary(route, AT).cleaner.staffing?.addEffect).toContain('60분');
  const single = new ParkIceCreamSettlement(shop.update());
  shop.setCount('stall', AT, 2);
  expect(shop.summary(route, AT).cleaner.staffing).toMatchObject({ addEffect: null, priority: 0 });
  shop.advance(AT + hour);
  single.advance(AT + hour);
  expect(iceCreamComfort(single.summary(route, AT + hour))).toBe(-1);
  expect(iceCreamComfort(shop.summary(route, AT + hour))).toBe(0);
  expect(shop.summary(route, AT + hour).cleaner.staffing?.recommended).toBe(2);
  shop.advance(AT + 3 * hour);
  const quiet = shop.summary(route, AT + 3 * hour).cleaner.staffing;
  expect(quiet).toMatchObject({ count: 2, recommended: 0, addEffect: null });
  expect(quiet?.removeEffect).toContain('120분');
  expect(quiet?.priority).toBeGreaterThan(0);
});

it('carries fractional patrol work across legacy saves, raises and cuts without instant cleanup', () => {
  const start = busyShop(AT).update()!;
  const shop = new ParkIceCreamSettlement({
    ...start,
    cleaner: { employed: true, startedAt: AT - hour, rounds: 0, removed: 0 },
  });
  expect(shop.summary(route, AT).cleaner.staffing?.count).toBe(1);
  shop.setCount('stall', AT, 2);
  shop.setCount('stall', AT + 20 * 60_000, 1);
  const resumed = new ParkIceCreamSettlement(shop.update());
  // One hour + two workers for 20 minutes + one worker for 20 minutes.
  resumed.advance(AT + 40 * 60_000 - 1);
  expect(resumed.summary(route, AT + 40 * 60_000 - 1).litter).toBe(10);
  resumed.advance(AT + 40 * 60_000);
  expect(resumed.summary(route, AT + 40 * 60_000).litter).toBe(0);
  expect(resumed.update()?.cleaner?.rounds).toBe(1);
});

it('preserves prepaid hours through multi-person changes, with no rounds granted after expiry', () => {
  const shop = busyShop(AT);
  shop.assign('stall', AT);
  shop.setCount('stall', AT, 1);
  shop.setCount('stall', AT, 2);
  const { park } = setup();
  Object.assign(park, { level: 10, leaderId: 'sora', iceCreamService: shop.update() });
  park.buildings.push(building('stall', ICE_CREAM_STALL_ID, 12, 12));
  expect(admissionSnapshot(park, AT).staffHourlyGold).toBeCloseTo(3.6);
  expect(admissionSnapshot(park, AT + 12 * hour).staffHourlyGold).toBeCloseTo(7.2);
  shop.setCount('stall', AT + 2 * hour, 1);
  shop.setCount('stall', AT + 3 * hour, 0);
  expect(shop.summary(route, AT + 3 * hour).cleaner).toMatchObject({
    activeUntil: new Date(AT + 12 * hour).toISOString(),
    staffing: { count: 0, removeEffect: null },
  });
  shop.advance(AT + 24 * hour);
  expect(shop.update()?.cleaner?.rounds).toBe(7);
  expect(shop.summary(route, AT + 24 * hour).cleaner.activeUntil).toBeNull();
});

it('accepts one manual change per current revision and permits reductions off the road', async () => {
  const s = setup();
  Object.assign(s.park, { level: 10, iceCreamService: busyShop(AT).update() });
  const stall = building('stall', ICE_CREAM_STALL_ID, 12, 12);
  s.park.buildings.push(stall);
  const db = { $transaction: (call: (tx: unknown) => unknown) => call(s.tx) } as never;
  const operations = { settleInTransaction: async () => ({ settledAt: new Date(AT) }) } as never;
  const api = new ParkIceCreamController(db, operations);
  const change = (revision: number, targetCount?: number, employed?: boolean) =>
    api.assign('user', { buildingId: 'stall', revision, targetCount, employed });
  for (const invalid of [-1, 0, 0.5, 2]) await expect(change(0, invalid)).rejects.toThrow('미화원');
  await expect(change(0, 1, true)).rejects.toThrow('미화원');
  await expect(change(0, 1, false)).rejects.toThrow('미화원');
  expect(s.tx.park.update).not.toHaveBeenCalled();
  const first = await change(0, 1);
  await expect(change(0, 1)).rejects.toThrow('근무 상태');
  const second = await change(first.cleaner.revision, 2);
  expect(second.cleaner.staffing?.count).toBe(2);
  expect(admissionSnapshot(s.park, AT).staffHourlyGold).toBe(8);
  await expect(change(second.cleaner.revision, 3)).rejects.toThrow('충분히');
  await expect(change(second.cleaner.revision, undefined, false)).rejects.toThrow('한 명씩');
  stall.positionX = 1;
  stall.positionY = 1;
  const single = await change(second.cleaner.revision, 1);
  expect(admissionSnapshot(s.park, AT).staffHourlyGold).toBe(4);
  expect(single).toMatchObject({
    connected: false,
    cleaner: { staffing: { count: 1, recommended: 0, addEffect: null } },
  });
  await expect(change(single.cleaner.revision, 2)).rejects.toThrow('관람길');
  expect((await change(single.cleaner.revision, 0)).cleaner.employed).toBe(false);
  expect(admissionSnapshot(s.park, AT).staffHourlyGold).toBe(0);
  expect(s.tx.park.update).toHaveBeenCalledTimes(4);
});
