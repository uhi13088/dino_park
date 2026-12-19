import { ICE_CREAM_STALL_ID } from '@dino-park/shared';
import { ParkIceCreamController } from './park-ice-cream.controller';
import { duties, startDuty } from './park-duty';
import { estimateShuttleRoute, parkTravelSatisfactionPenalty } from '@dino-park/shared';
import { AT, building, dinosaur, world } from './park-admission.fixtures';
import {
  admissionDiagnosis,
  admissionSnapshot,
  currentDinosaurState,
  redirectExhibitVisitors,
} from './park-admission.logic';
import { setup } from './park-operations.fixtures';
import { ParkParcelsService, getIslandParcelOffers } from './park-parcels.service';
import { ParkHabitatEnrichmentService } from './park-habitat-enrichment.service';
import { ParkIceCreamSettlement } from './park-ice-cream.logic';
import { IGUANODON_CARE_RECEIPT } from '../exploration/expedition-state';
import { branchRoadGold } from './park-leader-effects';

const hour = 3600;
function fixture(leaderId: string, level: number) {
  const s = setup();
  Object.assign(s.park, { leaderId, level, leaderSelectedAt: new Date(AT), islandParcelIds: [] });
  const flags = new Set([IGUANODON_CARE_RECEIPT as string]);
  Object.assign(s.tx.storyFlag, {
    upsert: jest.fn(),
    findUnique: ({ where }: { where: { userId_flagId: { flagId: string } } }) =>
      flags.has(where.userId_flagId.flagId) ? { value: true } : null,
    create: ({ data }: { data: { flagId: string } }) => flags.add(data.flagId),
  });
  const db = { $transaction: (call: (tx: unknown) => unknown) => call(s.tx) } as never;
  const operations = { settleInTransaction: async () => ({ settledAt: new Date(AT) }) } as never;
  const spendGold = jest.fn();
  const resource = { spendGold } as never;
  return {
    ...s,
    spendGold,
    cleaner: new ParkIceCreamController(db, operations),
    land: new ParkParcelsService(db, operations, resource),
    keeper: new ParkHabitatEnrichmentService(db, operations, resource),
  };
}

it('gives the first connected display exactly two seats and preserves admission limits', () => {
  const p = world();
  p.level = 10;
  p.buildings.push(building('deck', 'visitor-viewing-platform', 11, 10));
  const old = admissionSnapshot(p, AT);
  const sora = admissionSnapshot({ ...p, leaderId: 'sora', level: 10 }, AT);
  expect(sora.occupancyCapacity).toBe(old.occupancyCapacity);
  expect(sora.demand).toBe(old.demand);
  expect(admissionDiagnosis(sora, undefined, AT, 24).exhibits[0]).toMatchObject({
    viewingCapacity: 22,
    guideSeats: 2,
    crowdingPercent: 8,
    satisfactionPercent: 78,
  });
});

it('gives new species priority and reserves ten percentage points for a special tour', () => {
  const result = redirectExhibitVisitors(
    [
      { id: 'popular', visitors: 40, viewingCapacity: 20 },
      { id: 'old', visitors: 0, viewingCapacity: 50 },
      { id: 'new', visitors: 0, viewingCapacity: 8 },
    ],
    new Set(['new']),
    true,
  );
  expect(Object.fromEntries(result.counts)).toEqual({ popular: 34, old: 0, new: 6 });
});

it('hires once without a lump sum, shows the discounted payroll and stops it on dismissal', async () => {
  const s = fixture('alex', 10);
  const quote = await s.keeper.get('user', 'grass');
  expect(quote.keeper).toMatchObject({ employed: false, hourlyGold: 4.5, feedGoldPerShortage: 0 });
  await s.keeper.assignKeeper('user', 'grass', quote.revision);
  await s.keeper.assignKeeper('user', 'grass', quote.revision);
  expect(s.spendGold).not.toHaveBeenCalled();
  const active = await s.keeper.get('user', 'grass');
  expect(active.keeper).toMatchObject({
    employed: true,
    activeUntil: null,
    nextRoundAt: new Date(AT + 6 * 3600_000).toISOString(),
  });
  expect(admissionSnapshot(s.park, AT).staffHourlyGold).toBe(4.5);
  await expect(s.keeper.assignKeeper('user', 'grass', quote.revision, false)).rejects.toThrow(
    '초원 상태',
  );
  const done = await s.keeper.assignKeeper('user', 'grass', active.revision, false);
  expect(done.keeper).toMatchObject({ employed: false, nextRoundAt: null });
  expect(admissionSnapshot(s.park, AT).staffHourlyGold).toBe(0);
  await expect(s.keeper.assignKeeper('user', 'grass', quote.revision, true)).rejects.toThrow(
    '초원 상태',
  );
  const stall = new ParkIceCreamSettlement(null);
  const route = { buildingId: 'stall', path: [], bay: null, exhibitIds: [], share: 0 };
  expect(stall.summary(route, AT, { leaderId: 'sora', level: 10 }).cleaner.gold).toBe(1080);
  expect(stall.summary(route, AT, s.park).cleaner.gold).toBe(1200);
});

