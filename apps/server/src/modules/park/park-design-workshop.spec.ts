import { type DesignZone, type ParkDesign } from '@dino-park/shared';
import { AT, building, dinosaur, world } from './park-admission.fixtures';
import { changeWorkshop, workshopReport } from './park-design-workshop';
import type { PolicyContext } from './policy-types';

const zone: DesignZone = { id: 'z', name: '초원길', buildings: ['grass', 'hill'], sign: 'para' };
function sample() {
  const park = world();
  park.buildings.push(building('hill', 'habitat-grassland', 14, 7));
  park.dinosaurs.push({ ...dinosaur('other'), positionX: 15, positionY: 8 });
  park.buildings[0].habitatEnrichment = {
    revision: 1,
    props: [{ kind: 'tree', x: 0, y: 0 }],
    owned: ['tree'],
  };
  const ctx = {
    now: AT + 60000,
    gold: 50000,
    tx: { storyFlag: { findMany: async () => [] } },
    active: [],
    park: {
      ...park,
      level: 50,
      technologyResearch: [],
      growthClaims: [],
      productionJobs: [],
      user: { greatFigures: [] },
      islandParcelIds: [],
      experimentalHybridJobs: [],
      rideVenues: [],
      resourceInventory: [
        { material: 'stone', quality: 0, amount: 300 },
        { material: 'wood', quality: 0, amount: 300 },
      ],
    },
  } as unknown as PolicyContext;
  const design: ParkDesign = { revision: 0, zones: [zone] };
  async function write(value: unknown) {
    design.workshop = await changeWorkshop(value, ctx, zone, design);
    return design.workshop;
  }
  async function reports() {
    return (await workshopReport(ctx, design)).previews;
  }
  return { ctx, design, write, reports };
}
test('only unlocked plans and owned integer tiles can be stored, clearing the outline leaves drafts', async () => {
  const { ctx, write } = sample();
  ctx.park.level = 27;
  await expect(write({ feature: 28, tiles: [{ x: 4, y: 4 }] })).rejects.toThrow();
  ctx.park.level = 50;
  await expect(write({ feature: 27, home: 'grass', slot: 2 })).rejects.toThrow();
  await expect(write({ feature: 28, tiles: [{ x: 1.5, y: 5 }] })).rejects.toThrow();
  await expect(write({ feature: 28, tiles: [{ x: 1000, y: 0 }] })).rejects.toThrow();
  const tiles = [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ];
  await write({ feature: 27, home: 'grass', roads: [], gold: 1000 });
  const data = await write({ feature: 28, tiles });
  expect(data.outline?.tiles).toHaveLength(1);
  expect(data.plans[0]).not.toHaveProperty('gold');
  expect(await write({ feature: 28, remove: true })).toMatchObject({ plans: [{ feature: 27 }] });
});
test('independent layouts and mirrored landscaping recalculate their own prices and occupied tiles', async () => {
  const { ctx, write, reports } = sample();
  const before = JSON.stringify(ctx.park);
  await write({ feature: 27, home: 'grass', slot: 0, plants: [{ x: 8, y: 8, kind: 'tree' }] });
  await write({ feature: 27, home: 'grass', slot: 1, plants: [{ x: 9, y: 9, kind: 'pond' }] });
  await write({ feature: 37, source: 'grass', home: 'hill', flip: true });
  const views = await reports();
  expect(views[0].lines.join(' ')).toContain('비용 0골드');
  expect(views[1].collision).toContainEqual(expect.objectContaining({ x: 9, y: 9 }));
  expect(views[2].points).toContainEqual({ x: 16, y: 7, kind: 'tree' });
  expect(views[2].lines.join(' ')).toContain('600골드');
  expect(JSON.stringify(ctx.park)).toBe(before);
});
test('two groups can trade, a pending ride blocks a subsequent preview without changing either group', async () => {
  const { ctx, write, reports } = sample();
  await write({ feature: 34, out: 'para', incoming: 'other' });
  expect((await reports())[0]).toMatchObject({
    title: '교대 후 무리',
    points: [
      { x: 9, y: 9 },
      { x: 15, y: 8 },
    ],
  });
  ctx.park.rideVenues.push({ pendingDinosaurId: 'para' } as never);
  expect((await reports())[0].issue).toContain('탑승');
  expect(ctx.park.dinosaurs[0].positionX).toBe(9);
});
test('quotes use available funds, existing figure bonuses, and drop paid builds', async () => {
  const { ctx, write, reports } = sample();
  ctx.park.user.greatFigures.push({
    figureId: 'gf-011',
    level: 4,
    assignedBuildingId: 'office',
  } as never);
  ctx.park.buildings.push({
    ...building('office', 'operation-admin-office', 0, 0),
    assignedGreatFigureId: 'gf-011',
  });
  const selected = ['road', 'build:habitat-grassland:3'];
  await write({ feature: 36, jobs: selected });
  await write({ feature: 42, jobs: selected });
  ctx.gold = 1;
  const previews = await reports();
  expect(previews[0].issue).toContain('골드');
  expect(previews[1].lines.join(' ')).toMatch(/공사 시간 단축 [\d.]+% → [\d.]+%/);
  ctx.park.buildings.push(building('new', 'habitat-grassland', 3, 5));
  expect((await reports())[0].issue).toContain('결제');
});
test('route plans replay real path edges and reject closed, disconnected and manual stops', async () => {
  const { ctx, write, reports } = sample();
  const before = JSON.stringify(ctx.park);
  await write({ feature: 29, first: 'grass', last: 'hill' });
  const path = (await reports())[0].path!;
  expect(path.length).toBeGreaterThan(1);
  expect(path[0]).toEqual(path.at(-1));
  await write({ feature: 39, first: 'grass', last: 'hill', via: path[1] });
  await write({ feature: 43, first: 'grass' });
  await write({ feature: 43, first: 'grass', last: 'hill', slot: 1 });
  await write({ feature: 48, first: 'grass', incident: 'face' });
  const r = await reports();
  expect(r[1].lines.join(' ')).toContain('경유지');
  expect(r[2].steps).toHaveLength(2);
  expect(r[3].steps).toHaveLength(3);
  expect(r[4].lines.join(' ')).toContain('예상 손님');
  expect(JSON.stringify(ctx.park)).toBe(before);
  ctx.manual = ['hill'];
  expect((await reports())[0].issue).toContain('직접 관리');
  ctx.park.isOpen = false;
  expect((await reports())[2].issue).toBeDefined();
});
test('blueprints preserve geometry only and must be within owned land', async () => {
  const { write, reports } = sample();
  await expect(write({ feature: 47, anchor: { x: 19, y: 19 } })).rejects.toThrow();
  const plan = await write({ feature: 47, anchor: { x: 2, y: 2 } });
  expect(JSON.stringify(plan)).not.toMatch(/para|other|treeOwner|gold|figure/);
  expect((await reports())[0].points).toHaveLength(18);
});
test('bus incident replays a fully settled sailing without consuming visitors or changing the fleet', async () => {
  const { ctx, write, reports } = sample();
  const b = ctx.park.buildings.find((o) => o.id === 'hill')!;
  b.positionX = 2;
  b.positionY = 2;
  ctx.park.dinosaurs[1].positionX = 3;
  ctx.park.dinosaurs[1].positionY = 3;
  ctx.park.shuttleService = {
    requestIds: ['a', 'b'],
    routes: [{ exhibitId: 'hill', busCount: 2, departureIntervalSeconds: 30 }],
  };
  ctx.park.harborService = {
    traffic: {
      schema: 1,
      current: [],
      voyages: [
        { departure: AT - 1000000, paid: 13, closed: 13, pending: 0 },
        { departure: AT - 900000, paid: 33, closed: 32, pending: 1 },
      ],
    },
  };
  const original = JSON.stringify(ctx.park);
  await write({ feature: 48, first: 'hill', incident: 'bus' });
  const preview = (await reports())[0];
  expect(preview.issue).toBeUndefined();
  expect(preview.lines.join(' ')).toContain('최근 완료 배편 13명');
  expect(JSON.stringify(ctx.park)).toBe(original);
});

test('an unmet reserve cannot block a free road, but puts the first paid job on hold', async () => {
  const { ctx, write, reports } = sample();
  ctx.active = [1];
  ctx.gold = 14174;
  ctx.reserve = 26000;
  await write({ feature: 36, jobs: ['road'] });
  expect((await reports())[0].issue).toBeUndefined();
  await write({ feature: 36, jobs: ['road', 'build:amenity-bench:1'] });
  const report = (await reports())[0];
  expect(report.issue).toMatch(/2번째.*12,126/);
  expect(report.lines[0]).toContain('26,000');
});
