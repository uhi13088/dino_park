import { setup } from './park-operations.fixtures';
import { AT, building, busyHarborWorld, dinosaur } from './park-admission.fixtures';
import { admissionSnapshot, currentDinosaurState } from './park-admission.logic';
import {
  connectedExhibitsGrowthFlag,
  EXPANDED_HABITAT_OBSERVATION_FLAG,
  growthExpandedExhibitFlag,
  growthPaidSpeciesFlag,
} from './park-growth-operations.logic';
import { MARINE_OBSERVATION_FLAG } from '../story/story-scene-gates';
import { BuildingStatus, type ParkRideVenue } from '@prisma/client';
import { assertParkBuilderSlot } from '../building/building-upgrade.logic';
import {
  PARK_ADMISSION,
  PARK_DINOSAUR_RIDES,
  PARK_HARBOR,
  emptySafariLayout,
  getSafariBarrierEdgeKey,
} from '@dino-park/shared';
import {
  GOLD_VAULT_ID,
  getResearchFacilityUpgrade,
  PARK_GROWTH_OPERATIONS_MILESTONES,
  RESEARCH_STORAGE_ID,
} from '@dino-park/game-data';

it('settles a keeper round once using shared feed first and cash only while affordable', async () => {
  const s = setup();
  s.park.admissionCareCompleted = false;
  s.currency.gold = 150;
  s.constructionStock.set('feed', 1);
  s.park.dinosaurs = ['A', 'B', 'C'].map((id) => ({ ...dinosaur(id), hunger: 20 }));
  const habitat = s.park.buildings[0];
  habitat.habitatEnrichment = {
    revision: 1,
    props: [],
    owned: [],
    keeper: { startedAt: AT, usesSharedFeed: true },
  };
  const sixHours = 6 * 60 * 60;

  await s.settle(sixHours - 1);
  expect(s.tx.dinosaur.update).not.toHaveBeenCalled();
  await s.settle(sixHours);
  expect(habitat.habitatEnrichment).toMatchObject({
    keeper: { report: { fed: 2, feedSpent: 1, goldSpent: 100, unfed: 1 } },
  });
  expect(s.park.dinosaurs.map(({ hunger }) => hunger)).toEqual([0, 0, 20]);
  expect(s.constructionStock.get('feed')).toBe(0);
  expect(s.currency.gold).toBe(50);
  await s.settle(sixHours + 1);
  expect(s.tx.dinosaur.update).toHaveBeenCalledTimes(2);
  expect(s.tx.transaction.create).toHaveBeenCalledTimes(1);
});

it('keeps the meal included for previously paid keeper shifts', async () => {
  const s = setup();
  s.park.admissionCareCompleted = false;
  s.currency.gold = 0;
  s.constructionStock.set('feed', 1);
  s.park.dinosaurs[0].hunger = 20;
  const habitat = s.park.buildings[0];
  habitat.habitatEnrichment = {
    revision: 1,
    props: [],
    owned: [],
    keeper: { startedAt: AT },
  };

  await s.settle(6 * 60 * 60);
  expect(habitat.habitatEnrichment).toMatchObject({ keeper: { report: { fed: 1 } } });
  expect(s.park.dinosaurs[0].hunger).toBe(0);
  expect(s.tx.resourceInventory.updateMany).not.toHaveBeenCalled();
  expect(s.tx.transaction.create).not.toHaveBeenCalled();
});

it('uses gold earned before the keeper round in a single or partitioned settlement', async () => {
  const prepare = () => {
    const s = setup();
    s.currency.gold = 0;
    s.park.buildings[0].habitatEnrichment = {
      revision: 1,
      props: [],
      owned: [],
      keeper: { startedAt: AT, usesSharedFeed: true },
    };
    return s;
  };
  const single = prepare();
  const split = prepare();
  const round = 6 * 60 * 60;
  const finished = round + 60;

  await single.settle(finished);
  await split.settle(round - 60);
  await split.settle(round);
  await split.settle(finished);

  expect(single.park.buildings[0].habitatEnrichment).toMatchObject({
    keeper: { report: { fed: 1, feedSpent: 0, goldSpent: 100, unfed: 0 } },
  });
  expect(split.park.buildings[0].habitatEnrichment).toEqual(
    single.park.buildings[0].habitatEnrichment,
  );
  expect(split.currency.gold).toBe(single.currency.gold);
  expect(split.park.totalVisitors).toBe(single.park.totalVisitors);
});

it('admits free recovery visitors from zero and records only the first ten for the intro', async () => {
  const s = setup();
  s.currency.gold = 0;
  s.park.admissionCareCompleted = false;
  s.park.dinosaurs = [
    { ...dinosaur('relief'), isRelief: true, isInPark: false },
    { ...dinosaur('owned'), isInPark: true },
  ];
  s.park.recoveryOpening = { dinosaurId: 'relief', habitatId: null, startedAt: AT };
  s.park.recoveryLoan = { principal: 2000 };
  s.park.buildings.push(building('idle-security', 'operation-security-center', 15, 2));

  const active = admissionSnapshot(s.park, AT);
  expect(active.exhibitedDinosaurIds).toEqual(['relief']);
  expect(active.visitorsPerMinute).toBe(12);
  const withoutGate = { ...s.park, buildings: s.park.buildings.filter(({ id }) => id !== 'gate') };
  expect(admissionSnapshot(withoutGate, AT)).toMatchObject({
    canOpen: true,
    visitorsPerMinute: 12,
  });
  const normal = admissionSnapshot({ ...s.park, recoveryOpening: null }, AT);
  expect(normal.exhibitedDinosaurIds).toEqual(['owned']);
  expect(normal.hourlyMaintenance).toBeGreaterThan(active.hourlyMaintenance);

  await s.settle(25);
  expect(s.park.recoveryIntroVisitors).toBe(5);
  expect(s.park.firstVisitorsRewarded).toBe(false);
  const settled = await s.settle(600);
  expect(settled).toMatchObject({ visitors: 0, gross: 0, maintenance: 0 });
  expect(s.currency.gold).toBe(0);
  expect(s.park.visitorDepartures).toHaveLength(PARK_ADMISSION.baseCapacity);
  expect(s.park.firstVisitorsRewarded).toBe(true);
  expect(s.park).toMatchObject({
    level: 2,
    totalVisitors: 0,
    totalAdmissionGold: 0,
    recoveryIntroVisitors: PARK_ADMISSION.firstVisitorsTarget,
    recoveryLoan: { principal: 2000, repaymentNet: 0, repaymentAt: null },
  });
  expect(s.storyFlags.size).toBe(0);
  expect(s.tx.greatFigureActivity.createMany).not.toHaveBeenCalled();
  expect(s.tx.transaction.create).not.toHaveBeenCalled();
  expect(await s.settle(600)).toMatchObject({ visitors: 0, gross: 0, maintenance: 0 });

  s.currency.gold = PARK_ADMISSION.baseGoldCapacity;
  expect(await s.settle(1200)).toMatchObject({ visitors: 0, gross: 0, maintenance: 0 });
  expect(s.park.visitorDepartures).toHaveLength(PARK_ADMISSION.baseCapacity);
  await expect(s.service.setOpen('user', false)).rejects.toThrow('복구 개장 중');
  expect(s.park.isOpen).toBe(true);
});

describe('recovery loan repayment from ordinary park operations', () => {
  it('repays twenty percent of positive net, independently of settlement cadence', async () => {
    const whole = setup();
    const split = setup();
    for (const scenario of [whole, split]) {
      scenario.currency.gold = 0;
      scenario.park.recoveryLoan = { principal: 2000 };
      scenario.park.onlineUntil = new Date(AT);
      scenario.park.buildings.push(building('view', PARK_ADMISSION.platformTypeId, 7, 8));
    }
    const result = await whole.settle(14_400);
    for (const at of [123, 552, 1800, 3600, 3990, 7121, 9982, 14_400]) await split.settle(at);
    expect(result).toMatchObject({ visitors: 960, gross: 2880, maintenance: 230 });
    expect(whole.currency.gold).toBe(2120);
    expect(whole.park.recoveryLoan).toMatchObject({ principal: 1470, repaymentNet: 0 });
    expect(split.currency.gold).toBe(whole.currency.gold);
    expect(split.park.recoveryLoan).toEqual(whole.park.recoveryLoan);
    expect(split.park.totalVisitors).toBe(whole.park.totalVisitors);
  });

  it('charges no repayment in a loss period and closes a small debt without overpayment', async () => {
    const s = setup();
    s.park.recoveryLoan = { principal: 7 };
    s.park.onlineUntil = new Date(AT);
    s.park.isOpen = false;
    const loss = await s.settle(3600);
    expect(loss.gross).toBe(0);
    expect(loss.maintenance).toBeGreaterThan(0);
    expect(s.park.recoveryLoan).toMatchObject({ principal: 7, repaymentCarry: 0 });
    const balanceAfterLoss = s.currency.gold;

    s.park.isOpen = true;
    const profit = await s.settle(7200);
    expect(s.currency.gold).toBe(balanceAfterLoss + profit.gross - profit.maintenance - 7);
    expect(s.park.recoveryLoan).toMatchObject({ principal: 0, repaymentAt: null });
  });

  it('keeps the cash and loan balance identical close to the vault cap', async () => {
    const whole = setup();
    const split = setup();
    for (const scenario of [whole, split]) {
      scenario.currency.gold = PARK_ADMISSION.baseGoldCapacity - 8;
      scenario.park.recoveryLoan = { principal: 2000 };
      scenario.park.onlineUntil = new Date(AT);
    }
    await whole.settle(3600);
    await split.settle(45);
    expect(split.currency.gold).toBe(PARK_ADMISSION.baseGoldCapacity);
    expect(split.park.recoveryLoan).toMatchObject({ principal: 2000, repaymentNet: 9 });
    await split.settle(3600);
    expect(split.currency.gold).toBe(whole.currency.gold);
    expect(split.park.totalAdmissionGold).toBe(whole.park.totalAdmissionGold);
    expect(split.park.recoveryLoan).toEqual(whole.park.recoveryLoan);
    expect(split.park.recoveryLoan).toMatchObject({ principal: 1999, repaymentNet: 0 });
  });
});

