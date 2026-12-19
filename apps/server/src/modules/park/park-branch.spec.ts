import { readTraffic } from './policy-traffic-ledger';
import { GOLD_VAULT_ID } from '@dino-park/game-data';
import {
  PARK_BRANCH,
  type BranchVehicle,
  type ParkBranchRequest,
  getIslandParcelCatalog,
  getParkBranchRoads,
  ownsParkTile,
} from '@dino-park/shared';
import { AT, building, dinosaur } from './park-admission.fixtures';
import { setup } from './park-operations.fixtures';
import { admissionSnapshot } from './park-admission.logic';
import { newBranch, readBranch } from './park-branch-state';
import { BranchTransit } from './park-branch-transit';
import { branchView } from './park-branch';
import { ParkParcelsService } from './park-parcels.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ResourcesService } from '../resources/resources.service';
import { getStorageLimits } from '../economy/park-storage-limits';

const id = 'crescent-v2:108:28';
const roads = getParkBranchRoads([{ x: 0, y: 0, width: 20, height: 20 }], getIslandParcelCatalog());
function initial() {
  const s = setup();
  const { park } = s;
  park.level = 25;
  park.firstVisitorsRewarded = true;
  park.islandParcelIds = [];
  s.currency.gold = 70000;
  park.buildings.find((b) => b.id === 'gate')!.level = 5;
  park.buildings.push({ ...building('vault', GOLD_VAULT_ID, 1, 1), level: 8 });
  park.harborService = { targetLevel: 3, completesAt: AT };
  for (const [x, y] of [
    [3, 8],
    [8, 3],
    [3, 3],
  ]) {
    park.buildings.push(building('pen' + x + '-' + y, 'habitat-grassland', x, y));
    park.dinosaurs.push({ ...dinosaur('d' + x + '-' + y), positionX: x + 1, positionY: y + 1 });
  }
  const snap = admissionSnapshot(park, AT);
  expect(snap.exhibits.size).toBe(4);
  park.roadLayout = snap.pathTiles;
  const db = {
    $transaction: (call: (t: unknown) => unknown) => call(s.tx),
  } as unknown as PrismaService;
  const service = new ParkParcelsService(db, s.service, new ResourcesService(db, s.service));
  const change = (action: ParkBranchRequest['action'], quotedGold = 0, vehicle?: BranchVehicle) =>
    service.changeBranch('user', {
      parcelId: id,
      revision: readBranch(park.harborService)?.revision ?? 0,
      action,
      quotedGold,
      vehicle,
    });
  return { ...s, change, service };
}

function place(s: Pick<ReturnType<typeof initial>, 'park'>) {
  const p = s.park;
  const b = readBranch(p.harborService)!;
  const { x, y } = b.gate;
  p.buildings.push(building('branch-grass', 'habitat-grassland', x + 3, y));
  p.dinosaurs.push({ ...dinosaur('branch-para'), positionX: x + 4, positionY: y + 1 });
  p.roadLayout = [
    ...(p.roadLayout as { x: number; y: number }[]),
    { x: x + 1, y },
    { x: x + 2, y },
  ];
}
function operating(vehicle?: BranchVehicle, parcelId = id) {
  const s = initial();
  if (!vehicle) return s;
  const b = newBranch(parcelId, roads.get(parcelId)!);
  s.park.harborService = { targetLevel: 3, completesAt: AT, branch: b };
  s.park.islandParcelIds = [parcelId];
  place(s);
  b.completesAt = AT;
  b.vehicle = vehicle;
  b.vehicles = [vehicle];
  b.open = b.openedBefore = true;
  expect(branchView(s.park, AT).site?.capacity).toBe(24);
  return s;
}

beforeEach(() => jest.useFakeTimers().setSystemTime(AT));
afterEach(() => {
  jest.useRealTimers();
});

it('charges each investment only once, allows postponement and requires opt-in opening', async () => {
  const { service, change, park, currency } = initial();
  park.isOpen = false;
  park.level = 24;
  await expect(change('buy', 16000)).rejects.toThrow(/25/);
  park.level = 25;
  const quote = (await service.get('user')).branch!.offers[id];
  expect(quote).toEqual({ length: 97, cost: 19400, seconds: 11640 });
  await expect(change('buy', 1)).rejects.toThrow(/견적/);
  const bought = await change('buy', 16000);
  expect(bought.gold).toBe(54000);
  const site = bought.branch!.site!;
  expect(site.status).toBe('owned');
  for (const { x, y } of site.road.tiles)
    expect(ownsParkTile(20, 20, null, x, y, park.islandParcelIds)).toBe(false);
  expect(ownsParkTile(20, 20, null, 108, 28, park.islandParcelIds)).toBe(true);
  await expect(change('buy', 16000)).rejects.toThrow();
  jest.setSystemTime(AT + 86400000);
  expect((await service.get('user')).branch!.site!.status).toBe('owned');
  const before = currency.gold;
  const build = (await change('build', quote.cost)).branch!.site!;
  expect(currency.gold).toBe(before - 19400);
  await expect(change('build', quote.cost)).rejects.toThrow();
  jest.setSystemTime(build.completesAt! - 1);
  await expect(change('assign', 2000, 'jeep')).rejects.toThrow();
  jest.setSystemTime(build.completesAt!);
  expect((await service.get('user')).branch!.site!.status).toBe('ready');
  await change('assign', 2000, 'jeep');
  await expect(change('open')).rejects.toThrow(/전시/);
  park.isOpen = true;
  place({ park });
  expect((await change('open')).branch!.site!.status).toBe('open');
  expect((await change('close')).branch!.site!.status).toBe('closed');
  const left = currency.gold;
  await change('open');
  expect(currency.gold).toBe(left);
});

