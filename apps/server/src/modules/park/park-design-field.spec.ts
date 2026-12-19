import { EARLY_PRODUCTION_RECIPES, TECHNOLOGY_CATALOG } from '@dino-park/game-data';
import { PARK_SHUTTLE, type DesignZone, type ParkDesign } from '@dino-park/shared';
import type { ScoutAssignment } from '@prisma/client';
import {
  routesFor,
  reserveConditional,
  settleConditional,
  escrow,
  leoRoutes,
} from '../exploration/leo-conditional';
import type { ScoutWorld } from '../exploration/scout-world';
import { admissionSnapshot, admissionDiagnosis } from './park-admission.logic';
import { AT, building, dinosaur, world } from './park-admission.fixtures';
import { fieldReport, validateFieldProgram } from './park-design-field';
import { fieldFunds } from './design-field-budget';
import { journeyStops, timeJourneys } from './design-journey';
import { step, type Course } from './policy-traffic-course';
import { TrafficLedger } from './policy-traffic-ledger';
import { investmentPlans } from './policy-build-investment';
import type { PolicyContext } from './policy-types';

function scenario(leaderId: string, level = 50) {
  const park = {
    ...world(),
    level,
    leaderId,
    id: 'park',
    userId: 'user',
    user: { greatFigures: [] },
    technologyResearch: [],
    growthClaims: [],
    islandParcelIds: [],
    productionJobs: [],
    resourceInventory: [],
    rideVenues: [],
    dinosaurCollections: [{ speciesId: 'iguanodon' }, { speciesId: 'nothosaurus' }],
    experimentalHybridRecipes: [],
    experimentalHybridJobs: [],
    firstSynthesis: { exhibitedAt: new Date(AT), claimedAt: new Date(AT) },
  };
  const tx = {
    storyFlag: {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn(),
    },
    scoutAssignment: {
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    currency: { update: jest.fn().mockResolvedValue({ gold: 1000 }) },
    transaction: { create: jest.fn() },
    building: { findMany: jest.fn().mockResolvedValue([]) },
    parkTechnologyResearch: { findMany: jest.fn().mockResolvedValue([]) },
    park: { findUniqueOrThrow: jest.fn().mockResolvedValue(park) },
    experimentalHybridLineage: { findMany: jest.fn().mockResolvedValue([]) },
    repeatSynthesisJob: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const ctx = { tx, park, gold: 9900, now: AT, active: [] } as unknown as PolicyContext;
  const z: DesignZone = { id: 'one', name: '초원', buildings: ['grass', 'far'] };
  const d: ParkDesign = { zones: [z], revision: 3 };
  const save = async (value: unknown) => (z.program = await validateFieldProgram(value, ctx, z, d));
  return { ctx, tx, z, d, save };
}
function scoutCase(found: boolean) {
  const s = scenario('leo', 25);
  const active = {
    id: 'a',
    activeSlot: 's',
    scoutId: 's',
    spotId: 'fossil',
    missionId: 'discovery:fossil',
    discovery: { candidates: [{ speciesId: 'iguanodon', basisPoints: 5000 }] },
    reward: { type: 'egg', speciesId: found ? 'iguanodon' : 'parasaurolophus' },
    completesAt: new Date(AT + 10000),
  } as unknown as ScoutAssignment;
  const w = {
    park: { ...s.ctx.park, scouts: [{ id: 's', experience: 15, searchLevel: 2 }] },
    platformReady: true,
    labLevel: 25,
    research: new Map(TECHNOLOGY_CATALOG.map((t) => [t.id, 20])),
    claimed: new Set(),
    registered: new Set(),
    owned: new Set(),
    claimedDrives: new Set(),
    flags: new Set(),
    eggs: [],
    assignments: [active],
    currency: { gold: 9900, explorationEnergy: 100, energyLastRechargedAt: new Date(AT) },
  } as unknown as ScoutWorld;
  const rows = routesFor(w, active);
  const cheaper = rows.find((r) => r.gold > 0 && !r.fuel)!;
  const dearer = rows.find((r) => r.gold > cheaper.gold && r.fuel > 0)!;
  const p = {
    kind: 'leo',
    target: 'iguanodon',
    found: cheaper.id,
    missed: dearer.id,
    reports: [],
    regions: [],
    goal: 'species',
  };
  Object.assign(w.park, { growthJournal: { design: s.d } });
  const approval = {
    zone: 'one',
    after: 'a',
    target: p.target,
    found: p.found,
    missed: p.missed,
    ...escrow(cheaper, dearer),
  };
  const reserve = async () => {
    await s.save(p);
    await reserveConditional(s.ctx.tx, w, new Date(AT), approval);
    w.assignments.push({ ...s.tx.scoutAssignment.create.mock.calls[0][0].data, id: 'only' });
  };
  return { ...s, w, active, approval, reserve, p, cheaper, dearer };
}
it.each([true, false])(
  'Leo settles only one approved mission when egg found is %s',
  async (success) => {
    const { ctx, tx, w, approval, reserve, cheaper, dearer } = scoutCase(success);
    await reserve();
    await reserveConditional(ctx.tx, w, new Date(AT), approval);
    expect(tx.transaction.create).toHaveBeenCalledTimes(1);
    expect(tx.scoutAssignment.create).toHaveBeenCalledTimes(1);
    expect(await settleConditional(ctx.tx, w, new Date(AT + 9999))).toBe(false);
    expect(tx.scoutAssignment.update).not.toHaveBeenCalled();
    await settleConditional(ctx.tx, w, new Date(AT + 1200000));
    const result = tx.scoutAssignment.update.mock.calls[0][0].data;
    expect(result.missionId).toBe(leoRoutes.get(success ? cheaper.id : dearer.id)!.mission.id);
    expect(result.completesAt.getTime()).toBeGreaterThan(AT + 10000);
    expect(tx.transaction.create.mock.calls.reduce((n, c) => n + c[0].data.amount, 0)).toBe(
      -(success ? cheaper.gold : dearer.gold),
    );
  },
);
it('reserves the maximum of each currency independently and never issues a report after withdrawing consent', async () => {
  const { ctx, w, tx, approval, reserve, z, p, save, cheaper, dearer } = scoutCase(true);
  expect(escrow({ ...cheaper, fuel: 10 }, { ...dearer, fuel: 0 })).toEqual({
    gold: dearer.gold,
    fuel: 10,
  });
  await save(p);
  await expect(
    reserveConditional(ctx.tx, w, new Date(AT), { ...approval, gold: 1 }),
  ).rejects.toThrow();
  expect(tx.currency.update).not.toHaveBeenCalled();
  await reserve();
  z.program = undefined;
  await settleConditional(ctx.tx, w, new Date(AT + 10000));
  expect(tx.scoutAssignment.delete).toHaveBeenCalledTimes(1);
  expect(tx.scoutAssignment.update).not.toHaveBeenCalled();
  expect(tx.transaction.create.mock.calls[1][0].data.amount).toBe(approval.gold);
});
it('requires actual ownership of a displayed report', async () => {
  const { save, p, ctx } = scoutCase(false);
  ctx.park.level = 50;
  await expect(save({ ...p, reports: ['someone-else'] })).rejects.toThrow('직접 수령');
});
it('Leo reports the protected investment before any escrow and keeps gold intact', async () => {
  const { ctx, tx, reserve } = scoutCase(true);
  const policy = { active: [1], goal: 'facility:research-dna-lab:8', reserve: 500 };
  ctx.park.buildings.push({ ...building('lab', 'research-dna-lab', 1, 1), level: 7 });
  ctx.park.growthJournal = { policy };
  Object.assign(ctx, policy);
  const funds = await fieldFunds(ctx);
  expect(funds.available).toBe(0);
  expect(funds.protectedGold).toBeGreaterThan(ctx.gold);
  expect(funds.target).toMatch(/Lv.8/);
  await expect(reserve()).rejects.toThrow(/보호 금액/);
  expect(tx.currency.update).not.toHaveBeenCalled();
  expect(tx.scoutAssignment.create).not.toHaveBeenCalled();
});
it('Yujin withholds an unaffordable trip and enables it at the exact fare', async () => {
  const { ctx, d, save } = scenario('yujin');
  const { park } = ctx;
  park.buildings.push(building('far', 'habitat-grassland', 2, 2));
  park.dinosaurs.push({ ...dinosaur('trike', 'triceratops'), positionX: 3, positionY: 3 });
  park.shuttleService = { requestIds: ['a'], routes: [] };
  await save({ kind: 'yujin', travel: 'shuttle', stops: ['far'] });
  Object.assign(park, { growthJournal: { design: d } });
  ctx.active = [1];
  ctx.reserve = ctx.gold + 1500;
  const short = await fieldReport(ctx, d);
  expect(short.funds).toMatchObject({
    balance: ctx.gold,
    available: 0,
    protectedGold: ctx.reserve,
  });
  expect(short.zones[0].next).toBeUndefined();
  ctx.reserve = ctx.gold - 1;
  expect((await fieldReport(ctx, d)).zones[0].next).toBeUndefined();
  ctx.reserve = ctx.gold - 2;
  expect((await fieldReport(ctx, d)).zones[0].next).toEqual(['far']);
});
it('Ines compares both inherited habitats, observes missing records and never creates an attempt', async () => {
  const { ctx, d, save } = scenario('ines', 25);
  const p = {
    kind: 'ines',
    parents: ['iguanodon', 'nothosaurus'],
    samples: [],
    method: 'explore',
    focus: 'balanced',
  };
  await save(p);
  expect(
    (await fieldReport(ctx, d)).zones[0].notes.filter((n) => n.includes('환경 스트레스')),
  ).toHaveLength(2);
  await expect(save({ ...p, other: p })).rejects.toThrow('45');
  ctx.park.level = 50;
  await save({ ...p, method: 'restore', other: p });
  expect((await fieldReport(ctx, d)).zones[0].notes.join(' ')).toContain('연구자료가 없어요');
  expect(ctx.park.experimentalHybridJobs).toHaveLength(0);
  await expect(save({ ...p, samples: ['unowned'] })).rejects.toThrow();
});
it('Nadia prices each ordered construction once and keeps actual inventory untouched', async () => {
  const { ctx, d, z, save } = scenario('nadia');
  const plant = building(
    'mill',
    EARLY_PRODUCTION_RECIPES.find((b) => b.material === 'wood')!.buildingTypeId,
    1,
    1,
  );
  ctx.park.buildings.push(plant);
  z.buildings.push(plant.id);
  const jobs = [...investmentPlans(ctx).plans.values()]
    .filter((j) => !j.id.startsWith('tech:'))
    .slice(0, 3)
    .map((j) => j.id);
  const p = { kind: 'nadia', priority: 'protect', plant: plant.id, finish: 'stone', jobs };
  await save(p);
  await expect(save({ ...p, plant: 'unowned' })).rejects.toThrow();
  await expect(save({ ...p, jobs: [jobs[0], jobs[0]] })).rejects.toThrow();
  const before = JSON.stringify(ctx.park);
  const result = await fieldReport(ctx, d);
  expect(result.plants?.[0].id).toBe('mill');
  expect(result.zones[0].notes).toHaveLength(3 + jobs.length);
  expect(JSON.stringify(ctx.park)).toBe(before);
  ctx.park.level = 25;
  await expect(save(p)).rejects.toThrow();
});
it('Yujin only reuses a bus after each return, protects manual stops and preserves the seat limit', async () => {
  const { ctx, d, save } = scenario('yujin');
  ctx.park.buildings.push(building('far', 'habitat-grassland', 2, 2));
  await save({ kind: 'yujin', travel: 'shuttle', stops: ['grass'], full: 'far' });
  expect(journeyStops({ design: d }, 'one', true)).toEqual(['far']);
  expect(journeyStops({ design: d, policy: { active: [], manual: ['far'] } }, 'one', true)).toEqual(
    [],
  );
  const [first, second] = timeJourneys(
    ['x', 'y'],
    new Map([
      ['x', 15],
      ['y', 21],
    ]),
    AT,
  );
  expect(second.depart).toBeGreaterThan(first.end);
  const c = { walk: 75000, extra: first } as Course;
  expect(step(c, AT, AT + 120000, [], () => 11).bus).toBe(first.depart);
  expect(step(c, AT, AT + 120000, [], () => PARK_SHUTTLE.seats).bus).toBeUndefined();
  expect(step(c, first.depart + 1, AT + 120000, [], () => 0).bus).toBeUndefined();
});
it('rechecks the local stop and the linked zone after the journey was planned', async () => {
  const { ctx, z, d, save } = scenario('yujin');
  ctx.park.buildings.push(building('far', 'habitat-grassland', 2, 2));
  z.buildings = ['grass'];
  d.zones.push({ id: 'two', name: '먼 전시', buildings: ['far'] });
  d.link = ['one', 'two'];
  await save({ kind: 'yujin', travel: 'shuttle', stops: ['grass', 'far'] });
  expect(journeyStops({ design: d }, 'one', false)).toEqual(['grass', 'far']);
  delete d.link;
  expect(journeyStops({ design: d }, 'one', false)).toEqual([]);
  d.link = ['one', 'two'];
  await save({ kind: 'yujin', travel: 'shuttle', stops: ['grass'], full: 'far' });
  z.buildings = [];
  expect(journeyStops({ design: d }, 'one', true)).toEqual([]);
});
it('a purchased standby bus changes a real visitor arrival, not ticket price or capacity', async () => {
  const { ctx } = scenario('yujin');
  const { park } = ctx;
  park.buildings.push(building('far', 'habitat-grassland', 2, 2));
  park.dinosaurs.push({ ...dinosaur('trike', 'triceratops'), positionX: 3, positionY: 3 });
  park.shuttleService = { requestIds: ['a'], routes: [] };
  const base = admissionSnapshot(park, AT);
  const distance = base.shuttle.state.destinations.find((d) => d.exhibitId === 'far')!.distance!;
  const trips = timeJourneys(['far'], new Map([['far', distance]]), AT);
  park.shuttleService = {
    requestIds: ['a'],
    routes: [],
    journey: { zone: 'one', revision: 1, trips },
  };
  const snap = admissionSnapshot(park, AT);
  expect(snap.occupancyCapacity).toBe(base.occupancyCapacity);
  expect(snap.shuttle.state.unassignedBusCount).toBe(0);
  const t = new TrafficLedger(null, null, Infinity);
  t.configure(
    park,
    snap,
    admissionDiagnosis(snap, undefined, AT).exhibits,
    new Set(['far', 'grass']),
    AT,
  );
  const guest = t.offer(1, trips[0].depart - 1000, 120, 'far', 'far', false, {
    price: 3,
    online: true,
  });
  expect(guest.bus).toBe(trips[0].depart);
  t.advance(guest.at);
  expect(t.data.boardings).toBe(1);
  expect(admissionSnapshot(park, trips[0].end).shuttle.state.unassignedBusCount).toBe(1);
});