describe('Crescent Bay harbor', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(AT));
  afterEach(() => jest.useRealTimers());

  // Keep the game connected during long jumps between foreground observations.
  async function stayOnlineUntil(s: ReturnType<typeof setup>, ms: number) {
    const grace = PARK_ADMISSION.onlineGraceSeconds * 1000;
    while (Date.now() + grace < AT + ms) {
      jest.setSystemTime(Date.now() + grace);
      await s.service.getOperations('user');
    }
    jest.setSystemTime(AT + ms);
  }

  it('starts the admission clock only after travel and keeps it on retry and reconnect', async () => {
    const s = setup();
    s.park.isOpen = s.park.admissionCareCompleted = false;
    const opened = await s.service.setOpen('user', true);
    expect(opened).toMatchObject({
      visitorsPerMinute: 12,
      offlineVisitorsPerMinute: 4,
      occupancy: { current: 0 },
      harbor: {
        openingElapsedSeconds: 0,
        traffic: {
          voyages: [{ departAt: AT, ship: 0, count: 36, processed: 0 }],
          waiting: 0,
          approaching: 36,
          visits: [],
          nextTicketAt: AT + 20000,
        },
      },
    });
    expect(PARK_HARBOR.openingTravelSeconds).toBe(15);
    jest.setSystemTime(AT + 8000);
    const retry = await s.service.setOpen('user', true);
    expect(retry.harbor.openingElapsedSeconds).toBe(8);
    expect(retry.occupancy?.current).toBe(0);
    jest.setSystemTime(AT + 15_000);
    const firstQueue = await s.service.getOperations('user');
    expect(firstQueue.totalVisitors).toBe(0);
    expect(firstQueue.harbor.traffic).toMatchObject({ waiting: 1, approaching: 35, visits: [] });
    expect(s.park.visitorRemainder).toBe(0);
    expect(s.park.maintenanceRemainder).toBeGreaterThan(0);
    jest.setSystemTime(AT + 19_999);
    expect((await s.service.getOperations('user')).totalAdmissionGold).toBe(0);
    jest.setSystemTime(AT + 20_000);
    await expect(s.service.getOperations('user')).resolves.toMatchObject({
      totalVisitors: 1,
      occupancy: { current: 1 },
      totalAdmissionGold: PARK_ADMISSION.ticketPrice,
      harbor: {
        openingElapsedSeconds: 20,
        traffic: {
          waiting: 8,
          approaching: 27,
          nextTicketAt: AT + 25000,
          visits: [
            { departAt: AT, seat: 0, price: 3, enteredAt: AT + 20000, leavesAt: AT + 140000 },
          ],
        },
      },
    });
    expect(s.park.visitorDepartures).toEqual([AT + 20_000 + PARK_ADMISSION.visitSeconds * 1000]);
    await stayOnlineUntil(s, 59_999);
    expect((await s.service.getOperations('user')).harbor.openingElapsedSeconds).toBe(59.999);
    jest.setSystemTime(AT + 60_000);
    expect((await s.service.getOperations('user')).harbor).not.toHaveProperty(
      'openingElapsedSeconds',
    );
    jest.setSystemTime(AT + 65_000);
    expect((await s.service.getOperations('user')).parkLevel).toBe(2);
    expect(s.park.totalVisitors).toBe(10);
  });

  it('holds the queue at capacity, then replaces only the departing visitor and never sells a seat twice', async () => {
    const s = setup();
    s.park.isOpen = false;
    await s.service.setOpen('user', true);
    const check = async (ms: number) => {
      await stayOnlineUntil(s, ms);
      const { harbor, totalVisitors, totalAdmissionGold, occupancy } =
        await s.service.getOperations('user');
      const { visits } = harbor.traffic!;
      expect(new Set(visits.map((v) => v.departAt + ':' + v.seat)).size).toBe(visits.length);
      expect(visits.filter((v) => v.leavesAt > AT + ms)).toHaveLength(occupancy!.current);
      expect(totalAdmissionGold).toBe(totalVisitors * 3);
      return { ...harbor.traffic, totalVisitors, current: occupancy!.current };
    };
    expect(await check(135000)).toMatchObject({ waiting: 12, current: 24, totalVisitors: 24 });
    expect(await check(139999)).toMatchObject({
      waiting: 12,
      current: 24,
      totalVisitors: 24,
      nextTicketAt: AT + 140000,
    });
    const after = await check(140000);
    expect(after).toMatchObject({ waiting: 11, current: 24, totalVisitors: 25 });
    expect(after.visits!.at(-1)).toMatchObject({ departAt: AT, seat: 24, price: 3 });
    expect(await check(140000)).toEqual(after);
    expect(await check(180000)).toMatchObject({
      waiting: 3,
      approaching: 36,
      current: 24,
      totalVisitors: 33,
      voyages: [{ processed: 33 }, { departAt: AT + 180000, processed: 0 }],
    });
    expect(await check(200000)).toMatchObject({ current: 24, totalVisitors: 37 });
  });

  it('retains a completed check-in during an unexpected capacity block without banking extra admissions', async () => {
    const s = setup();
    s.park.visitorDepartures = Array.from({ length: 24 }, (_, i) => AT + 30000 + 1000 * i);
    expect(await s.settle(29)).toMatchObject({ visitors: 0, gross: 0 });
    expect(s.park.visitorRemainder).toBe(1);
    expect(await s.settle(30)).toMatchObject({ visitors: 1, gross: 3 });
    expect(await s.settle(34)).toMatchObject({ visitors: 0, gross: 0 });
    expect(await s.settle(35)).toMatchObject({ visitors: 1, gross: 3 });
  });

  it('never books gate income while awaiting the next departure, even on an offline settlement', async () => {
    const s = setup();
    s.park.onlineUntil = new Date(AT);
    s.park.harborService = { gate: { nextAt: AT + 90000, nextShip: 0, voyages: [], visits: [] } };
    // 90s to departure + 15s to the gate + 15s for the first offline check-in.
    expect(await s.settle(119.999)).toMatchObject({ visitors: 0, gross: 0 });
    expect(await s.settle(120)).toMatchObject({ visitors: 1, gross: 3 });
  });

  it('settles the same offline arrivals across unsplit and split opening intervals', async () => {
    const whole = setup();
    const split = setup();
    for (const s of [whole, split]) {
      s.park.isOpen = false;
      await s.service.setOpen('user', true);
    }
    await whole.settle(65);
    for (const time of [7, 15, 19, 20, 42, 65]) await split.settle(time);
    expect(whole.park.totalVisitors).toBe(3);
    expect(whole.park.totalAdmissionGold).toBe(3 * PARK_ADMISSION.offlineTicketPrice);
    expect(whole.park.level).toBe(1);
    expect(split.park.visitorDepartures).toEqual(whole.park.visitorDepartures);
    expect(split.currency.gold).toBe(whole.currency.gold);
    await whole.settle(7200);
    for (const time of [133, 136, 140, 164, 165, 180, 195, 200, 470, 1234, 7200]) {
      split.park.harborService = JSON.parse(JSON.stringify(split.park.harborService));
      await split.settle(time);
      if (time === 164) expect(split.park).toMatchObject({ level: 1, totalVisitors: 9 });
      if (time === 165) expect(split.park).toMatchObject({ level: 2, totalVisitors: 10 });
    }
    expect(split.park.harborService).toEqual(whole.park.harborService);
    expect(split.park.visitorDepartures).toEqual(whole.park.visitorDepartures);
    expect(split.park.totalAdmissionGold).toBe(whole.park.totalAdmissionGold);
    expect(split.currency.gold).toBe(whole.currency.gold);
  });

  it('restarts sailings on reopen without recharging remaining guests', async () => {
    const s = setup();
    s.park.isOpen = false;
    await s.service.setOpen('user', true);
    jest.setSystemTime(AT + 8000);
    const closed = await s.service.setOpen('user', false);
    expect(closed.harbor).not.toHaveProperty('openingElapsedSeconds');
    expect(s.park.harborService).not.toHaveProperty('firstSailingAt');
    jest.setSystemTime(AT + 12_000);
    const reopened = await s.service.setOpen('user', true);
    expect(reopened.harbor.openingElapsedSeconds).toBe(0);
    await stayOnlineUntil(s, 32_000);
    const withGuests = await s.service.setOpen('user', false);
    expect(withGuests.occupancy?.current).toBe(1);
    jest.setSystemTime(AT + 33_000);
    const resumed = await s.service.setOpen('user', true);
    expect(resumed.harbor.openingElapsedSeconds).toBe(0);
    jest.setSystemTime(AT + 38_000);
    expect((await s.service.getOperations('user')).occupancy?.current).toBe(1);
    jest.setSystemTime(AT + 53_000);
    expect((await s.service.getOperations('user')).occupancy?.current).toBe(2);
  });

  it('keeps harbor upgrades and the voyage independent in either write order', async () => {
    const s = setup();
    s.park.isOpen = false;
    s.park.level = 8;
    s.currency.gold = 20000;
    s.constructionStock.set('wood', 35);
    s.constructionStock.set('stone', 45);
    await s.service.setOpen('user', true);
    jest.setSystemTime(AT + 3000);
    const upgrade = await s.harbor.upgrade('user', 2);
    expect(upgrade.harbor.openingElapsedSeconds).toBe(3);
    jest.setSystemTime(AT + 10_000);
    const closed = await s.service.setOpen('user', false);
    expect(closed.totalVisitors).toBe(0);
    expect(closed.harbor.upgrade?.completesAt).toBe(new Date(AT + 903_000).toISOString());
    expect((await s.service.setOpen('user', true)).harbor.upgrade).toEqual(closed.harbor.upgrade);
  });

  it('applies no opening delay to legacy saves, malformed state or recovery admission', async () => {
    for (const firstSailingAt of [undefined, 'bad', AT + 60_000]) {
      const s = setup();
      if (firstSailingAt !== undefined) s.park.harborService = { firstSailingAt };
      expect((await s.settle(5)).visitors).toBe(1);
    }
    const recovery = setup();
    recovery.park.harborService = { firstSailingAt: AT };
    recovery.park.recoveryOpening = { dinosaurId: 'para', habitatId: 'grass', startedAt: AT };
    await recovery.settle(5);
    expect(recovery.park.recoveryIntroVisitors).toBe(1);
    expect(recovery.park.totalAdmissionGold).toBe(0);
  });

  it('keeps the first ferry operating during construction and charges a retried upgrade only once', async () => {
    const s = setup();
    await expect(s.harbor.upgrade('user', 2)).rejects.toThrow('파크 Lv.8');
    s.park.level = 8;
    s.currency.gold = 20000;
    s.constructionStock.set('wood', 35);
    s.constructionStock.set('stone', 45);
    await expect(s.harbor.upgrade('user', 3)).rejects.toThrow('직전 선착장 강화');
    await expect(s.harbor.upgrade('user', 2)).resolves.toMatchObject({
      harbor: {
        level: 1,
        shipCount: 1,
        shipSize: 'small',
        upgrade: {
          targetLevel: 2,
          costs: { gold: 12000, wood: 35, stone: 45 },
          completesAt: new Date(AT + 900_000).toISOString(),
          nextVisitorsPerMinute: 72,
        },
      },
    });
    await s.harbor.upgrade('user', 2);
    expect(s.tx.transaction.create).toHaveBeenCalledTimes(1);
    expect(s.tx.resourceInventory.updateMany).toHaveBeenCalledTimes(2);
    expect(s.currency.gold).toBe(8000);
    jest.setSystemTime(AT + 900_000);
    await expect(s.service.getOperations('user')).resolves.toMatchObject({
      harbor: { level: 2, shipCount: 2, visitorsPerMinute: 72 },
    });
    await s.harbor.upgrade('user', 2);
    expect(s.tx.resourceInventory.updateMany).toHaveBeenCalledTimes(2);
  });

  it('shows the material or gold shortage once the next harbor level is unlocked', async () => {
    const s = setup();
    s.park.level = 8;
    s.currency.gold = 12000;
    s.constructionStock.set('wood', 35);
    s.constructionStock.set('stone', 40);
    await expect(s.service.getOperations('user')).resolves.toMatchObject({
      harbor: { upgrade: { unavailableReason: '석재 5개 부족해요.' } },
    });
    s.currency.gold = 100;
    await expect(s.service.getOperations('user')).resolves.toMatchObject({
      harbor: { upgrade: { unavailableReason: '골드가 부족해요.' } },
    });
  });

  it('quotes the same vault and warehouse capacity requirements on the panel and direct upgrade', async () => {
    const s = setup();
    s.park.level = 15;
    s.park.harborService = { targetLevel: 2, completesAt: AT };
    const quote = async () => (await s.service.getOperations('user')).harbor.upgrade;

    const goldBlock = '파크 금고를 강화해 45,000골드를 보관하세요.';
    expect(await quote()).toMatchObject({ costs: { gold: 45000 }, unavailableReason: goldBlock });
    await expect(s.harbor.upgrade('user', 3)).rejects.toThrow(goldBlock);

    s.park.buildings.push({ ...building('vault', GOLD_VAULT_ID, 1, 1), level: 3 });
    s.currency.gold = 45000;
    const supplyBlock = '창고를 강화해 석재 140개를 보관하세요.';
    expect((await quote())?.unavailableReason).toBe(supplyBlock);
    await expect(s.harbor.upgrade('user', 3)).rejects.toThrow(supplyBlock);
    expect(s.tx.transaction.create).not.toHaveBeenCalled();

    s.park.buildings.push(building('warehouse', RESEARCH_STORAGE_ID, 1, 3));
    s.constructionStock.set('wood', 100);
    s.constructionStock.set('stone', 140);
    s.constructionStock.set('metal', 30);
    expect((await quote())?.unavailableReason).toBeNull();
    await s.harbor.upgrade('user', 3);
    await s.harbor.upgrade('user', 3);
    expect(s.currency.gold).toBe(0);
    expect(s.tx.transaction.create).toHaveBeenCalledTimes(1);
  });

  it('uses a shared builder slot until the harbor upgrade completes', async () => {
    const s = setup();
    s.park.level = 8;
    s.currency.gold = 12000;
    s.constructionStock.set('wood', 35);
    s.constructionStock.set('stone', 45);
    const underway = {
      ...building('lumber', 'production-lumberyard', 2, 3),
      status: BuildingStatus.CONSTRUCTING,
      completesAt: new Date(AT + 30_000),
    };
    s.park.buildings.push(underway);
    await expect(s.harbor.upgrade('user', 2)).rejects.toThrow('진행 중인 공사');
    expect(s.currency.gold).toBe(12000);
    s.park.buildings.pop();
    await s.harbor.upgrade('user', 2);
    await expect(assertParkBuilderSlot(s.tx as never, s.park, AT + 899_999, false)).rejects.toThrow(
      '진행 중인 공사',
    );
    await expect(
      assertParkBuilderSlot(s.tx as never, s.park, AT + 900_000, false),
    ).resolves.toBeUndefined();
  });

  it('settles only the higher arrival rate after the exact completion time across offline polls', async () => {
    const whole = setup();
    const split = setup();
    for (const s of [whole, split]) {
      Object.assign(s.park, busyHarborWorld(), {
        level: 10,
        harborService: { targetLevel: 2, completesAt: AT + 60_000 },
        onlineUntil: new Date(AT),
      });
    }
    await whole.settle(120);
    await split.settle(60);
    await split.settle(120);
    expect(whole.park).toMatchObject({ totalVisitors: 7, totalAdmissionGold: 21 });
    expect(split.park.totalVisitors).toBe(whole.park.totalVisitors);
    expect(split.park.visitorDepartures).toEqual(whole.park.visitorDepartures);
    expect(split.currency.gold).toBe(whole.currency.gold);
  });
});

