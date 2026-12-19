import { ICE_CREAM_STALL_ID } from '@dino-park/shared';
import { AT, building, dinosaur } from './park-admission.fixtures';
import { admissionSnapshot } from './park-admission.logic';
import { setup } from './park-operations.fixtures';
import { ParkHabitatEnrichmentService } from './park-habitat-enrichment.service';
import { ParkIceCreamController } from './park-ice-cream.controller';
import { readHabitatEnrichment } from './park-habitat-enrichment.logic';

const hour = 3600;
function staffedPark() {
  const s = setup();
  s.park.level = 20;
  s.park.dinosaurs = Array.from({ length: 6 }, (_, i) => ({
    ...dinosaur(String(i), 'gallimimus'),
    positionX: 8 + (i % 3),
    positionY: 8 + Math.floor(i / 3),
    hunger: 10 + i,
  }));
  s.constructionStock.set('feed', 30);
  const prisma = { $transaction: (fn: (tx: unknown) => unknown) => fn(s.tx) } as never;
  const keeper = new ParkHabitatEnrichmentService(prisma, s.service, {} as never);
  const cleaner = new ParkIceCreamController(prisma, s.service);
  return {
    ...s,
    read: () => s.service.readOperationsInTransaction(s.tx as never, 'user'),
    resize: (revision: number, target: number) =>
      keeper.assignKeeper('user', 'grass', revision, undefined, target),
    changeCleaners: (revision: number, targetCount: number) =>
      cleaner.assign('user', { buildingId: 'stall', revision, targetCount }),
  };
}

describe('individual employee advice, scheduling and upkeep', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(AT));
  afterEach(() => jest.useRealTimers());

  it('shows a shortage without hiring, covers only the five hungriest, then increases coverage after a player hire', async () => {
    const s = staffedPark();
    const first = await s.read();
    expect(first.staffTeams?.[0]).toMatchObject({
      job: 'keeper',
      hourlyGold: 5,
      staffing: { count: 0, recommended: 2 },
    });
    expect(first.staffHourlyGold).toBe(0);
    expect((await s.read()).staffHourlyGold).toBe(0);
    const one = await s.resize(0, 1);
    expect(one.keeper.staffing).toMatchObject({ count: 1, recommended: 2 });
    await s.settle(6 * hour);
    const state = readHabitatEnrichment(s.park.buildings[0])!;
    expect(state.keeper?.report).toMatchObject({ fed: 5, uncovered: 1, unfed: 0 });
    expect(s.park.dinosaurs.filter((d) => d.lastFedAt.getTime() === AT).map((d) => d.id)).toEqual([
      '0',
    ]);
    expect(s.constructionStock.get('feed')).toBe(25);
    jest.setSystemTime(AT + 6 * hour * 1000);
    const two = await s.resize(state.revision, 2);
    expect(two.keeper.staffing).toMatchObject({ count: 2, recommended: 2, addEffect: null });
    expect((await s.read()).staffHourlyGold).toBe(10);
    expect(s.constructionStock.get('feed')).toBe(25);
    await s.settle(18 * hour);
    expect(readHabitatEnrichment(s.park.buildings[0])?.keeper?.report).toMatchObject({
      fed: 6,
      unfed: 0,
    });
    expect(s.constructionStock.get('feed')).toBe(19);
    jest.setSystemTime(AT + 18 * hour * 1000);
    s.park.dinosaurs.splice(1);
    const smaller = await s.read();
    expect(smaller.staffTeams?.[0].staffing).toMatchObject({ count: 2, recommended: 1 });
    expect(smaller.staffHourlyGold).toBe(10);
    await s.resize(two.revision, 1);
    expect((await s.read()).staffHourlyGold).toBe(5);
  });

  it('separates food shortages from the staff limit without spending gold on extra meals', async () => {
    const s = staffedPark();
    s.constructionStock.set('feed', 2);
    await s.resize(0, 1);
    await s.settle(6 * hour);
    expect(readHabitatEnrichment(s.park.buildings[0])?.keeper?.report).toMatchObject({
      fed: 2,
      feedSpent: 2,
      goldSpent: 0,
      uncovered: 1,
      unfed: 3,
    });
  });

  it('charges for each cleaner only after a manual change, and recommends cutting staff when the shop goes quiet', async () => {
    const s = staffedPark();
    s.park.leaderId = 'sora';
    s.park.buildings.push(building('stall', ICE_CREAM_STALL_ID, 12, 12));
    s.park.iceCreamService = {
      buildingId: 'stall',
      litter: 20,
      stops: [],
      served: 200,
      missed: 0,
      demandCarry: 0,
      litterCarry: 0,
      mainRoadStopSeconds: 0,
      lastVisitAt: AT,
      litterEvents: Array.from({ length: 20 }, (_, i) => AT - i * 60_000),
    };
    const area = (await s.read()).staffTeams?.find((a) => a.job === 'cleaner');
    expect(area?.staffing).toMatchObject({ count: 0, recommended: 3 });
    const a = await s.changeCleaners(0, 1);
    expect((await s.read()).staffHourlyGold).toBe(3.6);
    const b = await s.changeCleaners(a.cleaner.revision, 2);
    const snapshot = admissionSnapshot(s.park, AT);
    expect(snapshot.staffHourlyGold).toBe(7.2);
    expect(b.cleaner.staffing?.currentEffect).toContain('60분');
    s.park.isOpen = false;
    await s.settle(3 * hour);
    jest.setSystemTime(AT + 3 * hour * 1000);
    const quiet = await s.read();
    expect(quiet.staffTeams?.find((a) => a.job === 'cleaner')?.staffing).toMatchObject({
      count: 2,
      recommended: 0,
    });
    expect(quiet.staffHourlyGold).toBe(7.2);
    await s.changeCleaners(b.cleaner.revision, 1);
    expect((await s.read()).staffHourlyGold).toBe(3.6);
  });
});
