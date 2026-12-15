import { getScoutMission, SCOUT_REGIONS } from '@dino-park/game-data';
import type { Prisma } from '@prisma/client';
import { AT, world, building } from './park-admission.fixtures';
import { admissionSnapshot } from './park-admission.logic';
import { isGrowthSurvey } from './park-growth-evidence';
import {
  advanceStable,
  improvement,
  journal,
  OutcomeLedger,
  progressOf,
  stableTarget,
} from './park-outcomes';
import { surveyPrefix, surveyResult, bundlePrefix } from './survey-outcome';
import { levelEntryId, recordParkActions, useReportedMaterials } from './late-guide-progress';

const catalog = SCOUT_REGIONS.flatMap((region) =>
  region.spots.flatMap((spot) =>
    spot.missionIds
      .filter((id) => isGrowthSurvey(id, spot.id))
      .map((id) => ({
        id,
        spot: spot.id,
        region: region.id,
        stars: spot.stars,
        material: getScoutMission(id)?.reward.type === 'materials',
      })),
  ),
);
type Target = (typeof catalog)[number];
const survey = (level: number, ...items: Target[]) =>
  new Set(items.map((t) => surveyPrefix(level) + t.spot + '|' + t.id));

describe('park outcomes', () => {
  it.each([
    [20, 6, 100, 10, 30],
    [29, 6, 100, 10, 30],
    [30, 8, 150, 20, 40],
    [39, 8, 150, 20, 40],
    [40, 10, 200, 30, 50],
    [44, 10, 200, 30, 50],
    [45, 12, 250, 60, 60],
    [49, 12, 250, 60, 60],
  ])(
    'checks the paid arrivals and time for level %i',
    (level, hours, guests, comfortableMinutes, comfortable) => {
      const s = { level, id: 'a', since: 120000, reason: '', guests: 0, ms: 0 };
      expect(stableTarget(level)).toEqual({ hours, guests, comfortableMinutes, comfortable });
      const finish = s.since + comfortableMinutes * 60000;
      expect(advanceStable({ ...s }, 0, finish - 1, comfortable, true)).toBeUndefined();
      expect(advanceStable(s, 0, finish, comfortable - 1, true)).toBeUndefined();
      expect(advanceStable(s, finish, finish + 1, 1, true)).toBe('쾌적 관람 ' + comfortable + '명');
      expect(s.ms).toBe(comfortableMinutes * 60000 + 1);
    },
  );
  it('counts actual paid arrivals only after care and cannot award twice on reopening', () => {
    const park = world();
    const deck = building('deck', 'visitor-viewing-platform', 11, 10);
    deck.level = 2;
    park.buildings.push(deck);
    const j = journal(null);
    j.stable = { level: 20, id: 'grass', since: AT, reason: '', guests: 0, ms: 0 };
    const run = (at: number, room: boolean) => {
      const ledger = new OutcomeLedger(j, 20, AT);
      ledger.begin(park, admissionSnapshot(park, at), at, 1, new Set(['grass']), room);
      for (let i = 1; i <= 30; i++) ledger.offer(i + (at - AT), at + i * 10000, 120);
      ledger.end(at + 600000, at + 600000);
      return ledger.actions.filter((a) => a.label.startsWith('쾌적'));
    };
    expect(run(AT, true)).toHaveLength(0);
    expect(j.stable.guests).toBe(0);
    expect(j.display[0]).toMatchObject({ comfortable: true, cared: false });
    park.dinosaurs[0].lastFedAt = new Date(AT + 500000);
    expect(run(AT + 600000, false)).toHaveLength(0);
    expect(j.stable.guests).toBe(0);
    expect(run(AT + 1200000, true)).toHaveLength(1);
    expect(run(AT + 1800000, true)).toHaveLength(0);
  });
  it('preserves the paid counts across pauses, quality changes and old saves', () => {
    const j = journal(null);
    j.stable = { level: 20, id: 'a', since: 0, reason: '', guests: 0, ms: 0 };
    const s = j.stable;
    expect(advanceStable(s, 0, 600000, 0, true)).toBeUndefined();
    expect(s.ms).toBe(0);
    advanceStable(s, 600000, 900000, 15, true);
    s.reason = '이번 레벨의 급식이나 사육 관리 필요';
    advanceStable(s, 900000, 1800000, 50, true);
    s.reason = '';
    advanceStable(s, 1800000, 1800000, 10, true);
    advanceStable(s, 1800000, 1860000, 30, false);
    const saved = journal(JSON.parse(JSON.stringify(j)));
    expect(progressOf(saved, 20).stable).toMatchObject({
      guests: 45,
      minutes: 6,
      comfortable: 15,
      comfortableMinutes: 5,
    });
    expect(progressOf(saved, 21).stable).toBeUndefined();
    expect(advanceStable(saved.stable!, 1860000, 2160000, 15, true)).toBe('쾌적 관람 30명');
    expect(
      advanceStable(
        { level: 20, id: 'a', since: 0, guests: 99, ms: 6 * 3600000 - 1, reason: '' },
        1,
        2,
        1,
        false,
      ),
    ).toBe('안정 운영 6시간');
  });
  it('a completed ride is counted once across saved settlements, and never rolls over to another level', () => {
    const first = new OutcomeLedger(journal(null), 22, 10);
    for (let i = 1; i < 30; i++) first.ride('triceratops', i * 100);
    expect(first.actions).toHaveLength(0);
    const next = new OutcomeLedger(journal(JSON.parse(JSON.stringify(first.data))), 22, 10);
    next.ride('triceratops', 3000);
    expect(next.actions).toHaveLength(1);
    const again = new OutcomeLedger(next.data, 23, 4000);
    for (let i = 1; i <= 30; i++) again.ride('triceratops', 4000 + i);
    expect(again.actions).toHaveLength(0);
    expect(progressOf(again.data, 23).result).toBeUndefined();
  });
  it('does not reward a move that simply passes congestion on, restores an earlier layout, or closes an exhibit', () => {
    const a = { id: 'a', capacity: 10, crowd: 50, overflow: 10 };
    const b = { id: 'b', capacity: 12, crowd: 0, overflow: 0 };
    const better = { ...a, crowd: 35, overflow: 7 };
    expect(improvement([a, b], [better, b], {})).toMatchObject({ id: 'a' });
    expect(improvement([a, b], [better, { ...b, overflow: 3, crowd: 20 }], {})).toBeUndefined();
    expect(improvement([a, b], [better, b], { a: 35 })).toBeUndefined();
    expect(improvement([a, b], [better], {})).toBeUndefined();
    expect(
      improvement(
        [{ ...a, crowd: 6, overflow: 1 }],
        [{ ...a, crowd: 0, capacity: 11, overflow: 0 }],
        {},
      ),
    ).toBeDefined();
  });
  it('recognises a 3+2 pair in either order, and one high difficulty survey', () => {
    const three = catalog.find((x) => x.stars === 3)!;
    const two = catalog.find((x) => x.stars === 2 && x.id !== three.id)!;
    const four = catalog.find((x) => x.stars >= 4)!;
    expect(surveyResult(45, survey(45, three, three))).toBeUndefined();
    expect(surveyResult(45, survey(45, two, three))).toEqual([two.id, three.id].sort().join('|'));
    expect(surveyResult(45, survey(45, four))).toEqual(four.id);
    expect(surveyResult(45, survey(44, four))).toBeUndefined();
  });
  it('requires different regions as well as different material missions', () => {
    const mats = catalog.filter((x) => x.material && x.stars < 3);
    const unique: Target[] = [];
    for (const x of mats)
      if (!unique.some((y) => y.id === x.id || y.region === x.region)) unique.push(x);
    expect(unique.length).toBeGreaterThanOrEqual(4);
    expect(surveyResult(49, survey(49, ...unique.slice(0, 3), unique[0]))).toBeUndefined();
    expect(surveyResult(49, survey(49, ...unique.slice(0, 4)))).toBeDefined();
  });
  it('waives repeat lock only if there is no attainable alternative', () => {
    const m = catalog[0];
    const saved = survey(21, m);
    saved.add(bundlePrefix + '20:' + m.id);
    expect(surveyResult(21, saved, [m.id])).toEqual(m.id);
    expect(
      surveyResult(
        21,
        saved,
        catalog.map((x) => x.id),
      ),
    ).toBeUndefined();
  });
  it('a repeated material report needs a matching quality, real spend and completed job', async () => {
    const m = catalog.find((x) => x.material)!;
    const park = { id: 'park', level: 21 };
    const keys = new Set([bundlePrefix + '20:' + m.id, levelEntryId(21)]);
    const tx = {
      parkGrowthClaim: {
        findMany: async () => [...keys].map((goalId) => ({ goalId, claimedAt: new Date(10) })),
        createMany: async ({ data }: { data: { goalId: string }[] }) =>
          data.forEach((x) => keys.add(x.goalId)),
        deleteMany: async ({ where }: { where: { goalId: { in: string[] } } }) =>
          where.goalId.in.forEach((x) => keys.delete(x)),
      },
    } as unknown as Prisma.TransactionClient;
    const item = { material: 'ore', amount: 1, quality: 2 };
    await recordParkActions(tx, park, [
      {
        kind: 'report',
        spot: m.spot,
        mission: m.id,
        completedAt: new Date(100),
        items: [item],
        available: catalog.map((x) => x.id),
      },
    ]);
    await useReportedMaterials(tx, park, [{ ...item, quality: 1 }], 'wrong');
    expect(keys.has('survey-spent:21:wrong')).toBe(false);
    await useReportedMaterials(tx, park, [item], 'ok');
    await useReportedMaterials(tx, park, [item], 'again');
    expect(keys.has('survey-spent:21:again')).toBe(false);
    const earned = () => [...keys].filter((x) => x.startsWith('growth-action:'));
    expect(earned()).toEqual([]);
    await recordParkActions(tx, park, [
      { kind: 'application', at: 150, job: 'ok', label: '합성', proofs: [] },
    ]);
    expect(earned()).toEqual(['growth-action:21:exploration']);
  });
});