describe('park dinosaur rides', () => {
  function ridingPark() {
    const s = setup();
    s.park.level = 3;
    s.park.leaderId = 'mateo';
    const station = building('station', PARK_DINOSAUR_RIDES.buildingTypeId, 14, 14);
    s.park.roadLayout = null;
    s.park.buildings.push(station);
    const venue: ParkRideVenue = {
      id: 'ride',
      parkId: s.park.id,
      buildingId: station.id,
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
    };
    s.park.rideVenues.push(venue);
    const ticket = 6;
    return { ...s, venue, ticket };
  }

  it('recovers the first 600 gold from 100 completed Para rides for 2,000 online visitors', async () => {
    const s = ridingPark();
    s.park.onlineUntil = new Date(AT + 3 * 3600_000);
    await s.settle(10_000);
    expect(s.park.totalVisitors).toBe(2000);
    expect(s.venue.totalGold).toBe(594);
    await s.settle(10_029);
    expect(s.venue.totalGold).toBe(594);
    await s.settle(10_030);
    expect(s.venue.totalRiders).toBe(100);
    expect(s.venue.totalGold).toBe(PARK_DINOSAUR_RIDES.firstConstructionGold);
  });

  it('takes payment after the ride and keeps admissions and paid guests separate', async () => {
    const s = ridingPark();
    const baseline = ridingPark();
    baseline.park.leaderId = 'alex';
    expect(await s.settle(100)).toMatchObject({
      visitors: 20,
      gross: 20 * PARK_ADMISSION.ticketPrice,
      rideGold: 0,
    });
    expect(s.venue.pendingReadyAt).toEqual(new Date(AT + 130_000));
    expect(await s.settle(129)).toMatchObject({ rideGold: 0 });
    expect(await s.settle(130)).toMatchObject({ rideGold: s.ticket });
    await baseline.settle(130);
    expect(s.park.totalVisitors).toBe(baseline.park.totalVisitors);
    expect(s.park.totalAdmissionGold).toBe(baseline.park.totalAdmissionGold);
    expect(s.currency.gold).toBe(baseline.currency.gold + s.ticket);
    expect(s.venue).toMatchObject({ totalRiders: 1, totalGold: s.ticket, pendingReadyAt: null });
    expect(s.tx.transaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ amount: s.ticket, reason: '공룡 탑승료' }),
    });
    expect(await s.settle(130)).toMatchObject({ rideGold: 0 });
    expect(s.venue.totalRiders).toBe(1);
    expect(baseline.venue.totalRiders).toBe(0);
  });

  it('produces the same ride and admission totals across offscreen settlement partitions', async () => {
    const whole = ridingPark();
    const split = ridingPark();
    for (const s of [whole, split]) {
      s.park.onlineUntil = new Date(AT + 125_000);
      s.currency.gold = 24_350;
    }
    await whole.settle(960);
    for (let end = 17; end < 960; end += 17) await split.settle(end);
    await split.settle(960);
    expect(whole.venue.totalRiders).toBeGreaterThan(0);
    expect(whole.currency.gold).toBeLessThanOrEqual(25_000);
    expect(split.venue).toEqual(whole.venue);
    expect(split.currency.gold).toBe(whole.currency.gold);
    expect(split.park.totalVisitors).toBe(whole.park.totalVisitors);
    expect(split.park.totalAdmissionGold).toBe(whole.park.totalAdmissionGold);
    expect(split.park.visitorRemainder).toBeCloseTo(whole.park.visitorRemainder, 8);
  });

  it('cancels an uncompleted ride after closure, disconnection or animal withdrawal', async () => {
    for (const update of [
      (park: ReturnType<typeof setup>['park']) => {
        park.isOpen = false;
      },
      (park: ReturnType<typeof setup>['park']) => {
        park.roadLayout = [];
      },
      (park: ReturnType<typeof setup>['park']) => {
        park.dinosaurs[0].isInPark = false;
      },
      (park: ReturnType<typeof setup>['park']) => {
        park.dinosaurs[0].hunger = 61;
      },
    ]) {
      const s = ridingPark();
      await s.settle(100);
      expect(s.venue.pendingReadyAt).toBeTruthy();
      update(s.park);
      await s.settle(130);
      expect(s.venue).toMatchObject({ totalRiders: 0, totalGold: 0, pendingReadyAt: null });
    }
  });

  it('keeps rides operating past eight hours without a heartbeat at the old cutoff', async () => {
    const eightHours = 8 * 3600;
    const whole = ridingPark();
    const split = ridingPark();
    for (const s of [whole, split]) {
      s.park.level = 10;
      s.park.onlineUntil = new Date(AT);
      // The twentieth paid admission arrives after 646.88s.
      s.park.economySettledAt = new Date(AT + (eightHours - 635) * 1000);
      s.park.dinosaurs[0].lastFedAt = s.park.economySettledAt;
    }
    await whole.settle(eightHours + 60);
    await split.settle(eightHours);
    await split.settle(eightHours + 60);
    expect(whole.venue.totalRiders).toBeGreaterThan(0);
    expect(split.venue).toEqual(whole.venue);
    expect(split.currency.gold).toBe(whole.currency.gold);
  });

  it('checks the animal’s welfare at exactly the checkout timestamp', async () => {
    const s = ridingPark();
    s.park.dinosaurs[0].hunger = PARK_DINOSAUR_RIDES.maxHunger;
    s.park.dinosaurs[0].lastFedAt = new Date(AT + (130 - 720) * 1000);
    await s.settle(100);
    expect(s.venue.pendingReadyAt).toEqual(new Date(AT + 130_000));
    await s.settle(131);
    expect(s.venue).toMatchObject({ totalRiders: 0, totalGold: 0, pendingReadyAt: null });
  });
});

