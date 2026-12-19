import { GOLD_VAULT_ID, RESEARCH_LAB_ID, SECURITY_CENTER_TYPE_ID } from '@dino-park/game-data';
import {
  PARK_ADMISSION,
  STEGO_BASE_COMPETITIVE_STATS,
  emptySafariLayout,
  getSafariTour,
  inspectSafariLayout,
  safariLegMilliseconds,
  type ParkSafariResponse,
} from '@dino-park/shared';
import { AT, building, busyHarborWorld, dinosaur, world } from './park-admission.fixtures';
import { admissionSnapshot } from './park-admission.logic';
import { completedCleanerShift, ParkIceCreamSettlement } from './park-ice-cream.logic';
import { buildPolicies } from './policy-build';
import { materialAdvice, readBudget } from './policy-build-budget';
import { investmentPlans, nextInvestment, teamAdvice } from './policy-build-investment';
import { compactPlacement } from './policy-build-map';
import { nextTrip, readTrips, SAFARI_TRIPS } from './policy-build-tour';
import { firstGateBlock } from './policy-build-vault';
import type { PolicyContext } from './policy-types';

function context(level = 1, large = false): PolicyContext {
  const park = {
    ...(large ? busyHarborWorld() : world()),
    level,
    id: 'park',
    userId: 'user',
    leaderId: 'alex',
    firstSynthesis: null,
    islandParcelIds: [],
    user: { greatFigures: [] },
    technologyResearch: [],
    productionJobs: [],
    resourceInventory: [],
    growthClaims: [],
    rideVenues: [],
    visitorRemainder: 0,
    maintenanceRemainder: 0,
    totalVisitors: 0,
    visitorDepartures: [],
    onlineUntil: new Date(AT + 60000),
  };
  const tx = {
    storyFlag: { findUnique: jest.fn(async () => null), findMany: jest.fn(async () => []) },
  };
  return { tx, park, active: [], now: AT, gold: 9900 } as unknown as PolicyContext;
}
const rectangle = (x: number, y: number, width: number, height: number) =>
  Array.from({ length: width * height }, (_, i) => ({
    x: x + (i % width),
    y: y + Math.floor(i / width),
  }));
function tour() {
  const layout = emptySafariLayout();
  layout.zones.herbivore.tiles = rectangle(2, 2, 3, 3);
  layout.zones.herbivore.dinosaurIds = ['stego'];
  layout.zones.carnivore.tiles = rectangle(11, 2, 8, 6);
  layout.zones.carnivore.dinosaurIds = ['trex'];
  layout.zones.carnivore.water = [{ x: 12, y: 3 }];
  layout.stops = [
    { x: 5, y: 3 },
    { x: 11, y: 2 },
  ];
  const bounds = { width: 20, height: 20 };
  const { path, issue } = inspectSafariLayout(layout, bounds, []);
  expect(issue).toBeNull();
  return {
    layout,
    tour: getSafariTour(layout, path),
    bounds,
    blockedTiles: [],
    revision: 2,
    parkLevel: 40,
  } as unknown as ParkSafariResponse;
}

