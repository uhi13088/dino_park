import { nextKeeperAppointment } from './design-keeper';
import { KeeperSchedule } from './park-keeper-schedule';
import { AT, building, dinosaur } from './park-admission.fixtures';
import { admissionSnapshot } from './park-admission.logic';
import { readHabitatEnrichment } from './park-habitat-enrichment.logic';
import { globalKeeperPlan, resizeKeepers } from './park-keeper-roster';
import { setup } from './park-operations.fixtures';

const hour = 3600;
function parkWithTwoMeadows(meals = 30) {
  const s = setup();
  s.park.level = 20;
  s.park.buildings.push(building('west', 'habitat-grassland', 3, 8));
  s.park.dinosaurs = Array.from({ length: 6 }, (_, i) => ({
    ...dinosaur(String(i), 'gallimimus'),
    positionX: (i % 2 ? 3 : 8) + Math.floor(i / 2),
    positionY: 9,
    hunger: i * 8,
  }));
  s.constructionStock.set('feed', meals);
  const plan = (elapsed = 0) => globalKeeperPlan(s.park, AT + elapsed * hour * 1000);
  const resize = (count: number, elapsed = 0) =>
    resizeKeepers(s.tx as never, s.park, AT + elapsed * hour * 1000, count);
  return { ...s, plan, resize };
}