describe('authored park roads', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(AT));
  afterEach(() => jest.useRealTimers());

  it('authorizes construction and roads only in the purchased bump or the original rectangle', async () => {
    const s = setup();
    const earlyParcel = { x: 20, y: 7, width: 4, height: 4 };
    s.park.earlyParcel = earlyParcel;
    const parcelTile = { x: 20, y: 8 };
    const unownedTile = { x: 20, y: 6 };
    expect(s.service.positionFree(s.park, null, 20, 7, 'production-lumberyard')).toBe(true);
    expect(s.service.positionFree(s.park, null, 20, 6, 'production-lumberyard')).toBe(false);
    const edited = await s.service.editRoads('user', { add: [parcelTile], remove: [] });
    expect(edited.earlyParcel).toEqual(earlyParcel);
    expect(s.park.roadLayout).toContainEqual(parcelTile);
    await expect(s.service.editRoads('user', { add: [unownedTile], remove: [] })).rejects.toThrow(
      '보유 부지',
    );
  });

  it('seeds the visible starter network once and persists a deliberate empty layout', async () => {
    const s = setup();
    const seed = admissionSnapshot(s.park, AT).pathTiles;
    const initial = await s.service.getOperations('user');
    expect(initial).toMatchObject({ roadsAuthored: true, pathTiles: seed, visitorsPerMinute: 12 });
    expect(s.park.roadLayout).toEqual(seed);
    const empty = await s.service.editRoads('user', { add: [], remove: initial.pathTiles });
    expect(empty).toMatchObject({
      roadsAuthored: true,
      pathTiles: [],
      visitorsPerMinute: 0,
      capacity: 0,
    });
    expect(s.park.roadLayout).toEqual([]);
    expect(await s.service.getOperations('user')).toMatchObject({
      roadsAuthored: true,
      pathTiles: [],
    });
    expect(s.currency.gold).toBe(10_000);
  });

  it('does not freeze an empty network before the starter facilities are ready', async () => {
    const s = setup();
    const buildings = s.park.buildings;
    s.park.buildings = [];
    expect(await s.service.getOperations('user')).toMatchObject({
      roadsAuthored: false,
      pathTiles: [],
    });
    expect(s.park.roadLayout).toBeUndefined();
    s.park.buildings = buildings;
    expect(await s.service.getOperations('user')).toMatchObject({ roadsAuthored: true });
  });

  it('extends and disconnects a drawn loop using only authored tiles and resumes after repair', async () => {
    const s = setup();
    const initial = await s.service.getOperations('user');
    const originalCoordinates = new Set(initial.pathTiles.map(({ x, y }) => `${x},${y}`));
    const frontage = [
      ...[7, 8, 9, 10, 11].map((x) => ({ x, y: 7 })),
      ...[8, 9, 10, 11].map((y) => ({ x: 11, y })),
      ...[7, 8, 9, 10].map((x) => ({ x, y: 11 })),
      ...[8, 9, 10].map((y) => ({ x: 7, y })),
    ];
    const added = frontage.filter(({ x, y }) => !originalCoordinates.has(`${x},${y}`));
    const loop = await s.service.editRoads('user', { add: added, remove: [] });
    expect(loop.capacity).toBe(initial.capacity);
    const [exhibit] = loop.admission!.exhibits;
    expect(exhibit.viewingTiles).toHaveLength(12);
    expect(exhibit.viewingRoutes).toHaveLength(1);
    const [route] = exhibit.viewingRoutes!;
    expect(route.viewingPath).toHaveLength(15);
    expect(route.arrivalPath.at(-1)).toEqual(route.viewingPath[0]);
    expect(route.viewingPath.at(-1)).toEqual(route.departurePath[0]);
    expect(route.departurePath.at(-1)).toEqual(route.arrivalPath[0]);
    expect(new Set(loop.pathEdges?.map(getSafariBarrierEdgeKey)).size).toBe(loop.pathEdges?.length);
    const gateExit = route.arrivalPath[0];
    const disconnected = await s.service.editRoads('user', { add: [], remove: [gateExit] });
    expect(disconnected.pathTiles).toHaveLength(loop.pathTiles.length - 1);
    expect(disconnected.capacity).toBe(0);
    expect(disconnected.admission?.exhibits).toHaveLength(0);
    const repaired = await s.service.editRoads('user', { add: [gateExit], remove: [] });
    expect(repaired.capacity).toBe(initial.capacity);
    expect(repaired.admission?.exhibits[0].viewingTiles).toHaveLength(12);
  });

  it('rejects mixed valid and overlapping additions while repeated edits stay idempotent', async () => {
    const s = setup();
    const initial = await s.service.getOperations('user');
    const free = { x: 3, y: 3 };
    const occupied = { x: 9, y: 9 };
    expect(initial.roadBlockedTiles).toContainEqual(occupied);
    await expect(
      s.service.editRoads('user', { add: [free, occupied], remove: [] }),
    ).rejects.toThrow('겹치지');
    expect(s.park.roadLayout).toEqual(initial.pathTiles);
    const once = await s.service.editRoads('user', { add: [free], remove: [] });
    const twice = await s.service.editRoads('user', { add: [free], remove: [] });
    expect(once.pathTiles).toEqual(twice.pathTiles);
    expect(once.pathTiles).toContainEqual(free);
    expect(s.service.positionFree(s.park, null, free.x, free.y)).toBe(false);
    await expect(s.service.editRoads('user', { add: [free], remove: [free] })).rejects.toThrow(
      '같은 칸',
    );
    expect(s.currency.gold).toBe(10_000);
  });
});

describe('park shuttle operations', () => {
  const oneBus = { busCount: 1, departureIntervalSeconds: 30 } as const;
  const twoBuses = { ...oneBus, busCount: 2 };

  beforeEach(() => jest.useFakeTimers().setSystemTime(AT));
  afterEach(() => jest.useRealTimers());

  function midwayPark() {
    const s = setup();
    s.park.level = 10;
    s.park.firstVisitorsRewarded = true;
    s.park.buildings.push(building('far', 'habitat-grassland', 2, 2));
    s.park.dinosaurs.push({ ...dinosaur('trike', 'triceratops'), positionX: 3, positionY: 3 });
    s.currency.gold = 20_000;
    return s;
  }

  it('requires the midway level, connected exhibits and enough gold for a bus purchase', async () => {
    const s = setup();
    await expect(s.shuttle.buyVehicle('user', 'request')).rejects.toThrow('파크 Lv.10');
    s.park.level = 10;
    await expect(s.shuttle.buyVehicle('user', 'request')).rejects.toThrow('전시를 2곳');
    const eligible = midwayPark();
    eligible.currency.gold = 5_999;
    await expect(eligible.shuttle.buyVehicle('user', 'request')).rejects.toThrow('골드가 부족');
    expect(eligible.currency.gold).toBe(5_999);
    expect(eligible.park.shuttleService).toBeUndefined();
    expect(eligible.tx.transaction.create).not.toHaveBeenCalled();
  });

  it('charges once per purchase and rejects assignment beyond the number of purchased buses', async () => {
    const s = midwayPark();
    expect((await s.shuttle.buyVehicle('user', 'request')).shuttle).toMatchObject({
      ownedBusCount: 1,
      unassignedBusCount: 1,
      destinations: [{ exhibitId: 'far', distance: 15 }],
    });
    await s.shuttle.buyVehicle('user', 'request');
    expect(s.currency.gold).toBe(14_000);
    expect(s.tx.transaction.create).toHaveBeenCalledTimes(1);
    expect(s.tx.transaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        amount: -6_000,
        balanceAfter: 14_000,
        reason: '셔틀버스 구매',
      }),
    });
    await expect(s.shuttle.setRoute('user', 'far', twoBuses)).rejects.toThrow('차량을 회수');
    await expect(s.shuttle.setRoute('user', 'grass', oneBus)).rejects.toThrow('먼 전시');

    await s.shuttle.setRoute('user', 'far', oneBus);
    s.park.dinosaurs.pop();
    expect((await s.service.getOperations('user')).shuttle?.destinations[0].route).toMatchObject({
      status: 'disconnected',
      estimate: null,
    });
    const released = await s.shuttle.setRoute('user', 'far', { ...oneBus, busCount: 0 });
    expect(released.shuttle).toMatchObject({
      unlocked: false,
      ownedBusCount: 1,
      unassignedBusCount: 1,
      destinations: [],
    });
  });

  it('reduces the distant exhibit travel penalty and adds settled upkeep only while operating', async () => {
    const s = midwayPark();
    const control = midwayPark();
    const before = await s.service.getOperations('user');
    const path = before.admission!.exhibits.find(({ id }) => id === 'far')!.visitorPath!;
    const edges = new Set(before.pathEdges?.map(getSafariBarrierEdgeKey));
    expect(
      path.slice(1).every((to, i) => edges.has(getSafariBarrierEdgeKey({ from: path[i], to }))),
    ).toBe(true);
    await s.shuttle.buyVehicle('user', 'first');
    await s.shuttle.buyVehicle('user', 'second');
    const after = await s.shuttle.setRoute('user', 'far', twoBuses);
    const route = after.shuttle!.destinations[0].route!;
    expect(route.status).toBe('running');
    expect(route.estimate).toMatchObject({ departureIntervalSeconds: 42, hourlyGold: 172 });
    expect(after.hourlyMaintenance - before.hourlyMaintenance).toBe(172);
    expect(
      after.admission!.exhibits.find(({ id }) => id === 'far')!.satisfactionPercent,
    ).toBeGreaterThan(
      before.admission!.exhibits.find(({ id }) => id === 'far')!.satisfactionPercent,
    );
    expect(after.admission!.exhibits.find(({ id }) => id === 'grass')).toEqual(
      before.admission!.exhibits.find(({ id }) => id === 'grass'),
    );
    expect(after.visitorsPerMinute).toBe(before.visitorsPerMinute);
    expect(after.occupancy?.capacity).toBe(before.occupancy?.capacity);

    s.park.onlineUntil = control.park.onlineUntil = new Date(AT + 60_000);
    const operating = await s.settle(60);
    const withoutBus = await control.settle(60);
    expect(operating.maintenance - withoutBus.maintenance).toBeGreaterThanOrEqual(2);
    expect(operating.gross).toBe(withoutBus.gross);
    jest.setSystemTime(AT + 60_000);
    const closed = await s.service.setOpen('user', false);
    await control.service.setOpen('user', false);
    expect(closed.shuttle?.destinations[0].route?.status).toBe('closed');
    expect(closed.hourlyMaintenance).toBe(before.hourlyMaintenance);
    s.park.onlineUntil = control.park.onlineUntil = new Date(AT + 3_660_000);
    expect((await s.settle(3660)).maintenance).toBe((await control.settle(3660)).maintenance);
  });
});

