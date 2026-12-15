import type { Prisma } from '@prisma/client';
import { isGrowthSurvey } from './park-growth-evidence';
import { SCOUT_REGIONS } from '@dino-park/game-data';
import {
  advanceLateGuide,
  lateGuideDone,
  lateGuideProgress,
  levelActionId,
  levelEntryId,
  recordParkActions,
  type GuideAction,
} from './late-guide-progress';

function progress(level: number, completed: number[] = []) {
  const saved = new Set(completed.map(lateGuideDone));
  return {
    saved,
    act(action: GuideAction) {
      const key = advanceLateGuide(level, saved, action);
      if (key) saved.add(key);
      return key;
    },
  };
}
const report = (spot: string): GuideAction => ({
  kind: 'report',
  spot,
  mission: 'survey',
  completedAt: new Date(),
});
const facility = (id: string, type = 'production-feed-factory'): GuideAction => ({
  kind: 'facility',
  building: id,
  type,
  rank: 2,
  upgrade: true,
});
describe('late guide mission allocation', () => {
  it('keeps past work out and spends one new action on the oldest eligible milestone', () => {
    expect(progress(20).act(report('a'))).toBeUndefined();
    const p = progress(45);
    expect(p.act(report('a'))).toBe(lateGuideDone(21));
    expect(p.act(report('a'))).toContain('28:spot');
    expect(p.act(report('b'))).toBe(lateGuideDone(28));
    expect(p.act({ kind: 'research', technology: 'care-upkeep' })).toBe(lateGuideDone(24));
    expect(p.act({ kind: 'research', technology: 'care-interaction' })).toBe(lateGuideDone(32));
  });
  it('requires a fresh paid expansion or a real crowding improvement', () => {
    const p = progress(32, [21, 24]);
    const watch = {
      kind: 'paid',
      building: 'habitat',
      expanded: true,
      firstExpansion: false,
      firstVisit: false,
    } as const;
    expect(p.act(watch)).toBeUndefined();
    p.act({ kind: 'expand', building: 'habitat' });
    expect(p.act({ ...watch, building: 'another' })).toBeUndefined();
    expect(p.act(watch)).toBe(lateGuideDone(28));
    expect(p.act({ kind: 'redistribution' })).toBeUndefined();
    expect(p.act({ kind: 'viewing' })).toBe(lateGuideDone(32));
  });
  it('requires the strengthened production site to be harvested', () => {
    const p = progress(36, [21, 24, 28, 32]);
    expect(p.act({ kind: 'harvest', building: 'a' })).toBeUndefined();
    expect(p.act(facility('warehouse', 'production-warehouse'))).toBeUndefined();
    p.act(facility('a'));
    expect(lateGuideProgress(36, p.saved)).toContain('수확');
    expect(p.act({ kind: 'harvest', building: 'b' })).toBeUndefined();
    expect(p.act({ kind: 'harvest', building: 'a' })).toBe(lateGuideDone(36));
    expect(
      progress(36, [21, 24, 28, 32]).act({ kind: 'research', technology: 'ops-processing' }),
    ).toBe(lateGuideDone(36));
  });
  it('keeps two alternatives independent and requires separate regions, buildings or fields', () => {
    const p = progress(45, [21, 24, 28, 32, 36]);
    const [a, b] = SCOUT_REGIONS;
    p.act(report(a.spots[0].id));
    p.act(facility('x'));
    p.act(report(a.spots[1].id));
    expect(p.saved.has(lateGuideDone(40))).toBe(false);
    expect(p.act(report(b.spots[0].id))).toBe(lateGuideDone(40));
    expect(p.act(report(b.spots[0].id))).toBeUndefined();
    expect(p.act({ kind: 'research', technology: 'ops-entry' })).toBe(lateGuideDone(45));
    const f = progress(40, [21, 24, 28, 32, 36]);
    f.act(facility('x'));
    expect(f.act(facility('x'))).toBeUndefined();
    expect(f.act(facility('y'))).toBe(lateGuideDone(40));
  });
});

describe('per-level promotion achievement', () => {
  it('uses the return time, rejects cached or repeated evidence and gives no extra XP', async () => {
    const rows = [20, 21, 22].map((level, i) => ({
      goalId: levelEntryId(level),
      claimedAt: new Date(100 + i * 100),
      xp: 0,
    }));
    const tx = {
      parkGrowthClaim: {
        findMany: async () => rows,
        createMany: async ({ data }: { data: { goalId: string; xp: number }[] }) => {
          for (const row of data) rows.push({ ...row, claimedAt: new Date(500) });
        },
      },
    } as unknown as Prisma.TransactionClient;
    const act = (level: number, ...actions: GuideAction[]) =>
      recordParkActions(tx, { id: 'park', level }, actions);
    const fresh = () =>
      rows.filter(({ goalId }) => goalId.startsWith('growth-action:')).map(({ goalId }) => goalId);
    const survey = SCOUT_REGIONS.flatMap((region) =>
      region.spots.flatMap((spot) =>
        spot.missionIds.map((mission) => ({ kind: 'report' as const, spot: spot.id, mission })),
      ),
    ).find((row) => isGrowthSurvey(row.mission, row.spot))!;
    const returned = (time: number) => ({ ...survey, completedAt: new Date(time) });
    await act(
      20,
      returned(99),
      returned(100),
      { ...returned(105), mission: 'trike' },
      { kind: 'harvest', building: 'sawmill' },
      { kind: 'research', technology: 'ops-entry' },
      facility('tree', 'unknown'),
      {
        kind: 'paid',
        building: 'exhibit',
        firstVisit: false,
        firstExpansion: false,
        expanded: false,
      },
    );
    expect(fresh()).toEqual([]);
    await act(20, returned(101), returned(102));
    await act(20, facility('hatchery', 'research-hatchery'));
    await act(21, returned(102));
    expect(fresh()).toEqual([levelActionId(20, 'exploration')]);
    await act(21, facility('hatchery', 'research-hatchery'));
    const visit = {
      kind: 'facility-use' as const,
      building: 'bench',
      rank: 2,
      type: 'amenity-bench',
      ticket: 24,
      at: 220,
    };
    await act(21, facility('older', 'amenity-bench'));
    await act(21, { ...visit, building: 'older', at: 199 });
    expect(fresh()).toEqual([levelActionId(20, 'exploration')]);
    await act(21, facility('bench', 'amenity-bench'));
    expect(fresh()).toEqual([levelActionId(20, 'exploration')]);
    await act(21, { ...visit, rank: 1 });
    expect(fresh()).toEqual([levelActionId(20, 'exploration')]);
    await act(21, visit);
    expect(fresh()).toHaveLength(1);
    await act(21, { kind: 'outcome', at: 240, label: '벤치 30명 이용', facility: visit });
    await act(22, visit);
    expect(fresh()).toHaveLength(2);
    await act(22, { kind: 'new-species-view' });
    expect(fresh()).toHaveLength(2);
    await act(22, { kind: 'outcome', at: 380, label: '새 전시·공룡 관람 30명' });
    await act(50, returned(600));
    expect(fresh()).toEqual([
      levelActionId(20, 'exploration'),
      levelActionId(21, 'operations') + '|amenity-bench|2',
      levelActionId(22, 'operations'),
    ]);
    expect(rows.every((r) => r.xp === 0)).toBe(true);
  });
});