describe('expert recommendations from live quotes and roads', () => {
  it.each([1, 12, 50])(
    'Lv.%i checks all 13 without spending or mutating the save',
    async (level) => {
      const ctx = context(level, level === 50);
      const before = JSON.stringify(ctx.park);
      const result = await buildPolicies(ctx);
      expect(result.rows.map(({ id }) => id).sort((a, b) => a - b)).toEqual([
        1, 3, 7, 16, 17, 21, 30, 31, 33, 34, 40, 42, 43,
      ]);
      expect(JSON.stringify(result)).not.toMatch(/NaN|undefined|Infinity/);
      expect(JSON.stringify(ctx.park)).toEqual(before);
      expect(result.earned).toEqual([]);
      if (level === 50)
        expect(result.rows.find((r) => r.id === 34)?.metrics?.[0]).toContain('도로');
    },
  );
  it('01 reserves pending costs once and releases a completed goal, never the next rank', async () => {
    const ctx = context(12);
    ctx.active = [1];
    ctx.reserve = 8000;
    (ctx.tx.storyFlag.findUnique as jest.Mock).mockResolvedValue({
      value: [
        {
          status: 'pending',
          goal: { key: 'none', gold: 0 },
          cost: 1800,
          allowance: 0,
          due: AT + 10,
        },
      ],
    });
    const plans = investmentPlans(ctx);
    expect((await readBudget(ctx, plans)).available).toBe(100);
    ctx.goal = plans.plans.get(GOLD_VAULT_ID)!.id;
    ctx.reserve = 0;
    ctx.park.buildings.push(building('vault', GOLD_VAULT_ID, 1, 1));
    const next = await readBudget(ctx, investmentPlans(ctx));
    expect(next.goal).toBeUndefined();
    expect(next.available).toEqual(8100);
  });
  it('counts the next permanent visit but protects no extra wages or replacement feed', async () => {
    const ctx = context(15);
    const hour = 3_600_000;
    const report = { fed: 1, completedAt: new Date(AT - 2 * hour).toISOString() };
    const state = { revision: 1, owned: [], props: [], completedShiftAt: 0, lastReport: report };
    const home = ctx.park.buildings[0];
    home.habitatEnrichment = {
      ...state,
      keeper: {
        startedAt: AT - 8 * hour,
        employed: true,
        usesSharedFeed: true,
        allowance: 0,
        report,
      },
    };
    const read = () => readBudget(ctx, investmentPlans(ctx));
    expect(await read()).toMatchObject({
      nextCharge: AT + 10 * hour,
      held: 0,
      available: ctx.gold,
      completedShift: false,
    });
    home.habitatEnrichment = state;
    expect((await read()).completedShift).toBe(false);
    home.habitatEnrichment = { ...state, completedShiftAt: AT };
    expect((await read()).completedShift).toBe(true);
    home.habitatEnrichment = { revision: 1, owned: [], props: [], lastReport: report };
    expect((await read()).completedShift).toBe(true);
    home.habitatEnrichment = {
      ...state,
      keeper: { startedAt: AT - 4 * hour, usesSharedFeed: true, allowance: 100 },
    };
    expect(await read()).toMatchObject({
      nextCharge: AT + 2 * hour,
      held: 100,
      available: ctx.gold - 100,
    });
  });
  it('earns 42 after twelve hours of permanent cleaning, without reserving another shift', async () => {
    const ctx = context(15);
    const hour = 3_600_000;
    ctx.park.iceCreamService = {
      buildingId: 'shop',
      stops: [],
      cleaner: { employed: true, startedAt: AT - 12 * hour + 1 },
    };
    const read = () => readBudget(ctx, investmentPlans(ctx));
    expect(await read()).toMatchObject({ completedShift: false, held: 0 });
    ctx.now++;
    expect(await read()).toMatchObject({ completedShift: true, held: 0 });
  });
  it('34 prices a site but does not invite an unaffordable purchase without a policy', async () => {
    const ctx = context(50, true);
    ctx.gold = 0;
    const row = (await buildPolicies(ctx)).rows.find((r) => r.id === 34);
    expect(row?.status).toBe('blocked');
    expect(row?.cost).toBeGreaterThan(0);
  });
  it('03 repairs an actual missing road without breaking the connection elsewhere', async () => {
    const ctx = context();
    const path = admissionSnapshot(ctx.park, AT).visitorPaths.get('grass')!;
    ctx.park.roadLayout = path.slice(0, 1);
    const result = await buildPolicies(ctx);
    expect(result.rows.find((r) => r.id === 3)).toMatchObject({ status: 'ready', target: 'para' });
  });
  it('07 compares the same visitors with and without local viewing capacity', async () => {
    const ctx = context(20);
    const park = ctx.park;
    park.buildings[1].level = 2;
    park.buildings.push(
      building('deck', 'visitor-viewing-platform', 13, 8),
      building('hybrid', 'habitat-hybrid-zone', 13, 5),
    );
    park.dinosaurs[0].competitiveStats = { ...STEGO_BASE_COMPETITIVE_STATS, appeal: 3 };
    park.dinosaurs.push({
      ...dinosaur('stego', 'stegoceratops'),
      positionX: 13,
      positionY: 5,
      competitiveStats: { ...STEGO_BASE_COMPETITIVE_STATS, appeal: 30 },
    });
    const row = (await buildPolicies(ctx)).rows.find((r) => r.id === 7);
    expect(row).toMatchObject({ status: 'ready', target: 'hybrid' });
    expect(row?.metrics?.join(' ')).toContain('예상 44명');
    const split = row?.summary.match(/초과 인원 (\d+) → (\d+)명/);
    expect(Number(split?.[2])).toBeLessThan(Number(split?.[1]));
    ctx.gold = 0;
    expect((await buildPolicies(ctx)).rows.find((r) => r.id === 7)?.status).toBe('blocked');
  });
  it('31 selects a route-accessible site and releases only the completed copy', async () => {
    const ctx = context(50);
    ctx.park.roadLayout = admissionSnapshot(ctx.park, AT).pathTiles;
    ctx.goal = investmentPlans(ctx).plans.get('habitat-grassland')!.id;
    const next = (await buildPolicies(ctx)).rows.find((r) => r.id === 31)!;
    expect(next).toMatchObject({ status: 'ready', target: 'habitat-grassland' });
    const tile = next.tile!;
    ctx.park.buildings.push(building('second', 'habitat-grassland', tile.x, tile.y));
    expect(admissionSnapshot(ctx.park, AT).connectedHabitatIds.sort()).toEqual(['grass', 'second']);
    expect(investmentPlans(ctx).resolve(ctx.goal)).toBeUndefined();
  });
  it('21 verifies a temporary bypass before closing the shared segment', async () => {
    const ctx = context(50);
    ctx.park.roadLayout = admissionSnapshot(ctx.park, AT).pathTiles;
    ctx.active = [21];
    const row = (await buildPolicies(ctx)).rows.find((r) => r.id === 21)!;
    expect(row.tile).toBeDefined();
    expect(row.metrics?.join(' ')).toContain('중단 전시 1곳');
  });
  it('16 and 33 subtract stored output once and protect first purchase', async () => {
    const ctx = context(15);
    ctx.park.buildings.push(building('lumber', 'production-lumberyard', 1, 1));
    const plans = investmentPlans(ctx);
    const goal = plans.plans.get(RESEARCH_LAB_ID)!;
    goal.costs = { gold: 9800, wood: 40, stone: 0, metal: 0 };
    plans.stock.wood = 12;
    ctx.park.productionJobs.push({
      material: 'wood',
      quantity: 20,
      buildingId: 'lumber',
      readyAt: new Date(AT),
    } as PolicyContext['park']['productionJobs'][number]);
    const budget = await readBudget(ctx, plans);
    budget.goal = goal;
    budget.next = { ...goal, id: 'next' };
    const one = await materialAdvice(ctx, plans, budget, false);
    expect(one.cost).toBeUndefined();
    expect(one.metrics?.join(' ')).toContain('1회분 · 200골드');
    expect(one.metrics?.join(' ')).toContain('수확 가능 20');
    expect((await materialAdvice(ctx, plans, budget, true)).status).toBe('blocked');
    ctx.park.productionJobs = [];
    expect((await materialAdvice(ctx, plans, budget, false)).cost).toBe(400);
  });
  it('17 forecasts ticket room from the timed ferry queue without crediting the player', async () => {
    const ctx = context();
    ctx.gold = PARK_ADMISSION.baseGoldCapacity - 3;
    const at = await firstGateBlock(ctx, admissionSnapshot(ctx.park, AT), AT + 3600000);
    expect(at).toBeGreaterThan(AT);
    expect(ctx.gold).toEqual(PARK_ADMISSION.baseGoldCapacity - 3);
    ctx.gold++;
    expect((await buildPolicies(ctx)).rows.find((r) => r.id === 17)?.metrics).toContain(
      '지금 추가 수납 가능 0명',
    );
  });
  it('30 guards circular dependencies, 31 preserves the largest free connected component', () => {
    const plans = investmentPlans(context(15));
    const goal = plans.plans.get(GOLD_VAULT_ID)!;
    goal.requires = [{ technologyId: GOLD_VAULT_ID, level: 1 }];
    expect(nextInvestment(plans, goal).cycle).toBe(true);
    const placement = compactPlacement([...rectangle(0, 0, 3, 3), ...rectangle(8, 8, 2, 2)], 2, 2);
    expect(placement.best).toEqual({ tile: { x: 8, y: 8 }, after: 9 });
  });
  it('42 only credits completed shifts and compares useful vacant assignments', async () => {
    const ctx = context(15);
    ctx.park.iceCreamService = {
      buildingId: 'ice',
      stops: [],
      cleaner: { startedAt: AT - 12 * 3600000, rounds: 6, removed: 0 },
    };
    expect(completedCleanerShift(ctx.park.iceCreamService, AT - 1)).toBe(false);
    expect((await buildPolicies(ctx)).earned).toContain(42);
    const shift = new ParkIceCreamSettlement(ctx.park.iceCreamService);
    shift.assign('ice', AT);
    expect(completedCleanerShift(shift.update(), AT)).toBe(true);
    ctx.park.buildings.push(building('lab', RESEARCH_LAB_ID, 0, 0));
    const plans = investmentPlans(ctx);
    const goal = [...plans.plans.values()].find(
      (g) => g.id.startsWith('tech:') && g.duration([]) > 500,
    )!;
    plans.team = [
      {
        figureId: 'gf-004',
        level: 2,
        assignedBuildingId: null,
      } as (typeof plans.team)[number],
    ];
    expect(teamAdvice(ctx, plans, goal).status).toBe('ready');
  });
  it('43 rejects early return, route changes and replay, then awards only after a verified round trip', async () => {
    const current = tour();
    const duration = safariLegMilliseconds(current.tour!.path);
    const one = nextTrip(readTrips(null), { revision: 2, stage: 'depart' }, current, AT);
    const id = one.trip!.id;
    const back = { revision: 2, id, stage: 'return' } as const;
    expect(() => nextTrip(one, back, current, AT + duration - 1)).toThrow();
    expect(() => nextTrip(one, back, { ...current, revision: 3 }, AT + duration)).toThrow();
    const two = nextTrip(one, back, current, AT + duration);
    expect(two.returns).toBe(0);
    const end = { ...back, stage: 'finish' } as const;
    const final = nextTrip(two, end, current, AT + 2 * duration);
    expect(nextTrip(final, end, current, AT + 2 * duration)).toBe(final);
    expect(final.returns).toBe(1);
    const ctx = context(50);
    ctx.park.safariLayout = JSON.parse(
      JSON.stringify({
        layout: current.layout,
        revision: 2,
        path: current.tour!.path,
        purchasedTiles: { herbivore: 9, carnivore: 48 },
      }),
    );
    ctx.park.buildings.push(building('security', SECURITY_CENTER_TYPE_ID, 6, 12));
    ctx.park.dinosaurs.push(
      { ...dinosaur('trex', 'tyrannosaurus-rex'), isInPark: false },
      { ...dinosaur('stego', 'stegosaurus'), isInPark: false },
    );
    (ctx.tx.storyFlag.findMany as jest.Mock).mockResolvedValue([
      { flagId: SAFARI_TRIPS, value: final },
    ]);
    const report = await buildPolicies(ctx);
    expect(report.earned).toContain(43);
    expect(report.rows.find((row) => row.id === 43)?.metrics?.join(' ')).toContain('왕복 이동');
    expect(report.rows.find((row) => row.id === 40)?.status).not.toBe('waiting');
  });
});