it.each([true, false])(
  'defers one Alex round if all residents were fed recently, split settlement %s',
  async (split) => {
    const s = fixture('alex', 35);
    s.park.admissionCareCompleted = false;
    const habitat = s.park.buildings[0];
    habitat.habitatEnrichment = {
      revision: 1,
      props: [],
      owned: [],
      keeper: { startedAt: AT, usesSharedFeed: true },
    };
    s.park.dinosaurs[0].lastFedAt = new Date(AT + 4 * hour * 1000);
    if (split) {
      await s.settle(6 * hour);
      expect(habitat.habitatEnrichment).toMatchObject({ keeper: { deferred: true } });
      await s.settle(9 * hour - 1);
      expect(s.tx.dinosaur.update).not.toHaveBeenCalled();
    }
    await s.settle(9 * hour);
    await s.settle(12 * hour);
    expect(s.tx.dinosaur.update).toHaveBeenCalledTimes(1);
    expect(s.park.dinosaurs[0].lastFedAt.getTime()).toBe(AT + 9 * hour * 1000);
  },
);

it('restores mood after one hour free of stress, only once in a day', async () => {
  const s = fixture('alex', 20);
  const pen = s.park.buildings[0];
  const stressed = { revision: 1, props: [], owned: [] };
  const sheltered = {
    revision: 2,
    props: [
      { kind: 'tree', x: 0, y: 0 },
      { kind: 'pond', x: 0, y: 2 },
      { kind: 'rock', x: 2, y: 0 },
    ],
    owned: ['tree', 'pond', 'rock'],
  };
  pen.habitatEnrichment = stressed;
  await s.settle(30);
  pen.habitatEnrichment = sheltered;
  expect(admissionSnapshot(s.park, AT + 30000).enrichment.get(pen.id)?.stress).toBe(0);
  await s.settle(hour + 30);
  const d = s.park.dinosaurs[0];
  expect(currentDinosaurState(d, AT + (hour + 30) * 1000, s.park).happiness).toBe(99);
  pen.habitatEnrichment = stressed;
  await s.settle(hour + 60);
  pen.habitatEnrichment = sheltered;
  await s.settle(2 * hour + 60);
  expect(s.tx.dinosaur.update).toHaveBeenCalledTimes(1);
});

it('allows one free 4x4 plot and no adjacent credit afterwards', async () => {
  const s = fixture('yujin', 3);
  const quote = (await s.land.get('user')).firstParcel!;
  expect(quote.gold).toBe(0);
  const bought = await s.land.purchaseStarter('user', {
    offerId: quote.offers[0].id,
    expectedGridSizeX: 20,
    expectedGridSizeY: 20,
  });
  expect(bought.firstParcel?.owned).toMatchObject({ width: 4, height: 4 });
  expect(s.spendGold).not.toHaveBeenCalled();
  s.park.level = 15;
  expect((await s.land.get('user')).firstParcel?.creditGold).toBeUndefined();
});

it.each([true, false])(
  'uses Yujin credit once on adjacent land only, old purchase %s',
  async (old) => {
    const s = fixture('yujin', 15);
    const earlyParcel = old ? { x: 20, y: 7, width: 4, height: 4 } : null;
    s.park.earlyParcel = earlyParcel;
    const result = await s.land.get('user');
    const lot = result.islandParcels!.find((p) => p.status === 'available')!;
    const full = getIslandParcelOffers({ ...s.park, earlyParcel, technologyResearch: [] }).find(
      (p) => p.id === lot.id,
    )!;
    expect(lot.gold).toBe(full.gold - 2500);
    const bought = await s.land.purchaseIsland('user', { parcelId: lot.id });
    expect(s.spendGold.mock.calls[0][2]).toBe(lot.gold);
    expect(bought.firstParcel?.creditGold).toBeUndefined();
    expect(bought.firstParcel?.offers).toHaveLength(0);
  },
);

it('discounts distant walks only, preserving bus travel and waiting', () => {
  const old = estimateShuttleRoute(24, 8, 1, 60);
  const next = estimateShuttleRoute(24, 8, 1, 60, true);
  expect(next.walkingSeconds).toBe(108);
  expect(next.ridingSeconds).toBe(old.ridingSeconds);
  expect(next.averageWaitSeconds).toBe(old.averageWaitSeconds);
  expect(parkTravelSatisfactionPenalty(next.walkingSeconds)).toBe(16);
  expect(estimateShuttleRoute(11, 8, 1, 60, true).walkingSeconds).toBe(55);
  expect(branchRoadGold({ leaderId: 'yujin', level: 25 }, 19400)).toBe(18430);
});