describe('park-wide keeper staffing', () => {
  it('pools work across meadows, keeps one payroll and revisits the skipped animal first', async () => {
    const s = parkWithTwoMeadows();
    expect(s.plan().staffing).toMatchObject({ count: 0, recommended: 2 });
    await expect(s.resize(2)).rejects.toThrow('한 명씩');
    await s.resize(1);
    expect(s.plan()).toMatchObject({ revision: 1, staffing: { count: 1, recommended: 2 } });
    await s.settle(6 * hour);
    expect(s.park.dinosaurs.filter((d) => +d.lastFedAt === AT).map((d) => d.id)).toEqual(['0']);
    expect(s.constructionStock.get('feed')).toBe(25);
    expect(readHabitatEnrichment(s.park.buildings[0])?.keeper?.report).toMatchObject({
      fed: 2,
      feedSpent: 2,
      uncovered: 1,
    });
    expect(readHabitatEnrichment(s.park.buildings[2])?.lastReport).toMatchObject({
      fed: 3,
      feedSpent: 3,
    });
    expect(admissionSnapshot(s.park, AT + 6 * hour * 1000).staffHourlyGold).toBe(5);
    await s.settle(18 * hour);
    expect(+s.park.dinosaurs[0].lastFedAt).toBe(AT + 18 * hour * 1000);
    expect(s.constructionStock.get('feed')).toBe(20);
    expect(s.plan(18).staffing.count).toBe(1);
  });
  it('uses the last meals for the globally hungriest animals even across A-B-A visits', async () => {
    const s = parkWithTwoMeadows(3);
    await s.resize(1);
    await s.settle(6 * hour);
    expect(s.park.dinosaurs.filter((d) => +d.lastFedAt > AT).map((d) => d.id)).toEqual([
      '3',
      '4',
      '5',
    ]);
    expect(readHabitatEnrichment(s.park.buildings[0])?.keeper?.report).toMatchObject({
      fed: 1,
      unfed: 1,
      uncovered: 1,
    });
    expect(readHabitatEnrichment(s.park.buildings[2])?.lastReport).toMatchObject({
      fed: 2,
      unfed: 1,
    });
    expect(s.constructionStock.get('feed')).toBe(0);
  });
  it('does not restart the clock, duplicate visits or fire someone when demand falls', async () => {
    const s = parkWithTwoMeadows();
    await s.resize(1);
    await s.settle(4 * hour);
    await s.resize(2, 4);
    await s.settle(6 * hour);
    expect(s.constructionStock.get('feed')).toBe(24);
    s.park.dinosaurs = s.park.dinosaurs.filter((d) => d.positionX < 8);
    expect(s.plan(6).staffing).toMatchObject({ count: 2, recommended: 1 });
    await s.resize(1, 6);
    await s.settle(18 * hour);
    expect(s.constructionStock.get('feed')).toBe(21);
    expect(readHabitatEnrichment(s.park.buildings[2])?.lastReport?.fed).toBe(3);
    s.park.dinosaurs = [];
    expect(s.plan(18).staffing).toMatchObject({ count: 1, recommended: 0 });
    await s.resize(0, 18);
    expect(s.plan(18)).toMatchObject({ revision: 4, staffing: { count: 0, recommended: 0 } });
  });
  it('honours prepaid coverage for one contract while pooling other staff', async () => {
    const s = parkWithTwoMeadows();
    s.park.buildings[2].habitatEnrichment = {
      revision: 7,
      owned: [],
      props: [],
      keeper: { startedAt: AT, usesSharedFeed: true },
    };
    await s.resize(1);
    await s.resize(2);
    expect(s.plan()).toMatchObject({ revision: 9, prepaidCount: 1, staffing: { count: 2 } });
    expect(admissionSnapshot(s.park, AT).staffHourlyGold).toBe(5);
    await s.settle(6 * hour);
    expect(s.constructionStock.get('feed')).toBe(24);
    expect(readHabitatEnrichment(s.park.buildings[2])?.keeper?.report?.fed).toBe(3);
    await s.settle(18 * hour);
    expect(s.constructionStock.get('feed')).toBe(18);
    expect(s.plan(18).prepaidCount).toBe(0);
    expect(admissionSnapshot(s.park, AT + 18 * hour * 1000).staffHourlyGold).toBe(10);
  });
  it('shares Alex emergency timing between exhibits and the forecast without a second contract', async () => {
    const s = parkWithTwoMeadows();
    s.park.leaderId = 'alex';
    s.park.level = 45;
    const [east, , west] = s.park.buildings;
    const program = {
      kind: 'alex',
      slot: 0,
      since: AT,
      plans: [{ mode: 'quiet', primary: west.id }],
    };
    Object.assign(s.park, {
      growthJournal: {
        policy: { active: [37] },
        design: { zones: [{ id: 'park', buildings: [west.id], program }] },
      },
    });
    s.park.dinosaurs[1].hunger = 85;
    s.park.dinosaurs[1].lastFedAt = new Date(AT - 3600_000);
    await s.resize(1);
    expect(readHabitatEnrichment(west)?.keeper).toBeUndefined();
    for (const home of [east, west])
      expect(nextKeeperAppointment(s.park, home, AT)).toMatchObject({ at: AT, urgent: true });
    const roster = new KeeperSchedule(s.park, AT);
    expect(roster.nextAt()).toBe(AT);
    const visits = roster.take(s.park, AT);
    expect(visits[0].home.id).toBe(west.id);
    expect(visits[0].assigned?.ids).toEqual(['1']);
    for (const visit of visits)
      roster.complete(visit, {
        fed: visit.assigned!.ids.length,
        completedAt: new Date(AT).toISOString(),
      });
    expect(roster.nextAt()).toBe(AT + 12 * 3600_000);
    expect(s.plan().staffing.count).toBe(1);
  });
  it('replays two days in one settlement or at each patrol with identical stock and condition', async () => {
    const a = parkWithTwoMeadows(),
      b = parkWithTwoMeadows();
    await a.resize(1);
    await b.resize(1);
    await a.settle(48 * hour);
    for (const h of [3, 6, 12, 18, 24, 30, 42, 48]) await b.settle(h * hour);
    expect(a.constructionStock.get('feed')).toBe(10);
    expect(b.constructionStock.get('feed')).toBe(10);
    expect(b.park.dinosaurs).toEqual(a.park.dinosaurs);
    expect(b.park.buildings.map((h) => h.habitatEnrichment)).toEqual(
      a.park.buildings.map((h) => h.habitatEnrichment),
    );
    expect(b.currency.gold).toEqual(a.currency.gold);
  });
});