it('does not sell tickets at boarding, drain the shared vault or duplicate early closure receipts', async () => {
  const s = operating('bus');
  await s.settle(180);
  const b = readBranch(s.park.harborService)!;
  expect(b.operatingGold).toBeGreaterThan(0);
  expect(b.admissionGold).toBe(0);
  jest.setSystemTime(AT + 180000);
  await s.change('close');
  await expect(s.change('assign', 2000, 'jeep')).rejects.toThrow(/돌아/);
  await expect(s.change('open')).rejects.toThrow(/돌아/);
  await s.settle(1200);
  expect(readBranch(s.park.harborService)).toMatchObject({ guests: [], totalVisitors: 0 });
  jest.setSystemTime(AT + 1200000);
  await s.change('assign', 2000, 'jeep');
  const before = s.currency.gold;
  await s.change('assign', 0, 'bus');
  expect(s.currency.gold).toBe(before);
});

it('cannot open or dispatch when only the remote exhibition is connected', async () => {
  const s = operating('jeep');
  const branch = readBranch(s.park.harborService)!;
  s.park.dinosaurs = s.park.dinosaurs.filter((d) => d.id === 'branch-para');
  expect(branchView(s.park, AT).site?.unavailableReason).toMatch(/본점/);
  await s.settle(3600);
  expect(readBranch(s.park.harborService)).toMatchObject({ totalVisitors: 0, operatingGold: 0 });
  expect(branch.road.length).toBeGreaterThan(0);
});

it('respects the return timetable and one booth even on a one-tile bus route', () => {
  const parcel = 'crescent-v2:-8:-8';
  const b = newBranch(parcel, roads.get(parcel)!);
  expect(b.road.length).toBe(1);
  b.vehicle = 'bus';
  const transit = new BranchTransit(
    b,
    {
      capacity: 48,
      exhibitIds: ['a'],
      speciesByExhibit: { a: ['parasaurolophus'] },
      walkSeconds: { a: 5 },
      demandPerMinute: 16,
    },
    16,
    120,
    jest.fn(),
    jest.fn(),
  );
  b.waiting = 24;
  transit.advance(AT, 5000, 10000);
  expect(b.nextDeparture).toBe(AT + 28000);
  transit.advance(AT + 28000, 5000, 10000);
  expect(b.guests).toHaveLength(24);
  expect(new Set(b.guests.map((g) => g.enterAt)).size).toBe(24);
  for (const { returnAt } of b.guests) {
    expect((returnAt - AT) % 28000).toBe(0);
    expect(b.guests.filter((g) => g.returnAt === returnAt).length).toBeLessThanOrEqual(12);
  }
});

it('is invariant to polling and never charges more than once per visitor', async () => {
  async function run(interval: number) {
    const s = operating('bus');
    for (let t = interval; t <= 3600; t += interval) await s.settle(t);
    const site = branchView(s.park, AT + 3600000).site!;
    expect(site.totalVisitors).toBeGreaterThan(30);
    expect(site.admissionGold).toBe(site.totalVisitors * 3);
    expect(s.park.totalAdmissionGold).toBe(s.park.totalVisitors * 3);
    expect(s.park).toMatchObject({ growthJournal: { earned: { 'exhibit:branch-grass': 25 } } });
    return {
      visitors: s.park.totalVisitors,
      site: site.totalVisitors,
      fees: site.operatingGold,
      gold: s.currency.gold,
    };
  }
  expect(await run(3600)).toEqual(await run(60));
}, 30000);

it('stops dispatches at a full shared vault and cannot cash in cancelled tickets on resume', async () => {
  const s = operating('bus');
  await s.settle(180);
  const fee = readBranch(s.park.harborService)!.operatingGold;
  expect(fee).toBeGreaterThan(0);
  const { goldCapacity } = getStorageLimits(s.park.buildings, AT);
  s.currency.gold = goldCapacity;
  await s.settle(3600);
  expect(readBranch(s.park.harborService)).toMatchObject({
    operatingGold: fee,
    totalVisitors: 0,
    guests: [],
    waiting: 0,
    landing: null,
  });
  expect(s.currency.gold).toBe(goldCapacity);
  s.currency.gold -= 10000;
  await s.settle(3610);
  expect(readBranch(s.park.harborService)!.admissionGold).toBe(0);
  await s.settle(7200);
  expect(readBranch(s.park.harborService)!.totalVisitors).toBeGreaterThan(0);
});