describe('entrance orientation', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(AT));
  afterEach(() => jest.useRealTimers());

  it('persists a corner rotation without moving the gate and reroutes visitors to its new exit', async () => {
    const s = setup();
    const entrance = s.park.buildings.find(({ id }) => id === 'gate')!;
    Object.assign(entrance, { positionX: 16, positionY: 16 });

    expect((await s.service.getOperations('user')).entrance).toMatchObject({ side: 'bottom' });
    expect(admissionSnapshot(s.park, AT).visitorPaths.get('grass')?.[0]).toEqual({ x: 18, y: 15 });

    await s.service.editRoads('user', {
      add: [
        ...[13, 14, 15, 16, 17].map((x) => ({ x, y: 15 })),
        ...[16, 17, 18].map((y) => ({ x: 15, y })),
      ],
      remove: [],
    });
    const rotated = await s.service.moveEntrance('user', 16, 16, 'right');
    expect(rotated.entrance).toMatchObject({ x: 16, y: 16, side: 'right' });
    expect(entrance.entranceSide).toBe('right');
    expect(admissionSnapshot(s.park, AT).visitorPaths.get('grass')?.[0]).toEqual({ x: 15, y: 18 });
    expect((await s.service.getOperations('user')).entrance).toMatchObject({ side: 'right' });

    const legacySamePlot = await s.service.moveEntrance('user', 16, 16);
    expect(legacySamePlot.entrance).toMatchObject({ side: 'right' });
    const legacyOtherPlot = await s.service.moveEntrance('user', 11, 16);
    expect(legacyOtherPlot.entrance).toMatchObject({ x: 11, y: 16, side: 'bottom' });
    expect(entrance.entranceSide).toBe('bottom');
  });

  it('rejects a direction that does not touch the boundary at the chosen plot', async () => {
    const s = setup();
    await expect(s.service.moveEntrance('user', 11, 16, 'right')).rejects.toThrow(
      '선택한 방향이 파크 테두리에 닿지 않아요.',
    );
    expect(s.tx.building.update).not.toHaveBeenCalled();
  });

  it('rejects rotating an open park onto an obstructed exit', async () => {
    const s = setup();
    const entrance = s.park.buildings.find(({ id }) => id === 'gate')!;
    Object.assign(entrance, { positionX: 16, positionY: 16, entranceSide: 'bottom' });
    s.park.buildings.push(building('obstacle', 'amenity-bench', 15, 18));

    expect(admissionSnapshot(s.park, AT).canOpen).toBe(true);
    await expect(s.service.moveEntrance('user', 16, 16, 'right')).rejects.toThrow(
      '방문객 길이 이어지는 위치로 옮겨주세요.',
    );
    expect(s.tx.building.update).not.toHaveBeenCalled();
  });

  it('protects the safari lane when rotating the gate with the park closed', async () => {
    const s = setup();
    const entrance = s.park.buildings.find(({ id }) => id === 'gate')!;
    Object.assign(entrance, { positionX: 16, positionY: 16, entranceSide: 'bottom' });
    s.park.isOpen = false;
    s.park.safariLayout = { path: [{ x: 15, y: 18 }] };

    await expect(s.service.moveEntrance('user', 16, 16, 'right')).rejects.toThrow(
      '입구 안쪽 통로는 사파리 울타리와 지프길을 피해주세요.',
    );
    expect(s.tx.building.update).not.toHaveBeenCalled();
  });

  it('suggests a new gate location with an exit outside the safari after park expansion', async () => {
    const s = setup();
    s.park.gridSizeX = 28;
    s.park.gridSizeY = 28;
    s.park.isOpen = false;
    const layout = emptySafariLayout();
    layout.zones.herbivore.tiles = Array.from({ length: 9 }, (_, i) => ({
      x: 12 + (i % 3),
      y: 21 + Math.floor(i / 3),
    }));
    s.park.safariLayout = { layout: JSON.parse(JSON.stringify(layout)) };

    const { suggestedEntrance } = await s.service.getOperations('user');
    expect(suggestedEntrance).toEqual({ x: 9, y: 24 });
    const moved = await s.service.moveEntrance('user', suggestedEntrance!.x, suggestedEntrance!.y);
    expect(moved.entrance).toMatchObject({ x: 9, y: 24, side: 'bottom' });
  });
});