it.each([
  ['alex', 4.5, 4],
  ['sora', 5, 3.6],
  ['mira', 5, 4],
] as const)(
  'adds %s salaries to maintenance once and stops cleaner pay on dismissal',
  async (leader, keeper, cleaner) => {
    const s = fixture(leader, 10);
    s.park.buildings.push(building('stall', ICE_CREAM_STALL_ID, 12, 12));
    const baseline = admissionSnapshot(s.park, AT).hourlyMaintenance;
    await s.keeper.assignKeeper('user', 'grass', 0);
    const result = await s.cleaner.assign('user', { buildingId: 'stall', revision: 0 });
    expect(result.cleaner).toMatchObject({
      employed: true,
      hourlyGold: cleaner,
      activeUntil: null,
    });
    await s.cleaner.assign('user', { buildingId: 'stall', revision: 0 });
    expect(admissionSnapshot(s.park, AT)).toMatchObject({
      hourlyMaintenance: baseline + keeper + cleaner,
      staffHourlyGold: keeper + cleaner,
    });
    expect(s.spendGold).not.toHaveBeenCalled();
    await expect(
      s.cleaner.assign('user', { buildingId: 'stall', revision: 0, employed: false }),
    ).rejects.toThrow('근무 상태');
    await s.cleaner.assign('user', {
      buildingId: 'stall',
      revision: result.cleaner.revision,
      employed: false,
    });
    expect(admissionSnapshot(s.park, AT).hourlyMaintenance).toBeCloseTo(baseline + keeper);
    expect(s.currency.gold).toBe(10000);
  },
);

it('takes over a prepaid meadow only after its paid period, with no repeat patrol or new booking', async () => {
  const s = fixture('alex', 10);
  const paidStart = AT - 7 * 3600_000;
  s.park.buildings[0].habitatEnrichment = {
    revision: 1,
    props: [],
    owned: [],
    keeper: {
      startedAt: paidStart,
      usesSharedFeed: true,
      report: { fed: 1, completedAt: new Date(AT - 3600_000).toISOString() },
    },
  };
  const due = paidStart + 12 * 3600_000;
  const old = { id: 'grass', office: '사육사', due, cost: 27, revision: 'old', status: 'pending' };
  Object.assign(s.tx.storyFlag, { findUnique: () => ({ value: [old] }) });
  expect((await s.keeper.get('user', 'grass')).keeper.legacyBooking).toBe(true);
  const current = await s.keeper.assignKeeper('user', 'grass', 1, true);
  expect(current.keeper).toMatchObject({
    employed: true,
    activeUntil: new Date(due).toISOString(),
    nextRoundAt: new Date(due + 6 * 3600_000).toISOString(),
  });
  expect(old.status).toBe('stopped');
  expect(admissionSnapshot(s.park, due - 1).staffHourlyGold).toBe(0);
  expect(admissionSnapshot(s.park, due).staffHourlyGold).toBe(4.5);
  expect(s.spendGold).not.toHaveBeenCalled();
});

it('adds Sora seats to secondary displays only when two sides can actually be reached', () => {
  const p = { ...world(), leaderId: 'sora', level: 9 };
  p.buildings.push(building('a', 'habitat-grassland', 3, 8));
  p.dinosaurs.push({ ...dinosaur('other', 'iguanodon'), positionX: 4 });
  const start = [
    ...[8, 9, 10, 11, 12, 13, 14, 15].map((y) => ({ x: 13, y })),
    ...[5, 6, 7, 8, 9, 10, 11, 12].map((x) => ({ x, y: 11 })),
  ];
  const connected = [...start, ...[11, 12].map((x) => ({ x, y: 8 }))];
  p.roadLayout = connected;
  expect([...admissionSnapshot(p, AT).extraSeats]).toEqual(['a']);
  p.level = 10;
  expect([...admissionSnapshot(p, AT).extraSeats]).toEqual(['a', 'grass']);
  p.roadLayout = start;
  expect([...admissionSnapshot(p, AT).extraSeats]).toEqual(['a']);
});

it.each([
  ['alex', 1620, 27],
  ['mira', 1800, 30],
  ['alex', 720, 27],
  ['mira', 800, 30],
] as const)(
  'uses the reduced price for one unpaid old %s booking, preserving past charges and the meal cap',
  async (leader, oldPrice, price) => {
    const s = fixture(leader, 50);
    s.park.buildings[0].habitatEnrichment = {
      revision: 1,
      props: [],
      owned: [],
      keeper: { startedAt: AT, usesSharedFeed: true },
    };
    const due = AT + 12 * hour * 1000;
    const legacy = {
      id: 'grass',
      office: '사육사',
      status: 'pending',
      goal: { key: 'none', gold: 0, wood: 0, stone: 0, title: '보호할 목표 없음' },
      allowance: 200,
      due,
      requested: AT,
      revision: 'rev',
      cost: oldPrice,
    };
    const history = { ...legacy, id: 'done', status: 'started' };
    const other = { ...legacy, id: 'stall', office: '미화원' };
    Object.assign(s.tx.storyFlag, { findUnique: () => ({ value: [legacy, history, other] }) });
    const [pending, paid, cleaner] = await duties(s.tx as never, 'user');
    expect(pending).toMatchObject({ cost: price, allowance: 200, due, revision: 'rev' });
    expect(paid).toEqual(history);
    expect(cleaner).toEqual(other);
    expect(s.currency.gold).toBe(10000);
    await startDuty(s.tx as never, 'user', pending, new Date(due));
    await startDuty(s.tx as never, 'user', pending, new Date(due));
    expect(pending.status).toBe('started');
    expect(s.currency.gold).toBe(10000 - price);
  },
);