async function day(diverse: boolean, v?: BranchVehicle, parcelId = id, connected = 30) {
  const s = operating(v, parcelId);
  if (diverse) {
    ['iguanodon', 'triceratops', 'gallimimus'].forEach((speciesId, i) => {
      s.park.dinosaurs[i + 1].speciesId = speciesId;
    });
    if (v) s.park.dinosaurs[4].speciesId = 'edmontosaurus';
  }
  let net = 0;
  for (const start of [0, 720]) {
    s.park.onlineUntil = new Date(AT + (start + connected) * 60000);
    for (const min of [start + connected, start + 720]) {
      const { gross, visitors, maintenance } = await s.settle(min * 60);
      expect(gross).toBe(visitors * 3);
      net += gross - maintenance;
    }
  }
  const b = readBranch(s.park.harborService);
  expect(s.currency.gold - 70000).toBe(net);
  return {
    diverse,
    parcelId,
    v: v ?? 'main',
    connected,
    paid: s.park.totalVisitors,
    local: b?.totalVisitors ?? 0,
    fares: b?.admissionGold ?? 0,
    fees: b?.operatingGold ?? 0,
    net,
  };
}
it.each([false, true])(
  'compares a day of the same Lv.25 park with no branch, jeep or bus (mixed species: %s)',
  async (diverse) => {
    const results = [];
    for (const v of [undefined, 'jeep', 'bus'] as const) results.push(await day(diverse, v));
    if (process.env.BRANCH_REPORT) {
      for (const connected of [0, 120])
        for (const v of [undefined, 'jeep', 'bus'] as const)
          results.push(await day(diverse, v, id, connected));
      for (const parcel of ['crescent-v2:28:14', 'crescent-v2:100:76'])
        for (const v of ['jeep', 'bus'] as const) results.push(await day(diverse, v, parcel));
      process.stdout.write(JSON.stringify(results) + '\n');
    }
    const [base, jeep, bus] = results;
    expect(Math.min(jeep.net, bus.net)).toBeGreaterThan(base.net);
    expect(diverse ? bus.net - jeep.net : jeep.net - bus.net).toBeGreaterThan(0);
    expect(results[2].local).toBeGreaterThan(results[1].local);
    expect(results[1].local).toBeGreaterThan(0);
    expect(results[2].fees % PARK_BRANCH.vehicles.bus.goldPerTrip).toBe(0);
  },
  90000,
);

it('quotes and charges the same Yujin branch discount without spending adjacent credit', async () => {
  const { service, change, park, currency, tx } = initial();
  park.isOpen = false;
  park.leaderId = 'yujin';
  Object.assign(tx.storyFlag, { findUnique: async () => null });
  const quote = (await service.get('user')).branch!.offers[id];
  expect(quote).toEqual({ length: 97, cost: 18430, seconds: 11640 });
  const land = await change('buy', 14400);
  expect(land.branch!.site!.road.cost).toBe(18430);
  const built = await change('build', 18430);
  expect(built.branch!.site!.road.cost).toBe(18430);
  expect(currency.gold).toBe(70000 - 14400 - 18430);
});

it('keeps branch first arrivals and ticket samples independent of the main gate', async () => {
  const s = operating('bus');
  await s.settle(1800);
  const site = readBranch(s.park.harborService)!;
  const branch = site.traffic!;
  const main = readTraffic(s.park.harborService);
  expect(branch.viewing).not.toBe(main.viewing);
  for (const d of [main, branch]) {
    expect(d.viewing.generation).toBeGreaterThan(0);
    for (const period of ['online', 'offline'] as const) {
      const set = d.viewing[period];
      const counted = set.recent.reduce((n, c) => n + c.n, set.current.n);
      expect(counted + set.unknown).toBeLessThanOrEqual(d[period].settled);
    }
    for (const period of [d.online, d.offline]) {
      expect(period.arrived + period.missed).toBe(period.settled);
    }
    expect(d.online.settled + d.offline.settled + d.current.length).toBe(
      d.online.tickets + d.offline.tickets,
    );
  }
  expect(branch.online.tickets + branch.offline.tickets).toBe(site.totalVisitors);
  expect(main.online.tickets + main.offline.tickets + site.totalVisitors).toBe(
    s.park.totalVisitors,
  );
  expect(branch.arrivalsByExhibit['branch-grass']).toBeGreaterThan(30);
  expect(main.arrivalsByExhibit['branch-grass']).toBeUndefined();
});