describe('server admission settlement', () => {
  it('keeps new tickets at 3 gold across level changes without repricing past sales', async () => {
    const s = setup();
    s.park.level = 5;
    s.park.firstVisitorsRewarded = true;
    s.park.totalVisitors = 100;
    s.park.totalAdmissionGold = 1_700;

    await expect(s.settle(60)).resolves.toMatchObject({ visitors: 12, gross: 36 });
    s.park.level = 6;
    const operations = await s.service.readOperationsInTransaction(s.tx as never, 'user');
    expect(operations.ticketPrice).toBe(3);
    await expect(s.settle(120)).resolves.toMatchObject({ visitors: 12, gross: 36 });
    s.park.level = 9;
    await expect(s.settle(180)).resolves.toMatchObject({ visitors: 12, gross: 36 });
    s.park.level = 15;
    await expect(s.settle(240)).resolves.toMatchObject({ visitors: 12, gross: 36 });
    s.park.level = 16;
    await expect(s.settle(300)).resolves.toMatchObject({ visitors: 12, gross: 36 });
    s.park.level = 30;
    await expect(s.settle(360)).resolves.toMatchObject({ visitors: 12, gross: 36 });
    await expect(s.settle(360)).resolves.toMatchObject({ visitors: 0, gross: 0 });
    expect(s.park).toMatchObject({ totalVisitors: 172, totalAdmissionGold: 1916 });
    expect(s.park.visitorDepartures).toHaveLength(24);
    expect(
      s.tx.transaction.create.mock.calls
        .map(([{ data }]) => data)
        .filter(({ reason }) => reason === '방문객 입장료')
        .map(({ amount }) => amount),
    ).toEqual([36, 36, 36, 36, 36, 36]);
  });

  it('keeps a full vault spendable across polling and resumes only after a new expense', async () => {
    const whole = setup();
    const split = setup();
    for (const s of [whole, split]) {
      s.park.level = 6;
      s.park.firstVisitorsRewarded = true;
      s.park.onlineUntil = new Date(AT + 300_000);
      s.currency.gold = 25_000;
    }
    await whole.settle(24 * 3600);
    await split.settle(90);
    await split.settle(300);
    for (const second of [3600, 28_800, 29_100, 86_400]) await split.settle(second);
    expect(whole.park.totalVisitors).toBe(0);
    expect(whole.park.totalAdmissionGold).toBe(0);
    expect(whole.park.visitorDepartures).toHaveLength(0);
    expect(whole.currency.gold).toBe(25_000);
    expect(split.currency.gold).toBe(whole.currency.gold);
    expect(split.park.totalAdmissionGold).toBe(whole.park.totalAdmissionGold);
    expect(split.park.totalVisitors).toBe(whole.park.totalVisitors);
    for (const s of [whole, split]) {
      s.currency.gold -= 1_000;
      s.park.onlineUntil = new Date(AT + 86_460_000);
      s.park.dinosaurs[0].lastFedAt = new Date(AT + 86_400_000);
      expect(await s.settle(86_405)).toMatchObject({ visitors: 1, gross: 3 });
    }
  });

  it('records marine observation only once, after paid admissions reach a researched and safe exhibit', async () => {
    const s = setup();
    s.park.buildings.push(building('aquarium', 'habitat-marine-aquarium', 3, 7));
    s.park.dinosaurs.push({ ...dinosaur('aquatic', 'plesiosaurus'), positionX: 4, positionY: 8 });

    await s.settle(45);
    expect(s.park.totalVisitors).toBeGreaterThan(0);
    expect(s.storyFlags.has(MARINE_OBSERVATION_FLAG)).toBe(false);

    s.park.technologyResearch = [
      { technologyId: 'care-marine', level: 1, completesAt: new Date(AT + 45_000) },
    ];
    await s.settle(90);
    expect(s.storyFlags.has(MARINE_OBSERVATION_FLAG)).toBe(false);
    expect(s.tx.greatFigureActivity.createMany).not.toHaveBeenCalled();

    s.park.buildings.push({
      ...building('security', 'operation-security-center', 3, 3),
      createdAt: new Date(AT + 90_000),
    });
    const previous = s.park.totalVisitors;
    await s.settle(180);
    expect(s.park.totalVisitors).toBeGreaterThan(previous);
    expect(s.storyFlags.has(MARINE_OBSERVATION_FLAG)).toBe(true);
    expect(s.tx.greatFigureActivity.createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        { userId: 'user', key: 'career-safe-center-level', subjectId: '1' },
        { userId: 'user', key: 'career-safe-species', subjectId: 'plesiosaurus' },
      ]),
      skipDuplicates: true,
    });

    await s.settle(300);
    expect(s.tx.storyFlag.createMany).toHaveBeenCalledTimes(1);
  });

  it('records paid observation only when a watched dinosaur uses a habitat extension', async () => {
    const s = setup();
    s.park.level = 18;
    s.park.buildings.find(({ id }) => id === 'grass')!.habitatTiles = [{ x: 3, y: 1 }];
    await s.settle(45);
    expect(s.park.totalVisitors).toBeGreaterThan(0);
    expect(s.storyFlags.has(EXPANDED_HABITAT_OBSERVATION_FLAG)).toBe(false);

    s.park.dinosaurs[0].positionX = 11;
    s.park.isOpen = false;
    await s.settle(90);
    expect(s.storyFlags.has(EXPANDED_HABITAT_OBSERVATION_FLAG)).toBe(false);

    s.park.isOpen = true;
    await s.settle(180);
    expect(s.storyFlags.has(EXPANDED_HABITAT_OBSERVATION_FLAG)).toBe(true);
    expect(s.storyFlags.has(growthExpandedExhibitFlag('grass'))).toBe(true);
    expect(s.storyFlags.has(growthPaidSpeciesFlag('parasaurolophus'))).toBe(true);
  });

  it('records both operations milestones reached together with valid exhibits, even after attendance drops', async () => {
    const s = setup();
    s.park.buildings.find(({ id }) => id === 'gate')!.level = 3;
    s.park.level = 6;
    s.park.firstVisitorsRewarded = true;
    s.park.onlineUntil = new Date(AT + 120_000);
    const cutoff = 8 * 3600 + 120;
    s.park.buildings.push(
      building('hybrid', 'habitat-hybrid-zone', 13, 5),
      building('second-grass', 'habitat-grassland', 5, 4),
      building('third-grass', 'habitat-grassland', 13, 10),
    );
    s.park.dinosaurs.push(
      { ...dinosaur('hybrid', 'stegoceratops'), positionX: 13, positionY: 5 },
      { ...dinosaur('trike', 'triceratops'), positionX: 6, positionY: 5 },
      { ...dinosaur('igua', 'iguanodon'), positionX: 14, positionY: 11 },
    );

    for (const dino of s.park.dinosaurs) dino.lastFedAt = s.park.economySettledAt;
    await s.settle(cutoff + 120);
    expect(s.park.visitorDepartures).toHaveLength(0);
    expect(s.tx.storyFlag.createMany).toHaveBeenCalledWith({
      data: [
        ...[3, 4].map(connectedExhibitsGrowthFlag),
        ...['grass', 'hybrid', 'second-grass', 'third-grass'].map(
          (id) => `story-exhibit-paid:${id}`,
        ),
        ...s.park.dinosaurs.map(({ speciesId }) => growthPaidSpeciesFlag(speciesId)),
        ...([6, 7] as const).map((stage) => PARK_GROWTH_OPERATIONS_MILESTONES[stage].flagId),
      ].map((flagId) => ({
        userId: 'user',
        flagId,
        value: true,
      })),
      skipDuplicates: true,
    });
  });

  it('retains operations attained after reaching Lv.8 through exploration without repeating writes', async () => {
    const s = setup();
    s.park.buildings.find(({ id }) => id === 'gate')!.level = 4;
    s.park.level = 8;
    s.park.firstVisitorsRewarded = true;
    s.park.buildings.push(
      building('hybrid', 'habitat-hybrid-zone', 13, 5),
      building('second-grass', 'habitat-grassland', 5, 4),
      building('third-grass', 'habitat-grassland', 13, 10),
    );
    s.park.dinosaurs.push(
      { ...dinosaur('hybrid', 'stegoceratops'), positionX: 13, positionY: 5 },
      { ...dinosaur('trike', 'triceratops'), positionX: 6, positionY: 5 },
      { ...dinosaur('igua', 'iguanodon'), positionX: 14, positionY: 11 },
    );

    const priorFlag = PARK_GROWTH_OPERATIONS_MILESTONES[6].flagId;
    const newFlag = PARK_GROWTH_OPERATIONS_MILESTONES[7].flagId;
    s.storyFlags.add(priorFlag);
    await s.settle(120);
    expect(s.park.visitorDepartures).toHaveLength(72);
    const exhibitFlags = [
      ...[3, 4].map(connectedExhibitsGrowthFlag),
      ...['grass', 'hybrid', 'second-grass', 'third-grass'].map((id) => `story-exhibit-paid:${id}`),
      ...s.park.dinosaurs.map(({ speciesId }) => growthPaidSpeciesFlag(speciesId)),
    ];
    expect(s.tx.storyFlag.createMany).toHaveBeenCalledWith({
      data: [...exhibitFlags, newFlag].map((flagId) => ({
        userId: 'user',
        flagId,
        value: true,
      })),
      skipDuplicates: true,
    });
    await s.settle(130);
    s.park.isOpen = false;
    await s.settle(251);
    expect(s.park.visitorDepartures).toHaveLength(0);
    expect(s.storyFlags).toEqual(new Set([priorFlag, newFlag, ...exhibitFlags]));
    expect(s.tx.storyFlag.createMany).toHaveBeenCalledTimes(1);
  });

  it('does not award growth for attendees remaining when a park has already closed', async () => {
    const s = setup();
    s.park.level = 6;
    s.park.isOpen = false;
    s.park.buildings.push(
      building('hybrid', 'habitat-hybrid-zone', 13, 5),
      building('second-grass', 'habitat-grassland', 5, 4),
    );
    s.park.dinosaurs.push(
      { ...dinosaur('hybrid', 'stegoceratops'), positionX: 13, positionY: 5 },
      { ...dinosaur('trike', 'triceratops'), positionX: 6, positionY: 5 },
    );
    s.park.visitorDepartures = Array(50).fill(AT + 60_000);

    await s.settle(1);
    expect(s.park.visitorDepartures).toHaveLength(50);
    expect(s.tx.storyFlag.createMany).not.toHaveBeenCalled();
  });

  it('retains the original habitat completion boundary after settling the build', async () => {
    const s = setup();
    const hour = 3_600_000;
    const habitat = s.park.buildings.find(({ id }) => id === 'grass')!;
    habitat.status = 'CONSTRUCTING';
    habitat.completesAt = new Date(AT + hour);
    s.park.technologyResearch = [{ technologyId: 'care-adaptation', completesAt: new Date(AT) }];
    await s.settle(7_200);
    expect(habitat.status).toBe('ACTIVE');
    expect(habitat.completesAt).toBeNull();
    expect(s.park.dinosaurs[0].careProgress).toEqual({ at: AT + 2 * hour, savedMs: 72_000 });
    expect(currentDinosaurState(s.park.dinosaurs[0], AT + 2 * hour, s.park)).toMatchObject({
      hunger: 9,
    });
  });

  it('settles with identical earnings and visitors over the shifted decay boundaries', async () => {
    const whole = setup();
    const split = setup();
    for (const { park } of [whole, split]) {
      park.dinosaurs[0].happiness = 20;
      park.dinosaurs[0].hunger = 79;
      park.technologyResearch = [
        { technologyId: 'care-adaptation', completesAt: new Date(AT + 300_000) },
      ];
    }
    await whole.settle(3_600);
    for (const time of [300, 729, 1_455, 1_812, 2_100, 3_600]) await split.settle(time);
    expect(split.park.totalVisitors).toBe(whole.park.totalVisitors);
    expect(split.currency.gold).toBe(whole.currency.gold);
    expect(split.park.visitorRemainder).toBeCloseTo(whole.park.visitorRemainder, 7);
  });
  it('settles paid visitors once, keeps fractional residue, and awards the first ten XP once without moving existing borders', async () => {
    const s = setup();
    await s.settle(50);
    expect(s.park.totalVisitors).toBe(10);
    expect(s.park.totalAdmissionGold).toBe(10 * PARK_ADMISSION.ticketPrice);
    expect(s.park.firstVisitorsRewarded).toBe(true);
    expect(s.park.level).toBe(2);
    expect(s.park.gridSizeX).toBe(20);
    const cash = s.currency.gold;
    await s.settle(50);
    expect(s.currency.gold).toBe(cash);
    expect(s.park.exp).toBe(0);
    await s.settle(51);
    expect(s.park.visitorRemainder).toBeCloseTo(0.2);
    expect(s.park.totalVisitors).toBe(10);
    expect(s.tx.$queryRaw).toHaveBeenCalled();
  });
  it('keeps settlement time monotonic when an older concurrent request reaches the lock later', async () => {
    const s = setup();
    await s.settle(60);
    const cash = s.currency.gold;
    const visitors = s.park.totalVisitors;
    await s.settle(30);
    expect(s.park.economySettledAt).toEqual(new Date(AT + 60000));
    expect(s.park.totalVisitors).toBe(visitors);
    expect(s.currency.gold).toBe(cash);
    await s.settle(61);
    expect(s.park.totalVisitors).toBe(12);
  });

  it('replaces departing guests with arrivals at the same time while keeping occupancy within 24', async () => {
    const s = setup();
    expect(await s.settle(120)).toMatchObject({
      visitors: 24,
      gross: 24 * PARK_ADMISSION.ticketPrice,
    });
    expect(s.park.visitorDepartures).toHaveLength(24);
    expect(s.park.visitorDepartures[0]).toBe(AT + 125000);
    expect((await s.settle(124)).visitors).toBe(0);
    expect(await s.settle(125)).toMatchObject({ visitors: 1, gross: PARK_ADMISSION.ticketPrice });
    expect(s.park.visitorDepartures).toHaveLength(24);
    expect(s.park.visitorDepartures[0]).toBe(AT + 130000);
    expect(s.park.visitorDepartures[s.park.visitorDepartures.length - 1]).toBe(AT + 245000);
  });

  it('drains stored visitors when closed, and no new tickets or queued traffic appear', async () => {
    const s = setup();
    await s.settle(60);
    s.park.isOpen = false;
    expect(s.park.visitorDepartures).toHaveLength(12);
    expect(await s.settle(125)).toMatchObject({ visitors: 0, gross: 0 });
    expect(s.park.visitorDepartures).toHaveLength(11);
    expect(await s.settle(180)).toMatchObject({ visitors: 0, gross: 0 });
    expect(s.park.visitorDepartures).toHaveLength(0);
    s.park.isOpen = true;
    expect(await s.settle(185)).toMatchObject({ visitors: 1, gross: PARK_ADMISSION.ticketPrice });
    expect(s.park.visitorDepartures).toEqual([AT + 305000]);
  });

  it('lets visitors leave while a full vault blocks new admissions', async () => {
    const s = setup();
    await s.settle(120);
    s.currency.gold = 25000;
    expect(await s.settle(125)).toMatchObject({ visitors: 0, gross: 0 });
    expect(s.park.visitorDepartures).toHaveLength(23);
    expect(s.park.visitorRemainder).toBe(0);
  });

  it('resumes admission above the initial gold cap when the vault upgrade becomes effective', async () => {
    const withVault = () => {
      const s = setup();
      s.currency.gold = 25_000;
      s.park.buildings.push({
        ...building('vault', GOLD_VAULT_ID, 2, 2),
        status: 'UPGRADING',
        level: 2,
        completesAt: new Date(AT + 60_000),
      });
      return s;
    };
    const single = withVault();
    const separate = withVault();
    await single.settle(120);
    expect(await separate.settle(60)).toMatchObject({ visitors: 0, gross: 0 });
    expect((await separate.settle(120)).visitors).toBeGreaterThan(0);
    expect(separate.park.totalAdmissionGold).toBe(single.park.totalAdmissionGold);
    expect(separate.currency.gold).toBe(single.currency.gold);
    expect(separate.currency.gold).toBeGreaterThan(25_000);
    expect(getResearchFacilityUpgrade(GOLD_VAULT_ID, 2)!.effect).toBeGreaterThan(
      separate.currency.gold,
    );
  });

  it('honors existing visitors when an exhibit becomes unavailable and never bills rejected traffic', async () => {
    const s = setup();
    s.park.buildings.find(({ id }) => id === 'gate')!.level = 2;
    const extra = building('hybrid', 'habitat-hybrid-zone', 13, 5);
    s.park.buildings.push(extra);
    const stego = { ...dinosaur('stego', 'stegoceratops'), positionX: 13, positionY: 5 };
    s.park.dinosaurs.push(stego);
    expect(await s.settle(120)).toMatchObject({
      visitors: 44,
      gross: 44 * PARK_ADMISSION.ticketPrice,
    });
    stego.isInPark = false;
    expect(await s.settle(175)).toMatchObject({ visitors: 0, gross: 0 });
    expect(s.park.visitorDepartures).toHaveLength(24);
    expect(await s.settle(180)).toMatchObject({ visitors: 1, gross: PARK_ADMISSION.ticketPrice });
    expect(s.park.visitorDepartures).toHaveLength(23);
    expect(s.park.totalVisitors).toBe(45);
  });

  it('starts legacy saves with historical totals and no fabricated current occupants', async () => {
    jest.useFakeTimers().setSystemTime(AT);
    try {
      const s = setup();
      Reflect.deleteProperty(s.park, 'visitorDepartures');
      s.park.totalVisitors = 150;
      s.park.totalAdmissionGold = 3000;
      s.park.firstVisitorsRewarded = true;
      const initial = await s.service.getOperations('user');
      expect(initial.occupancy).toEqual({ current: 0, capacity: 24, visitSeconds: 120 });
      expect(initial).toMatchObject({ totalVisitors: 150, totalAdmissionGold: 3000 });
      jest.setSystemTime(AT + 5000);
      expect(await s.service.getOperations('user')).toMatchObject({
        occupancy: { current: 1, capacity: 24, visitSeconds: 120 },
        totalVisitors: 151,
        totalAdmissionGold: 3000 + PARK_ADMISSION.ticketPrice,
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('preserves income and maintenance when polling is partitioned across care-state boundaries', async () => {
    const whole = setup(),
      split = setup();
    whole.park.buildings.push(building('deck', 'visitor-viewing-platform', 11, 10));
    split.park.buildings.push(building('deck', 'visitor-viewing-platform', 11, 10));
    await whole.settle(9999);
    for (let second = 17; second < 9999; second += 17) await split.settle(second);
    await split.settle(9999);
    expect(split.park.totalVisitors).toBe(whole.park.totalVisitors);
    expect(split.park.totalAdmissionGold).toBe(whole.park.totalAdmissionGold);
    expect(split.currency.gold).toBe(whole.currency.gold);
    expect(split.park.visitorRemainder).toBeCloseTo(whole.park.visitorRemainder, 8);
    expect(split.park.maintenanceRemainder).toBeCloseTo(whole.park.maintenanceRemainder, 8);
    expect(split.park.visitorDepartures).toEqual(whole.park.visitorDepartures);
  });
  it('continues offline past eight hours and stops at the vault cap even after long absences', async () => {
    const whole = setup();
    const split = setup();
    for (const scenario of [whole, split]) {
      scenario.park.level = 10;
      scenario.park.onlineUntil = new Date(AT);
    }
    await whole.settle(24 * 3600);
    await split.settle(8 * 3600);
    const firstEightHours = split.park.totalVisitors;
    await split.settle(24 * 3600);
    expect(whole.park.totalVisitors).toBeGreaterThan(firstEightHours);
    expect(split.park.totalVisitors).toBe(whole.park.totalVisitors);
    expect(split.currency.gold).toBe(whole.currency.gold);

    const sixtyDays = 60 * 24 * 3600;
    await whole.settle(sixtyDays);
    expect(whole.currency.gold).toBe(PARK_ADMISSION.baseGoldCapacity);
    expect(whole.park.visitorDepartures).toHaveLength(0);
    expect(await whole.settle(sixtyDays * 2)).toMatchObject({
      visitors: 0,
      gross: 0,
      maintenance: 0,
    });
  });

  it('charges 3 gold per offline admission at the calibrated midgame arrival and upkeep rates', async () => {
    const online = setup();
    const offline = setup();
    offline.park.level = 10;
    offline.park.onlineUntil = new Date(AT);

    expect(await online.settle(120)).toMatchObject({ visitors: 24, gross: 72, maintenance: 3 });
    expect(await offline.settle(120)).toMatchObject({ visitors: 3, gross: 9, maintenance: 0 });
    expect(offline.park.maintenanceRemainder).toBeCloseTo((85 / 30) * (8 / 23));
    expect(offline.park.visitorDepartures).toHaveLength(3);
    expect(offline.park.totalAdmissionGold).toBe(9);
    expect(offline.currency.gold).toBe(10_009);
  });

  it('keeps midgame daily gate net steady with one hour or two half-hour visits', async () => {
    const once = setup();
    const twice = setup();
    for (const s of [once, twice]) {
      s.park.level = 10;
      s.park.firstVisitorsRewarded = true;
    }
    once.park.onlineUntil = new Date(AT + 3600_000);
    await once.settle(24 * 3600);

    twice.park.onlineUntil = new Date(AT + 1800_000);
    await twice.settle(12 * 3600);
    twice.park.onlineUntil = new Date(AT + 12.5 * 3600_000);
    await twice.settle(24 * 3600);

    expect(once.park.totalAdmissionGold).toBe(twice.park.totalAdmissionGold);
    expect(once.currency.gold).toBe(twice.currency.gold);
    // Late-day hunger in the bare meadow lowers demand in both schedules.
    expect(once.park.totalVisitors).toBe(3192);
    expect(once.currency.gold).toBe(10_000 + 3192 * 3 - 781);
    expect(once.park.totalAdmissionGold).toBe(once.park.totalVisitors * 3);
  });

  it('keeps the same ticket price when a poll crosses the online grace boundary', async () => {
    const whole = setup();
    const split = setup();
    for (const s of [whole, split]) {
      s.park.level = 10;
      s.park.onlineUntil = new Date(AT + 62_000);
    }

    expect(await whole.settle(120)).toMatchObject({ visitors: 14, gross: 42, maintenance: 1 });
    for (const second of [61, 62, 63, 120]) await split.settle(second);
    expect(split.park.totalVisitors).toBe(whole.park.totalVisitors);
    expect(split.park.totalAdmissionGold).toBe(42);
    expect(split.park.visitorDepartures).toEqual(whole.park.visitorDepartures);
    expect(split.currency.gold).toBe(whole.currency.gold);
    expect(whole.tx.transaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: 'EARN', amount: 42, reason: '방문객 입장료' }),
    });
  });

  it('continues departures after the vault fills offline', async () => {
    const s = setup();
    s.park.level = 10;
    s.currency.gold = PARK_ADMISSION.baseGoldCapacity - 3;
    s.park.onlineUntil = new Date(AT);
    expect(await s.settle(32)).toMatchObject({ visitors: 0, gross: 0 });
    expect(await s.settle(33)).toMatchObject({ visitors: 1, gross: 3 });
    expect(s.park.visitorDepartures).toHaveLength(1);
    expect(await s.settle(152)).toMatchObject({ visitors: 0, gross: 0 });
    expect(s.park.visitorDepartures).toHaveLength(1);
    expect(await s.settle(153)).toMatchObject({ visitors: 0, gross: 0 });
    expect(s.park.visitorDepartures).toHaveLength(0);
  });

  it('credits whole tickets and receipts, then resumes without paying for blocked visitors', async () => {
    const s = setup();
    s.currency.gold = 25_000 - PARK_ADMISSION.ticketPrice;
    expect(await s.settle(50)).toMatchObject({
      visitors: 1,
      gross: PARK_ADMISSION.ticketPrice,
      maintenance: 0,
    });
    expect(s.currency.gold).toBe(25_000);
    expect(s.park).toMatchObject({
      totalVisitors: 1,
      totalAdmissionGold: PARK_ADMISSION.ticketPrice,
      visitorRemainder: 0,
      firstVisitorsRewarded: false,
    });
    expect(s.tx.transaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: 'EARN',
        amount: PARK_ADMISSION.ticketPrice,
        balanceAfter: 25_000,
      }),
    });

    s.currency.gold -= 1000;
    expect(await s.settle(51)).toMatchObject({ visitors: 0, gross: 0 });
    expect(await s.settle(55)).toMatchObject({ visitors: 1, gross: PARK_ADMISSION.ticketPrice });
    expect(s.park.totalVisitors).toBe(2);
    expect(s.park.totalAdmissionGold).toBe(2 * PARK_ADMISSION.ticketPrice);
  });

  it('preserves an existing over-cap balance while normal upkeep still applies', async () => {
    const s = setup();
    s.currency.gold = 60000;
    s.park.visitorRemainder = 0.9;
    expect(await s.settle(60)).toMatchObject({ visitors: 0, gross: 0, maintenance: 1 });
    expect(s.currency.gold).toBe(59999);
    expect(s.park.visitorRemainder).toBe(0);
    expect(s.tx.transaction.create).toHaveBeenCalledTimes(1);
  });

  it('only starts admitting again after upkeep has made room for a whole ticket', async () => {
    const s = setup();
    s.currency.gold = 25_001 - PARK_ADMISSION.ticketPrice;
    expect(await s.settle(42)).toMatchObject({ visitors: 0, gross: 0, maintenance: 1 });
    expect(s.currency.gold).toBe(25_000 - PARK_ADMISSION.ticketPrice);
    expect(await s.settle(43)).toMatchObject({
      visitors: 1,
      gross: PARK_ADMISSION.ticketPrice,
      maintenance: 0,
    });
    expect(s.currency.gold).toBe(25000);
  });

  it('requires room for one whole 3 gold ticket even after going offline', async () => {
    const s = setup();
    s.park.level = 10;
    s.currency.gold = 24_998;
    s.park.onlineUntil = new Date(AT + 10_000);

    expect(await s.settle(10)).toMatchObject({ visitors: 0, gross: 0, maintenance: 0 });
    expect(await s.settle(35)).toMatchObject({ visitors: 0, gross: 0, maintenance: 0 });
    expect(s.currency.gold).toBe(24_998);
    expect(await s.settle(130)).toMatchObject({ visitors: 0, gross: 0, maintenance: 1 });
    expect(await s.settle(165)).toMatchObject({ visitors: 1, gross: 3, maintenance: 0 });
    expect(s.currency.gold).toBe(25_000);
    expect(s.park.visitorRemainder).toBe(0);
  });

  it('posts aggregate upkeep before admission when that keeps reported balances within the limit', async () => {
    const s = setup();
    s.currency.gold = 24_998;
    expect(await s.settle(900)).toMatchObject({ visitors: 1, gross: 3, maintenance: 1 });
    expect(s.tx.transaction.create).toHaveBeenNthCalledWith(1, {
      data: expect.objectContaining({ type: 'SPEND', amount: -1, balanceAfter: 24_997 }),
    });
    expect(s.tx.transaction.create).toHaveBeenNthCalledWith(2, {
      data: expect.objectContaining({ type: 'EARN', amount: 3, balanceAfter: s.currency.gold }),
    });
    expect(s.currency.gold).toBe(25_000);
  });

  it('produces the same capped admissions and upkeep across online and offline polling partitions', async () => {
    const whole = setup();
    const split = setup();
    for (const s of [whole, split]) {
      s.currency.gold = 24955;
      s.park.onlineUntil = new Date(AT + 15000);
    }
    const day = 86400;
    await whole.settle(day);
    for (let second = 37; second < 28815; second += 37) await split.settle(second);
    await split.settle(day);
    expect(whole.park.totalVisitors).toBeGreaterThan(0);
    expect(whole.currency.gold).toBeLessThanOrEqual(25000);
    expect(split.currency.gold).toBe(whole.currency.gold);
    expect(split.park.totalVisitors).toBe(whole.park.totalVisitors);
    expect(split.park.totalAdmissionGold).toBe(whole.park.totalAdmissionGold);
    expect(split.park.visitorRemainder).toBeCloseTo(whole.park.visitorRemainder, 8);
    expect(split.park.maintenanceRemainder).toBeCloseTo(whole.park.maintenanceRemainder, 8);
    expect(await whole.settle(day + 3600)).toMatchObject({ visitors: 0, gross: 0, maintenance: 0 });
  });

  it('reports a paused vault independently of the operating admission estimate', async () => {
    jest.useFakeTimers().setSystemTime(AT);
    try {
      const s = setup();
      s.currency.gold = 25_001 - PARK_ADMISSION.ticketPrice;
      const paused = await s.service.getOperations('user');
      expect(paused.visitorsPerMinute).toBe(12);
      expect(paused.goldVault).toEqual({ capacity: 25000, admissionPaused: true });
      s.currency.gold = 25_000 - PARK_ADMISSION.ticketPrice;
      expect((await s.service.getOperations('user')).goldVault).toEqual({
        capacity: 25000,
        admissionPaused: false,
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('integrates a finished deck upkeep at its timer boundary without changing admissions', async () => {
    const s = setup(),
      deck = building('deck', 'visitor-viewing-platform', 11, 10);
    deck.status = 'CONSTRUCTING';
    deck.completesAt = new Date(AT + 30000);
    s.park.buildings.push(deck);
    await s.settle(60);
    expect(s.park.totalVisitors).toBe(12);
    expect(s.park.visitorRemainder).toBeCloseTo(0);
    expect(s.park.maintenanceRemainder).toBeCloseTo((95 + 115) / 120 - 1);
    expect(deck.status).toBe('ACTIVE');
    expect(deck.completesAt).toBeNull();
  });

  it('integrates a new occupied zone only after completion', async () => {
    const s = setup();
    s.park.buildings.find(({ id }) => id === 'gate')!.level = 2;
    const habitat = building('hybrid', 'habitat-hybrid-zone', 13, 5);
    habitat.status = 'CONSTRUCTING';
    habitat.completesAt = new Date(AT + 30000);
    s.park.buildings.push(habitat);
    s.park.dinosaurs.push({ ...dinosaur('stego', 'stegoceratops'), positionX: 13, positionY: 5 });
    expect(await s.settle(60)).toMatchObject({
      visitors: 17,
      gross: 17 * PARK_ADMISSION.ticketPrice,
    }); // 6 + 11
    expect(habitat.status).toBe('ACTIVE');
  });

  it('returns the effective local viewing experience through upgrade completion', async () => {
    jest.useFakeTimers().setSystemTime(AT);
    try {
      const s = setup(),
        deck = building('deck', 'visitor-viewing-platform', 11, 10);
      deck.level = 2;
      deck.status = 'UPGRADING';
      deck.completesAt = new Date(AT + 120000);
      s.park.buildings.push(deck);

      const upgrading = await s.service.getOperations('user');
      expect(upgrading.viewingPlatform).toEqual({
        id: 'deck',
        level: 2,
        status: 'UPGRADING',
        completesAt: new Date(AT + 120000).toISOString(),
      });
      expect(upgrading.capacity).toBe(12);
      expect(upgrading.admission?.platformImpact).toMatchObject({
        buildingId: 'deck',
        fromLevel: 1,
        toLevel: 2,
        exhibitId: 'grass',
        before: { crowdingPercent: 17, satisfactionPercent: 75 },
        after: { crowdingPercent: 0, satisfactionPercent: 85 },
      });

      jest.setSystemTime(AT + 120000);
      const completed = await s.service.getOperations('user');
      expect(completed.viewingPlatform).toEqual({
        id: 'deck',
        level: 2,
        status: 'ACTIVE',
        completesAt: null,
      });
      expect(completed.capacity).toBe(12);
      expect(completed.admission?.exhibits[0]).toMatchObject({
        crowdingPercent: 0,
        satisfactionPercent: 85,
      });
      expect(completed.admission?.platformImpact).toMatchObject({
        buildingId: 'deck',
        fromLevel: 2,
        toLevel: 3,
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps receipts at the exhibit rate when a Lv.5 deck changes the upkeep', async () => {
    const s = setup();
    const deck = building('deck', 'visitor-viewing-platform', 11, 10);
    deck.level = 5;
    deck.status = 'UPGRADING';
    deck.completesAt = new Date(AT + 60000);
    s.park.buildings.push(deck);
    s.park.dinosaurs[0].competitiveStats = { appeal: 45, speed: 50, stamina: 50, aggression: 50 };

    const before = admissionSnapshot(s.park, AT + 59999);
    const after = admissionSnapshot(s.park, AT + 60000);
    expect(before.capacity).toBe(12);
    expect(after.capacity).toBe(12);
    expect(after.hourlyMaintenance - before.hourlyMaintenance).toBe(4);

    const result = await s.settle(120);
    expect(result.visitors).toBe(24);
    expect(result.gross).toBe(24 * PARK_ADMISSION.ticketPrice);
    expect(s.park.totalAdmissionGold).toBe(24 * PARK_ADMISSION.ticketPrice);
    expect(deck.status).toBe('ACTIVE');
    expect((await s.settle(120)).gross).toBe(0);
  });

  it('raises the entrance cap only from the research completion timestamp', async () => {
    const s = setup();
    s.park.buildings.find(({ id }) => id === 'gate')!.level = 5;
    s.park.dinosaurs[0].competitiveStats = { appeal: 45, speed: 50, stamina: 50, aggression: 50 };
    const positions = [
      [0, 0],
      [4, 0],
      [8, 0],
      [12, 0],
      [16, 0],
      [0, 4],
      [4, 4],
      [8, 4],
      [12, 4],
      [16, 4],
    ];
    positions.forEach(([x, y], index) => {
      s.park.buildings.push(building(`habitat-${index}`, 'habitat-grassland', x, y));
      s.park.dinosaurs.push({
        ...dinosaur(`dino-${index}`),
        positionX: x + 1,
        positionY: y + 1,
      });
    });
    s.park.technologyResearch = [{ technologyId: 'ops-entry', completesAt: new Date(AT + 60000) }];
    s.park.harborService = { targetLevel: 3, completesAt: AT };

    expect(admissionSnapshot(s.park, AT + 59999).gateCapacity).toBe(62);
    expect(admissionSnapshot(s.park, AT + 60000).gateCapacity).toBeCloseTo(64.48);
    const result = await s.settle(120);
    // Ship one carried exactly 93 passengers at the old rate. Once they have
    // passed the gate, the faster gate must still wait for ship two at 90s.
    expect(result).toMatchObject({ visitors: 125, gross: 125 * PARK_ADMISSION.ticketPrice });
    expect(s.park.harborService).toMatchObject({
      gate: {
        voyages: [
          { ship: 0, count: 93, processed: 93 },
          { ship: 1, count: 97, processed: 32 },
        ],
      },
    });
  });
});

describe('animal hospital preventive work before Lv.20', () => {
  function clinic() {
    const s = setup();
    const doctor = { figureId: 'gf-038', assignedBuildingId: 'hospital', level: 1, exp: 0 };
    Object.assign(s.park, { user: { greatFigures: [doctor] } });
    s.park.buildings.push({
      ...building('hospital', 'operation-vet-hospital', 1, 1),
      assignedGreatFigureId: doctor.figureId,
    });
    let saved: unknown;
    Object.assign(s.tx.storyFlag, {
      findUnique: async () => (saved ? { value: structuredClone(saved) } : null),
      upsert: async ({ update }: { update: { value: unknown } }) => {
        saved = structuredClone(update.value);
      },
    });
    Object.assign(s.tx.greatFigureActivity, {
      findMany: async () => [],
      count: async () => Number(doctor.exp > 0),
    });
    Object.assign(s.tx, {
      userGreatFigure: {
        findUnique: async () => doctor,
        update: async ({ data }: { data: typeof doctor }) => Object.assign(doctor, data),
      },
    });
    return { ...s, doctor };
  }
  it('credits a real arrival once across polls, with no duplicate or growth claim', async () => {
    const s = clinic();
    await s.settle(3599);
    expect(s.park.totalVisitors).toBeGreaterThan(0);
    expect(s.doctor.exp).toBe(0);
    await s.settle(3600);
    await s.settle(3600);
    expect(s.doctor.exp).toBe(110);
    expect(s.tx.parkGrowthClaim.createMany).not.toHaveBeenCalled();
    const batch = clinic();
    await batch.settle(3600);
    expect(batch.doctor.exp).toBe(s.doctor.exp);
  });
  it('does not credit an unhealthy exhibit or a park with no room for entry fees', async () => {
    const sick = clinic();
    sick.park.dinosaurs[0].happiness = 50;
    await sick.settle(3600);
    expect(sick.doctor.exp).toBe(0);
    const closed = clinic();
    closed.park.isOpen = false;
    await closed.settle(3600);
    expect(closed.doctor.exp).toBe(0);
    const full = clinic();
    full.currency.gold = 25000;
    await full.settle(3600);
    expect(full.doctor.exp).toBe(0);
  });
});

describe('permanent care', () => {
  const hour = 3600;
  function permanent(meals: number) {
    const s = setup();
    s.park.level = 10;
    s.park.buildings[0].habitatEnrichment = {
      revision: 1,
      props: [],
      owned: [],
      keeper: {
        hiredAt: AT,
        startedAt: AT,
        employed: true,
        usesSharedFeed: true,
        allowance: 0,
      },
    };
    s.constructionStock.set('feed', meals);
    return s;
  }
  it('replays a long absence once with the same wages, visitors, meals and care as multiple reads', async () => {
    const bulk = permanent(8),
      split = permanent(8);
    await bulk.settle(72 * hour);
    for (const h of [5, 6, 6, 10, 12, 17, 23, 31, 43, 43, 59, 72]) await split.settle(h * hour);
    for (const s of [bulk, split]) {
      expect(s.constructionStock.get('feed')).toBe(2);
      expect(s.park.dinosaurs[0].lastFedAt.getTime()).toBe(AT + 66 * hour * 1000);
      expect(s.park.buildings[0].habitatEnrichment).toMatchObject({
        keeper: { employed: true, startedAt: AT + 72 * hour * 1000, hiredAt: AT },
        completedShiftAt: AT + 72 * hour * 1000,
        lastReport: { fed: 1, goldSpent: 0, unfed: 0 },
      });
      expect(admissionSnapshot(s.park, AT + 72 * hour * 1000).staffHourlyGold).toBe(5);
    }
    expect(bulk.currency.gold).toBe(split.currency.gold);
    expect(bulk.park.totalVisitors).toBe(split.park.totalVisitors);
    expect(bulk.park.maintenanceRemainder).toBeCloseTo(split.park.maintenanceRemainder, 5);
  });
  it('never buys food without approval, never charges a shift, and retries at the next patrol', async () => {
    const s = permanent(0);
    s.park.admissionCareCompleted = false;
    await s.settle(6 * hour);
    expect(s.park.buildings[0].habitatEnrichment).toMatchObject({
      keeper: { report: { fed: 0, goldSpent: 0, unfed: 1 } },
    });
    expect(s.currency.gold).toBe(10000);
    s.constructionStock.set('feed', 1);
    await s.settle(18 * hour);
    expect(s.park.buildings[0].habitatEnrichment).toMatchObject({
      keeper: { report: { fed: 1, goldSpent: 0, unfed: 0 } },
    });
    expect(s.currency.gold).toBe(10000);
    expect(s.constructionStock.get('feed')).toBe(0);
  });
});
