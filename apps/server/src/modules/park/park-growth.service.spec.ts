import { levelActionId } from './late-guide-progress';
import {
  FEED_FACTORY_FIRST_HARVEST_FLAG,
  FEED_FACTORY_TYPE_ID,
  getScoutMission,
  PARK_GROWTH_OPERATIONS_MILESTONES,
  PARK_MIDGAME_GROWTH,
  SCOUT_REGIONS,
  TECHNOLOGY_CATALOG,
} from '@dino-park/game-data';
import {
  FIRST_HYBRID_LAB_ID,
  getParkLevelExperience,
  PARK_LEVEL_EIGHT_REPEAT_RIM_MISSION_ID,
  PARK_LEVEL_SIX_CATALYST_MISSION_ID,
  type ScoutReward,
  MaterialQuality,
} from '@dino-park/shared';
import { BuildingStatus, type Prisma } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { ResourcesService } from '../resources/resources.service';
import { ParkGrowthService } from './park-growth.service';
import type { ParkOperationsService } from './park-operations.service';
import { building, dinosaur, world } from './park-admission.fixtures';
import { retainDemolishedGrowthFacility } from './park-midgame-growth';
import { personalExhibitVisitFlag } from '../story/story-scene-gates';
import { isConnectedResearch } from '../research/technology-progress';
import {
  connectedExhibitsGrowthFlag,
  EXPANDED_HABITAT_OBSERVATION_FLAG,
  growthExpandedExhibitFlag,
  growthPaidSpeciesFlag,
  viewingImprovementGrowthFlag,
} from './park-growth-operations.logic';

const TIME = Date.parse('2026-11-19T06:00:00Z');

function recordResearch(
  park: ReturnType<typeof setup>['park'],
  technologyId: string,
  level: number,
) {
  park.technologyResearch.push({ technologyId, level, completesAt: new Date(TIME) });
}

function setup() {
  const park = {
    ...world(),
    id: 'park',
    level: 5,
    exp: 35,
    totalVisitors: 100,
    firstSynthesis: {
      claimedAt: new Date(TIME - 1000) as Date | null,
      exhibitedAt: new Date(TIME - 500) as Date | null,
    },
    visitorDepartures: [] as number[],
    growthClaims: [] as { goalId: string; xp: number }[],
    technologyResearch: [] as { technologyId: string; level: number; completesAt: Date }[],
    dinosaurCollections: [] as { speciesId: string }[],
  };
  park.buildings.push(building('lab', FIRST_HYBRID_LAB_ID, 4, 10));
  const missions: { missionId: string; createdAt: Date; claimedAt: Date | null; status: string }[] =
    [];
  const completeMission = (missionId: string, createdAt = TIME) =>
    missions.push({
      missionId,
      createdAt: new Date(createdAt),
      claimedAt: new Date(TIME),
      status: 'CLAIMED',
    });
  const facilityHistory: { flagId: string }[] = [];
  const assignments: {
    missionId: string;
    spotId?: string;
    reward: ScoutReward;
    claimedAt: Date | null;
  }[] = [];
  const tx = {
    park: {
      findUniqueOrThrow: jest.fn(
        async (args: {
          include?: {
            growthClaims?: {
              where?: {
                OR?: { goalId: { in?: string[]; startsWith?: string } }[];
                goalId?: { in: string[] };
              };
            };
          };
        }) => {
          const where = args.include?.growthClaims?.where;
          if (!where) return park;
          const filters = where.OR ?? (where.goalId ? [{ goalId: where.goalId }] : []);
          return {
            ...park,
            growthClaims: park.growthClaims.filter(({ goalId }) =>
              filters.some(
                ({ goalId: filter }) =>
                  filter.in?.includes(goalId) ||
                  ('startsWith' in filter &&
                    filter.startsWith &&
                    goalId.startsWith(filter.startsWith)),
              ),
            ),
          };
        },
      ),
      update: jest.fn(async ({ data }) => Object.assign(park, data)),
    },
    parkGrowthClaim: {
      createMany: jest.fn(async ({ data }) => {
        if (park.growthClaims.some(({ goalId }) => goalId === data.goalId)) return { count: 0 };
        park.growthClaims.push(data);
        return { count: 1 };
      }),
    },
    parkTechnologyResearch: {
      create: jest.fn(async ({ data }) => park.technologyResearch.push(data)),
    },
    storyFlag: {
      findUnique: jest.fn(async () => null as { id: string } | null),
      findMany: jest.fn(async () => facilityHistory),
      createMany: jest.fn(async ({ data }) => {
        facilityHistory.push(...data);
        return { count: data.length };
      }),
    },
    scoutAssignment: {
      groupBy: jest.fn(async ({ where }) => {
        const counts = new Map<
          string,
          { missionId: string; spotId: string; _count: { _all: number } }
        >();
        for (const { missionId, spotId, claimedAt } of assignments) {
          if (!spotId || !claimedAt || claimedAt > where.claimedAt.lte) continue;
          const key = `${missionId}:${spotId}`;
          const row = counts.get(key) ?? { missionId, spotId, _count: { _all: 0 } };
          row._count._all++;
          counts.set(key, row);
        }
        return [...counts.values()];
      }),
      findMany: jest.fn(async ({ where }) =>
        assignments.filter(
          ({ claimedAt, missionId }) =>
            claimedAt && claimedAt <= where.claimedAt.lte && where.missionId.in.includes(missionId),
        ),
      ),
    },
    driveRun: {
      findFirst: jest.fn(async () => ({ id: 'successful-drive' }) as { id: string } | null),
      findMany: jest.fn(async ({ where }) =>
        missions.filter(
          (mission) =>
            mission.status === where.status &&
            mission.claimedAt &&
            where.OR.some(
              (item: { missionId: string | { in: string[] }; createdAt?: { gte: Date } }) =>
                typeof item.missionId === 'string'
                  ? item.missionId === mission.missionId
                  : item.missionId.in.includes(mission.missionId) &&
                    mission.createdAt >= item.createdAt!.gte,
            ),
        ),
      ),
    },
    currency: { findUniqueOrThrow: jest.fn(async () => ({ gold: 500 })) },
    resourceInventory: {
      findMany: jest.fn(async () => [
        { material: 'wood', amount: 5 },
        { material: 'stone', amount: 5 },
      ]),
    },
  };
  const prisma = { $transaction: jest.fn(async (run) => run(tx)) };
  const operations = { settleInTransaction: jest.fn() };
  const resources = { consumeMaterials: jest.fn(), spendGold: jest.fn() };
  const service = new ParkGrowthService(
    prisma as unknown as PrismaService,
    operations as unknown as ParkOperationsService,
    resources as unknown as ResourcesService,
  );
  return {
    park,
    tx,
    service,
    operations,
    resources,
    missions,
    completeMission,
    assignments,
    facilityHistory,
  };
}

function addExhibits(park: ReturnType<typeof setup>['park'], extra: 2 | 3) {
  park.buildings.push(
    building('hybrid', 'habitat-hybrid-zone', 13, 5),
    building('second-grass', 'habitat-grassland', 5, 4),
  );
  park.dinosaurs.push(
    { ...dinosaur('hybrid-dinosaur', 'stegoceratops'), positionX: 13, positionY: 5 },
    { ...dinosaur('trike', 'triceratops'), positionX: 6, positionY: 5 },
  );
  if (extra === 3) {
    park.buildings.push(building('third-grass', 'habitat-grassland', 13, 10));
    park.dinosaurs.push({ ...dinosaur('igua', 'iguanodon'), positionX: 14, positionY: 11 });
  }
}

describe('first park growth milestone', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(TIME));
  afterEach(() => jest.useRealTimers());

  it('locks XP until the hero has been claimed and retains actual historical evidence', async () => {
    const { park, service, tx } = setup();
    park.firstSynthesis.claimedAt = null;
    expect((await service.getState('user')).goals.every((goal) => goal.status === 'locked')).toBe(
      true,
    );
    await expect(service.claim('user', 'facility')).rejects.toThrow('첫 스테고케라톱스');
    expect(tx.parkGrowthClaim.createMany).not.toHaveBeenCalled();

    park.firstSynthesis.claimedAt = new Date(TIME);
    park.buildings = [];
    const state = await service.getState('user');
    expect(state.goals.find(({ id }) => id === 'facility')).toMatchObject({ status: 'claimable' });
    expect(state.goals.find(({ id }) => id === 'operation')).toMatchObject({ progress: 100 });
  });

  it('grants the four one-time rewards in any order without changing border or grid data', async () => {
    const { park, service, tx } = setup();
    park.technologyResearch = [
      { technologyId: 'ops-entry', level: 1, completesAt: new Date(TIME) },
    ];
    const progress = await service.claim('user', 'field');
    expect(progress).toMatchObject({ level: 5, exp: 932, expForNextLevel: 3623 });
    expect(await service.claim('user', 'field')).toEqual(progress);
    await service.claim('user', 'operation');
    await service.claim('user', 'facility');
    const completed = await service.claim('user', 'research');
    expect(completed).toMatchObject({ level: 6, exp: 0, targetLevel: 6 });
    expect(completed.goals.map(({ status }) => status)).toEqual(Array(4).fill('claimed'));
    expect(park.growthClaims.map(({ xp }) => xp)).toEqual(Array(4).fill(897));
    expect(tx.park.update).toHaveBeenLastCalledWith({
      where: { id: 'park' },
      data: { level: 6, exp: 0 },
    });
    expect(tx.parkGrowthClaim.createMany).toHaveBeenCalledTimes(4);
    expect(tx.driveRun.findFirst).toHaveBeenCalledWith({
      where: {
        parkId: 'park',
        missionId: PARK_LEVEL_SIX_CATALYST_MISSION_ID,
        status: 'CLAIMED',
        claimedAt: { not: null },
      },
      select: { id: true },
    });
  });

  it('holds XP for research or a drive that is not yet complete, and starts a single timed research job', async () => {
    const { park, service, resources, tx } = setup();
    tx.driveRun.findFirst.mockResolvedValue(null);
    await expect(service.claim('user', 'field')).rejects.toThrow('성장 목표를 먼저');
    const now = await service.startResearch('user');
    expect(now.research).toMatchObject({
      status: 'running',
      completesAt: new Date(TIME + 60_000).toISOString(),
      costs: { gold: 500, wood: 5, stone: 5 },
      entranceBonusPercent: 4,
    });
    await expect(service.claim('user', 'research')).rejects.toThrow('성장 목표를 먼저');
    expect(await service.startResearch('user')).toEqual(now);
    expect(resources.consumeMaterials).toHaveBeenCalledTimes(1);
    expect(resources.spendGold).toHaveBeenCalledWith(tx, 'user', 500, '기술 연구: 입장 수속 Lv.1');
    jest.setSystemTime(TIME + 60_000);
    expect((await service.getState('user')).research.status).toBe('completed');
    await service.claim('user', 'research');
    expect(park.exp).toBe(932);
  });
});

describe('operations and exploration advancement', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(TIME));
  afterEach(() => jest.useRealTimers());

  it('locks an unearned stage and reports only what may be claimed on that stage', async () => {
    const { service, tx, resources } = setup();
    const state = await service.getState('user', '6');
    expect(state).toMatchObject({ stage: 6, unlocked: false, targetLevel: 7 });
    expect(state.goals).toEqual([
      { id: 'research', progress: 0, target: 1, status: 'locked', xp: 1257 },
    ]);
    expect(state.routes).toMatchObject({
      rewardXp: 3774,
      operations: { status: 'locked', targetExhibits: 3, targetVisitors: 50 },
      exploration: { status: 'locked', completedMissions: [] },
    });
    await expect(service.claimRoute('user', 'operations', '6')).rejects.toThrow('파크 Lv.6');
    await expect(service.startResearch('user', '6')).rejects.toThrow('파크 Lv.6');
    await expect(service.claimRoute('user', 'operations')).rejects.toThrow('성장 경로');
    await expect(service.claimRoute('user', 'invalid', '6')).rejects.toThrow('성장 경로');
    await expect(service.getState('user', '50')).rejects.toThrow(/5부터 49/);
    expect(tx.parkGrowthClaim.createMany).not.toHaveBeenCalled();
    expect(resources.spendGold).not.toHaveBeenCalled();
  });

  it('qualifies with actual open exhibits and attendance only after the shared research receipt', async () => {
    const { park, service, tx } = setup();
    park.level = 6;
    park.exp = 0;
    park.totalVisitors = 900;
    addExhibits(park, 2);
    park.visitorDepartures = Array(49).fill(TIME + 60_000);
    park.technologyResearch.push({
      technologyId: 'care-adaptation',
      level: 1,
      completesAt: new Date(TIME),
    });
    expect((await service.getState('user', '6')).routes?.operations).toMatchObject({
      exhibits: 3,
      visitors: 49,
      achieved: false,
      status: 'incomplete',
    });
    park.visitorDepartures.push(TIME + 60_000);
    expect((await service.getState('user', '6')).routes?.operations).toMatchObject({
      exhibits: 3,
      visitors: 50,
      achieved: true,
      status: 'incomplete',
    });
    await expect(service.claimRoute('user', 'operations', '6')).rejects.toThrow('환경 적응');
    await service.claim('user', 'research', '6');
    park.isOpen = false;
    expect((await service.getState('user', '6')).routes?.operations).toMatchObject({
      achieved: false,
      status: 'incomplete',
    });
    park.isOpen = true;
    const completed = await service.claimRoute('user', 'operations', '6');
    expect(completed).toMatchObject({
      stage: 6,
      level: 7,
      exp: 0,
      routes: {
        rewardXp: 0,
        claimedRoute: 'operations',
        operations: { status: 'claimed' },
        exploration: { status: 'claimed' },
      },
    });
    expect(await service.claimRoute('user', 'exploration', '6')).toEqual(completed);
    expect(park.growthClaims).toEqual([
      { parkId: 'park', goalId: 'park-6-research', xp: 1257 },
      { parkId: 'park', goalId: 'park-6-route-operations', xp: 3774 },
    ]);
    expect(tx.parkGrowthClaim.createMany).toHaveBeenCalledTimes(2);
  });

  it('uses post-exhibition claimed medium missions and pays the remaining legacy budget only', async () => {
    const { park, service, completeMission, missions, tx } = setup();
    park.level = 6;
    park.exp = 2514;
    park.growthClaims.push(
      { goalId: 'park-6-facility', xp: 1257 },
      { goalId: 'park-6-research', xp: 1257 },
      { goalId: 'park-5-field', xp: 897 },
    );
    completeMission('dna1', TIME - 1000);
    completeMission('culture', TIME - 1000);
    missions.push({
      missionId: 'dna2',
      createdAt: new Date(TIME),
      claimedAt: null,
      status: 'REWARD',
    });
    expect((await service.getState('user', '6')).routes?.exploration).toMatchObject({
      status: 'incomplete',
      completedMissions: [],
    });
    completeMission('dna2');
    completeMission('culture');
    const ready = await service.getState('user', '6');
    expect(ready.routes).toMatchObject({
      rewardXp: 2517,
      operations: { status: 'incomplete' },
      exploration: { status: 'claimable', completedMissions: ['dna2', 'culture'] },
    });
    expect(ready.goals[0]).toMatchObject({ status: 'claimed', xp: 1257 });
    expect(await service.claim('user', 'facility', '6')).toEqual(ready);
    expect(tx.parkGrowthClaim.createMany).not.toHaveBeenCalled();
    const completed = await service.claimRoute('user', 'exploration', '6');
    expect(completed).toMatchObject({ level: 7, exp: 0, routes: { claimedRoute: 'exploration' } });
    expect(park.growthClaims.at(-1)).toMatchObject({
      goalId: 'park-6-route-exploration',
      xp: 2517,
    });
  });

  it.each([
    [6, 1, 46],
    [6, 2, 42],
    [6, 3, 38],
    [7, 1, 65],
    [7, 2, 59],
    [7, 3, 53],
  ] as const)(
    'uses the exact live occupancy threshold at Lv.%i with flow %i',
    async (stage, flow, target) => {
      const { park, service } = setup();
      park.level = stage;
      park.exp = 0;
      const key = stage === 6 ? '6' : '7';
      addExhibits(park, stage === 6 ? 2 : 3);
      recordResearch(park, 'ops-entry', 2);
      recordResearch(park, 'ops-flow', flow);
      if (stage === 6) {
        recordResearch(park, 'care-adaptation', 1);
        await service.claim('user', 'research', key);
      }
      park.visitorDepartures = Array(target - 1).fill(TIME + 60_000);
      expect((await service.getState('user', key)).routes?.operations).toMatchObject({
        targetVisitors: target,
        visitors: target - 1,
        achieved: false,
        status: 'incomplete',
      });
      park.visitorDepartures.push(TIME + 60_000);
      expect(await service.claimRoute('user', 'operations', key)).toMatchObject({
        level: stage + 1,
        exp: 0,
        routes: { claimedRoute: 'operations' },
      });
    },
  );

  it('keeps pending flow research out of the target and honors earlier evidence after completion', async () => {
    const { park, service, tx } = setup();
    park.level = 7;
    park.exp = 0;
    park.technologyResearch.push({
      technologyId: 'ops-flow',
      level: 1,
      completesAt: new Date(TIME + 1000),
    });
    expect((await service.getState('user', '7')).routes?.operations.targetVisitors).toBe(70);
    tx.storyFlag.findUnique.mockResolvedValue({ id: 'qualified-while-open' });
    jest.setSystemTime(TIME + 1000);
    expect((await service.getState('user', '7')).routes?.operations).toMatchObject({
      targetVisitors: 65,
      visitors: 0,
      status: 'claimable',
    });
  });

  it('awards 6,640 XP using persistent operations evidence without a security-center upgrade', async () => {
    const { park, service, tx } = setup();
    park.level = 7;
    park.exp = 0;
    park.totalVisitors = 900;
    addExhibits(park, 3);
    park.visitorDepartures = Array(69).fill(TIME + 60_000);
    expect((await service.getState('user', '7')).routes?.operations).toMatchObject({
      exhibits: 4,
      visitors: 69,
      achieved: false,
      status: 'incomplete',
    });
    park.visitorDepartures = [];
    park.isOpen = false;
    tx.storyFlag.findUnique.mockResolvedValue({ id: 'qualified-while-open' });
    const ready = await service.getState('user', '7');
    expect(ready).toMatchObject({
      stage: 7,
      targetLevel: 8,
      goals: [],
      routes: {
        rewardXp: 6640,
        operations: {
          exhibits: 4,
          visitors: 0,
          targetVisitors: 70,
          achieved: true,
          status: 'claimable',
        },
      },
    });
    expect(tx.storyFlag.findUnique).toHaveBeenLastCalledWith({
      where: {
        userId_flagId: { userId: 'user', flagId: PARK_GROWTH_OPERATIONS_MILESTONES[7].flagId },
      },
      select: { id: true },
    });
    const completed = await service.claimRoute('user', 'operations', '7');
    expect(completed).toMatchObject({ level: 8, exp: 0, routes: { claimedRoute: 'operations' } });
    expect(park.growthClaims).toEqual([
      { parkId: 'park', goalId: 'park-7-route-operations', xp: 6640 },
    ]);
  });

  it('requires field mapping, a claimed resurvey and the full medium set before expedition advances to Lv.8', async () => {
    const { park, service, completeMission } = setup();
    park.level = 7;
    park.exp = 1660;
    park.growthClaims.push({ goalId: 'park-7-field', xp: 1660 });
    for (const missionId of ['dna1', 'dna2', 'culture', 'catalyst']) completeMission(missionId);
    expect((await service.getState('user', '7')).routes?.exploration.status).toBe('incomplete');
    park.technologyResearch.push({
      technologyId: 'exp-field-mapping',
      level: 1,
      completesAt: new Date(TIME + 60_000),
    });
    completeMission(PARK_LEVEL_EIGHT_REPEAT_RIM_MISSION_ID);
    expect((await service.getState('user', '7')).routes?.exploration).toMatchObject({
      status: 'incomplete',
      researchCompleted: false,
    });
    jest.setSystemTime(TIME + 60_000);
    const ready = await service.getState('user', '7');
    expect(ready.routes).toMatchObject({
      rewardXp: 4980,
      exploration: {
        status: 'claimable',
        researchCompleted: true,
        completedMissions: [
          'dna1',
          'dna2',
          'culture',
          'catalyst',
          PARK_LEVEL_EIGHT_REPEAT_RIM_MISSION_ID,
        ],
      },
    });
    expect(await service.claimRoute('user', 'exploration', '7')).toMatchObject({
      level: 8,
      exp: 0,
      routes: { claimedRoute: 'exploration' },
    });
    expect(park.growthClaims.at(-1)?.xp).toBe(4980);
  });

  it('returns completed old stages without retroactive route XP', async () => {
    const { park, service, tx } = setup();
    park.level = 8;
    const done = await service.claimRoute('user', 'operations', '7');
    expect(done.routes).toMatchObject({
      claimedRoute: null,
      rewardXp: 0,
      operations: { status: 'claimed' },
    });
    expect(tx.parkGrowthClaim.createMany).not.toHaveBeenCalled();
  });

  it('uses a single researcher and retains stage-specific costs and restrictions', async () => {
    const { park, service, resources, tx } = setup();
    park.level = 6;
    await service.startResearch('user');
    expect((await service.getState('user', '6')).research).toMatchObject({
      status: 'available',
      blockedByResearch: true,
      unavailableReason: expect.stringContaining('다른 연구'),
    });
    await expect(service.startResearch('user', '7')).rejects.toThrow('파크 Lv.7');
    await expect(service.startResearch('user', '6')).rejects.toThrow('다른 연구');
    jest.setSystemTime(TIME + 60_000);
    const started = await service.startResearch('user', '6');
    expect(started.research).toMatchObject({
      status: 'running',
      completesAt: new Date(TIME + 120_000).toISOString(),
      careDecayReductionPercent: 2,
    });
    expect(await service.startResearch('user', '6')).toEqual(started);
    expect(resources.spendGold).toHaveBeenLastCalledWith(
      tx,
      'user',
      500,
      '기술 연구: 환경 적응 Lv.1',
    );
    jest.setSystemTime(TIME + 120_000);
    park.level = 7;
    park.firstSynthesis.claimedAt = null;
    await expect(service.startResearch('user', '7')).rejects.toThrow('첫 스테고케라톱스');
    park.firstSynthesis.claimedAt = new Date(TIME);
    tx.currency.findUniqueOrThrow.mockResolvedValue({ gold: 2000 });
    const mapped = await service.startResearch('user', '7');
    expect(mapped.research).toMatchObject({
      status: 'running',
      completesAt: new Date(TIME + 180_000).toISOString(),
      costs: { gold: 2000, wood: 5, stone: 5 },
    });
    expect(await service.startResearch('user', '7')).toEqual(mapped);
    expect(resources.consumeMaterials).toHaveBeenCalledTimes(3);
    expect(resources.spendGold).toHaveBeenLastCalledWith(
      tx,
      'user',
      2000,
      '기술 연구: 현장 지도화 Lv.1',
    );
  });
});

describe('park growth Lv.8 through Lv.20', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(TIME));
  afterEach(() => jest.useRealTimers());

  it('requires a claimed first hero, the source level and a completed alternative', async () => {
    const { park, service } = setup();
    park.level = 8;
    park.totalVisitors = 1600;
    park.firstSynthesis.claimedAt = null;
    await expect(service.claim('user', 'operation', '8')).rejects.toThrow('첫 스테고케라톱스');
    park.firstSynthesis.claimedAt = new Date(TIME);
    await expect(service.claim('user', 'operation', '9')).rejects.toThrow('파크 Lv.9');
    await expect(service.claim('user', 'facility', '8')).rejects.toThrow('성장 목표를 먼저');
    const state = await service.getState('user', '9');
    expect('research' in state).toBe(false);
    expect(state.goals).toContainEqual(
      expect.objectContaining({
        id: 'facility',
        status: 'locked',
        alternatives: expect.arrayContaining([
          expect.objectContaining({ typeId: 'research-dna-lab', level: 5, status: 'incomplete' }),
        ]),
      }),
    );
  });

  it('accepts a claimed matching mission reward and requires a hatched animal for ownership', async () => {
    const { park, service, assignments } = setup();
    park.level = 8;
    const missionId = 'mission.mineral-cave.basic-stabilizer.v1';
    const reward = getScoutMission(missionId)!.reward;
    if (reward.type !== 'materials') throw new Error('expected a material mission');
    assignments.push(
      { missionId, reward, claimedAt: null },
      {
        missionId,
        reward: {
          type: 'materials',
          items: [{ ...reward.items[0], quality: MaterialQuality.MIDDLE }],
        },
        claimedAt: new Date(TIME),
      },
    );
    await expect(service.claim('user', 'field', '8')).rejects.toThrow('성장 목표를 먼저');
    assignments.push({ missionId, reward, claimedAt: new Date(TIME) });
    expect(
      (await service.claim('user', 'field', '8')).goals.find(({ id }) => id === 'field')?.status,
    ).toBe('claimed');
    park.level = 10;
    const gallimimusMissionId = 'gene-target-gallimimus';
    assignments.push({
      missionId: gallimimusMissionId,
      reward: getScoutMission(gallimimusMissionId)!.reward,
      claimedAt: new Date(TIME),
    });
    await expect(service.claim('user', 'field', '10')).rejects.toThrow('성장 목표를 먼저');
    park.dinosaurCollections.push({ speciesId: 'gallimimus' });
    expect(
      (await service.claim('user', 'field', '10')).goals.find(({ id }) => id === 'field')?.status,
    ).toBe('claimed');
  });

  it('credits the feed factory only after real feed is collected, preserving that evidence', async () => {
    const { park, service, facilityHistory } = setup();
    park.level = 8;
    const feedFactory = building('feed', FEED_FACTORY_TYPE_ID, 1, 1);
    feedFactory.level = 2;
    park.buildings.push(feedFactory);
    const getAlternative = async () => {
      const state = await service.getState('user', '8');
      if ('research' in state) throw new Error('missing midgame growth');
      return state.goals
        .find(({ id }) => id === 'facility')
        ?.alternatives.find(
          (condition) => condition.kind === 'building' && condition.typeId === FEED_FACTORY_TYPE_ID,
        );
    };
    expect(await getAlternative()).toMatchObject({ status: 'incomplete' });
    facilityHistory.push({ flagId: FEED_FACTORY_FIRST_HARVEST_FLAG });
    expect(await getAlternative()).toMatchObject({ status: 'complete' });
  });

  it('shows actual and previously recorded connected exhibits and distinct viewing improvements', async () => {
    const { park, service, facilityHistory } = setup();
    park.level = 13;
    park.totalVisitors = 1_000_000;
    const getOperation = async () =>
      (await service.getState('user', '13')).goals.find(({ id }) => id === 'operation');
    expect(await getOperation()).toMatchObject({
      status: 'incomplete',
      alternatives: [
        { kind: 'connected-exhibits', progress: 1, amount: 6 },
        { kind: 'viewing-improvements', progress: 0, amount: 2 },
      ],
    });
    facilityHistory.push(
      { flagId: connectedExhibitsGrowthFlag(5) },
      { flagId: viewingImprovementGrowthFlag('grass') },
      { flagId: viewingImprovementGrowthFlag('grass') },
    );
    expect(await getOperation()).toMatchObject({
      status: 'incomplete',
      alternatives: [
        { kind: 'connected-exhibits', progress: 5, amount: 6 },
        { kind: 'viewing-improvements', progress: 1, amount: 2 },
      ],
    });
    facilityHistory.push({ flagId: viewingImprovementGrowthFlag('another-grass') });
    expect(await getOperation()).toMatchObject({ status: 'claimable' });
  });

  it('keeps the operating milestone after a previously healthy exhibit closes', async () => {
    const { park, service, facilityHistory } = setup();
    park.level = 8;
    addExhibits(park, 2);
    for (const dinosaur of park.dinosaurs) dinosaur.lastFedAt = new Date(TIME);
    const getOperation = async () =>
      (await service.getState('user', '8')).goals.find(({ id }) => id === 'operation');
    expect(await getOperation()).toMatchObject({ status: 'claimable' });
    expect(facilityHistory).toContainEqual(
      expect.objectContaining({
        flagId: connectedExhibitsGrowthFlag(3),
      }),
    );
    park.isOpen = false;
    expect(await getOperation()).toMatchObject({ status: 'claimable' });
  });

  it('retains a demolished facility only for ranks it actually finished', async () => {
    const { park, tx, service } = setup();
    park.level = 8;
    const lab = park.buildings.find(({ typeId }) => typeId === FIRST_HYBRID_LAB_ID)!;
    lab.level = 5;
    lab.status = BuildingStatus.UPGRADING;
    await retainDemolishedGrowthFacility(tx as unknown as Prisma.TransactionClient, 'user', lab);
    park.buildings = park.buildings.filter(({ id }) => id !== lab.id);
    expect(
      (await service.getState('user', '8')).goals.find(({ id }) => id === 'facility')?.status,
    ).toBe('claimable');
    park.level = 9;
    expect(
      (await service.getState('user', '9')).goals.find(({ id }) => id === 'facility')?.status,
    ).toBe('incomplete');
  });

  it('accepts a mutation sample without a successful Lux synthesis and checks report quality', async () => {
    const { park, service, assignments } = setup();
    park.level = 15;
    const noResult = await service.getState('user', '15');
    expect(noResult.goals.find(({ id }) => id === 'field')).toMatchObject({
      status: 'incomplete',
      alternatives: [
        {
          kind: 'dispatch',
          missionId: 'mission.mutation-crater.basic-mutation-cell.v1',
          status: 'incomplete',
        },
        { kind: 'synthesis', speciesId: 'parasaurolophus-lux', status: 'incomplete' },
      ],
    });
    const mutationMissionId = 'mission.mutation-crater.basic-mutation-cell.v1';
    assignments.push({
      missionId: mutationMissionId,
      reward: getScoutMission(mutationMissionId)!.reward,
      claimedAt: new Date(TIME),
    });
    expect(
      (await service.claim('user', 'field', '15')).goals.find(({ id }) => id === 'field')?.status,
    ).toBe('claimed');

    park.level = 16;
    const missionId = 'mission.fossil-valley.middle-repeat.v1';
    const reward = getScoutMission(missionId)!.reward;
    if (reward.type !== 'materials') throw new Error('expected a material mission');
    assignments.push({
      missionId,
      reward: {
        type: 'materials',
        items: [{ ...reward.items[0], quality: MaterialQuality.LOW }],
      },
      claimedAt: new Date(TIME),
    });
    await expect(service.claim('user', 'field', '16')).rejects.toThrow('성장 목표를 먼저');
    assignments.push({ missionId, reward, claimedAt: new Date(TIME) });
    expect(
      (await service.claim('user', 'field', '16')).goals.find(({ id }) => id === 'field')?.status,
    ).toBe('claimed');
  });

  it('requires paid observation of the expanded habitat and retains that result', async () => {
    const { park, service, facilityHistory } = setup();
    park.level = 18;
    park.totalVisitors = 1_000_000;
    const habitat = park.buildings.find(({ id }) => id === 'grass')!;
    habitat.habitatTiles = [{ x: 3, y: 1 }];
    park.dinosaurs[0].positionX = habitat.positionX + 3;
    park.dinosaurs[0].positionY = habitat.positionY + 1;
    const operation = async () =>
      (await service.getState('user', '18')).goals.find(({ id }) => id === 'operation');
    expect(await operation()).toMatchObject({ status: 'incomplete' });
    facilityHistory.push({ flagId: EXPANDED_HABITAT_OBSERVATION_FLAG });
    habitat.habitatTiles = null;
    expect(await operation()).toMatchObject({ status: 'claimable' });
  });

  it.each([
    ['facilities and research', ['facility', 'research']],
    ['research and field', ['research', 'field']],
    ['field and facilities', ['field', 'facility']],
    ['operations and research', ['operation', 'research']],
  ])('can reach Lv.20 with %s as the preferred choices', async (_name, choices) => {
    const { park, service, assignments, facilityHistory } = setup();
    park.level = 8;
    park.exp = 0;
    const lab = park.buildings.find(({ typeId }) => typeId === FIRST_HYBRID_LAB_ID)!;
    const approvedXp = [
      8444, 10439, 12619, 14980, 17520, 20236, 23123, 26181, 29406, 32797, 36351, 40066,
    ];
    for (const { stage, targetLevel, labPreparation, goals } of PARK_MIDGAME_GROWTH.filter(
      ({ stage }) => stage < 20,
    )) {
      expect(park.level).toBe(stage);
      lab.level = labPreparation;
      for (const { alternatives } of goals) {
        const condition = alternatives.find(({ kind }) => kind !== 'synthesis')!;
        switch (condition.kind) {
          case 'building': {
            const existing = park.buildings.find(({ typeId }) => typeId === condition.typeId);
            if (existing) {
              existing.level = Math.max(existing.level, condition.level);
            } else {
              park.buildings.push({
                ...building(`growth-${condition.typeId}`, condition.typeId, 0, 0),
                level: condition.level,
              });
            }
            break;
          }
          case 'research':
            recordResearch(park, condition.technologyId, condition.level);
            break;
          case 'dispatch':
            assignments.push({
              missionId: condition.missionId,
              reward: getScoutMission(condition.missionId)!.reward,
              claimedAt: new Date(TIME),
            });
            break;
          case 'owned':
            park.dinosaurCollections.push({ speciesId: condition.speciesId });
            break;
          case 'paid':
            park.totalVisitors = condition.amount;
            break;
          case 'connected-exhibits':
            facilityHistory.push({ flagId: connectedExhibitsGrowthFlag(condition.amount) });
            break;
          case 'viewing-improvements':
            for (let exhibit = 0; exhibit < condition.amount; exhibit++)
              facilityHistory.push({ flagId: viewingImprovementGrowthFlag(String(exhibit)) });
            break;
          case 'expanded-habitat-observation':
            facilityHistory.push({ flagId: EXPANDED_HABITAT_OBSERVATION_FLAG });
            break;
        }
      }
      const state = await service.getState('user', String(stage));
      if ('research' in state) throw new Error('missing midgame growth');
      const chosen = choices;
      const skipped = state.goals.find(({ id }) => !chosen.includes(id));
      expect(state.goals.map(({ id, status }) => [id, status])).toEqual(
        goals.map(({ id }) => [id, 'claimable']),
      );
      const before = park.growthClaims.length;
      for (const id of chosen) {
        expect(park.level).toBe(stage);
        const claimed = await service.claim('user', id, String(stage));
        expect(await service.claim('user', id, String(stage))).toEqual(claimed);
      }
      expect(park.level).toBe(targetLevel);
      expect(park.exp).toBe(0);
      const awarded = park.growthClaims.slice(before).reduce((total, goal) => total + goal.xp, 0);
      expect(awarded).toBe(approvedXp[stage - 8]);
      expect(awarded).toBe(getParkLevelExperience(stage));
      if (skipped) {
        await expect(service.claim('user', skipped.id, String(stage))).rejects.toThrow(
          '선택 보상을 모두 받았어요',
        );
      }
    }
    expect(park.growthClaims).toHaveLength(24);
    expect(park.growthClaims[0].goalId).toBe(`park-growth-08-${choices[0]}`);
    expect(park.growthClaims[23].goalId).toBe(`park-growth-19-${choices[1]}`);
  });

  it('keeps existing XP and splits the rest between two choices', async () => {
    const { park, service, assignments, facilityHistory } = setup();
    park.level = 8;
    park.exp = 7_000;
    facilityHistory.push({ flagId: connectedExhibitsGrowthFlag(3) });
    park.buildings.find(({ typeId }) => typeId === FIRST_HYBRID_LAB_ID)!.level = 4;
    const missionId = 'mission.mineral-cave.basic-stabilizer.v1';
    assignments.push({
      missionId,
      reward: getScoutMission(missionId)!.reward,
      claimedAt: new Date(TIME),
    });
    const first = await service.claim('user', 'operation', '8');
    expect(first.goals.find(({ id }) => id === 'operation')?.xp).toBe(1443);
    expect(park.level).toBe(8);
    expect(park.exp).toBe(8443);
    const completed = await service.claim('user', 'field', '8');
    expect(completed.level).toBe(9);
    expect(completed.exp).toBe(0);
    expect(completed.goals.find(({ id }) => id === 'field')?.xp).toBe(1);
  });

  it('counts a previously claimed admission goal as one choice and preserves its XP', async () => {
    const { park, service } = setup();
    park.level = 8;
    park.exp = 3378;
    park.growthClaims.push({ goalId: 'park-growth-08-operation', xp: 3378 });
    park.buildings.find(({ typeId }) => typeId === FIRST_HYBRID_LAB_ID)!.level = 4;
    const state = await service.getState('user', '8');
    expect(state).toMatchObject({ choices: { required: 2, claimed: 1, carryoverXp: 0 } });
    const completed = await service.claim('user', 'facility', '8');
    expect(completed.level).toBe(9);
    expect(completed.goals.find(({ id }) => id === 'operation')?.xp).toBe(3378);
    expect(completed.goals.find(({ id }) => id === 'facility')?.xp).toBe(5066);
  });

  it('honors three legacy receipts and offers their remaining XP only once', async () => {
    const { park, service } = setup();
    park.level = 8;
    park.exp = 6333;
    park.growthClaims.push(
      { goalId: 'park-growth-08-operation', xp: 2111 },
      { goalId: 'park-growth-08-field', xp: 2111 },
      { goalId: 'park-growth-08-research', xp: 2111 },
    );
    const state = await service.getState('user', '8');
    expect(state).toMatchObject({ choices: { required: 2, claimed: 2, carryoverXp: 2111 } });
    const completed = await service.claim('user', 'carryover', '8');
    expect(completed.level).toBe(9);
    expect(completed.exp).toBe(0);
    expect(await service.claim('user', 'carryover', '8')).toEqual(completed);
    expect(park.growthClaims).toHaveLength(4);
  });

  it('preserves Lv.19 receipts earned before the switch to two choices', async () => {
    const { park, service } = setup();
    park.level = 19;
    park.exp = 20_034;
    park.growthClaims.push(
      { goalId: 'park-growth-19-operation', xp: 10_018 },
      { goalId: 'park-growth-19-research', xp: 10_016 },
    );
    const state = await service.getState('user', '19');
    expect(state).toMatchObject({ choices: { required: 2, claimed: 2, carryoverXp: 20_032 } });
    const completed = await service.claim('user', 'carryover', '19');
    expect(completed.level).toBe(20);
    expect(completed.goals.find(({ id }) => id === 'operation')?.xp).toBe(10_018);
    expect(await service.claim('user', 'carryover', '19')).toEqual(completed);
  });
});

describe('park growth Lv.20 through Lv.50', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(TIME));
  afterEach(() => jest.useRealTimers());

  it('retains previously collected XP and requires fresh work for the legacy remainder', async () => {
    const { park, service } = setup();
    park.level = 20;
    park.exp = 400;
    park.growthClaims.push(
      { goalId: 'park-growth-20-research', xp: 200 },
      { goalId: 'park-growth-20-field', xp: 200 },
    );
    expect(await service.getState('user', '20')).toMatchObject({
      choices: { claimed: 2, carryoverXp: 0, freshAction: 'needed' },
    });
    await expect(service.claim('user', 'carryover', '20')).rejects.toThrow('이번 레벨');
    expect(park.exp).toBe(400);
    park.growthClaims.push({ goalId: levelActionId(20, 'operations'), xp: 0 });
    expect(await service.claim('user', 'carryover', '20')).toMatchObject({ level: 21, exp: 0 });
    expect(await service.getState('user', '21')).toMatchObject({
      choices: { freshAction: 'needed' },
    });
  });

  it('accepts distinct exhibit achievements once and ignores old visitor volume', async () => {
    const { park, service, facilityHistory } = setup();
    park.level = 20;
    park.totalVisitors = 1_000_000;
    const operation = async (stage: number) =>
      (await service.getState('user', String(stage))).goals.find(({ id }) => id === 'operation');
    expect(await operation(20)).toMatchObject({ status: 'incomplete' });
    facilityHistory.push(
      ...['grass', 'forest', 'marine'].map((id) => ({ flagId: personalExhibitVisitFlag(id) })),
      ...['parasaurolophus', 'iguanodon', 'ichthyosaurus'].map((id) => ({
        flagId: growthPaidSpeciesFlag(id),
      })),
      { flagId: viewingImprovementGrowthFlag('grass') },
      { flagId: growthExpandedExhibitFlag('grass') },
      { flagId: growthExpandedExhibitFlag('grass') },
      { flagId: EXPANDED_HABITAT_OBSERVATION_FLAG },
    );
    expect(await operation(20)).toMatchObject({ status: 'claimable' });
    park.level = 21;
    expect(await operation(21)).toMatchObject({
      status: 'incomplete',
      alternatives: [{ progress: 8, amount: 9 }],
    });
  });

  it('caps repeated work at one mission and requires multiple regions', async () => {
    const { park, service, assignments } = setup();
    park.level = 26;
    const addReports = (region: string) => {
      const spots = SCOUT_REGIONS.find(({ id }) => id === region)!.spots;
      for (const { id: spotId, missionIds } of spots) {
        for (const missionId of missionIds) {
          for (let attempt = 0; attempt < 3; attempt++)
            assignments.push({
              missionId,
              spotId,
              reward: getScoutMission(missionId)!.reward,
              claimedAt: new Date(TIME),
            });
        }
      }
    };
    const field = async () =>
      (await service.getState('user', '26')).goals.find(({ id }) => id === 'field');
    addReports('coast');
    expect(await field()).toMatchObject({
      status: 'incomplete',
      alternatives: [{ progress: 12, regionsVisited: 1 }],
    });
    addReports('mineral-cave');
    expect(await field()).toMatchObject({ status: 'incomplete' });
    addReports('desert');
    expect(await field()).toMatchObject({ status: 'claimable' });
  });

  it.each([
    ['facility', 'operation', 'operations'],
    ['research', 'field', 'exploration'],
    ['facility', 'research', 'development'],
  ] as const)(
    'reaches Lv.50 using %s and %s with fresh %s and rejects reward replay',
    async (first, last, action) => {
      const { park, service, assignments, facilityHistory } = setup();
      park.level = 20;
      park.exp = 0;
      for (const [index, type] of [
        'operation-vault',
        'operation-security-center',
        'operation-entrance-gate',
        'visitor-viewing-platform',
        'production-warehouse',
        'production-feed-factory',
        'research-dna-lab',
        'research-hatchery',
        'habitat-forest',
        'operation-admin-office',
        'amenity-restroom',
        'amenity-bench',
      ].entries()) {
        park.buildings.push({ ...building(`facility-${index}`, type, 3, 3), level: 4 });
      }
      for (let i = 0; i < 15; i++) {
        facilityHistory.push(
          { flagId: personalExhibitVisitFlag(`region-${i}`) },
          { flagId: growthExpandedExhibitFlag(`region-${i}`) },
          { flagId: viewingImprovementGrowthFlag(`region-${i}`) },
        );
      }
      const lowLabTechnologies = TECHNOLOGY_CATALOG.flatMap(({ id, ranks }) =>
        ranks
          .filter(({ labLevel, level }) => labLevel <= 5 && isConnectedResearch(id, level))
          .map(({ level }) => ({ id, level })),
      );
      const finalResearch = PARK_MIDGAME_GROWTH.at(-1)
        ?.goals.find(({ id }) => id === 'research')
        ?.alternatives.find(({ kind }) => kind === 'research-ranks');
      if (finalResearch?.kind !== 'research-ranks')
        throw new Error('missing final research target');
      expect(lowLabTechnologies.length).toBeGreaterThanOrEqual(finalResearch.amount);
      for (const { id, level } of lowLabTechnologies) recordResearch(park, id, level);
      for (const { spots } of SCOUT_REGIONS) {
        for (const { id: spotId, missionIds } of spots) {
          for (const missionId of missionIds) {
            const mission = getScoutMission(missionId)!;
            const research = mission.gate?.research;
            if (
              research &&
              !lowLabTechnologies.some(
                ({ id, level }) => id === research.id && level === research.level,
              )
            )
              continue;
            for (let attempt = 0; attempt < 2; attempt++)
              assignments.push({
                missionId,
                spotId,
                reward: mission.reward,
                claimedAt: new Date(TIME),
              });
          }
        }
      }
      for (let stage = 20; stage < 50; stage++) {
        const state = await service.getState('user', String(stage));
        expect(state.level).toBe(stage);
        expect('choices' in state && state.choices?.freshAction).toBe('needed');
        await expect(service.claimPair('user', [first, last], String(stage))).rejects.toThrow(
          '새 성과',
        );
        if (stage === 20) {
          park.growthClaims.push({ goalId: levelActionId(stage, action), xp: 0 });
          await expect(service.claimPair('user', [first, first], String(stage))).rejects.toThrow(
            '서로 다른',
          );
          await service.claimPair('user', [first, last], String(stage));
          await service.claimPair('user', [first, last], String(stage));
          expect(park.level).toBe(stage + 1);
          expect(park.exp).toBe(0);
          continue;
        }
        await service.claim('user', first, String(stage));
        await expect(service.claim('user', last, String(stage))).rejects.toThrow('이번 레벨');
        await service.claim('user', first, String(stage));
        expect(park.level).toBe(stage);
        park.growthClaims.push({
          goalId: levelActionId(stage, action),
          xp: 0,
        });
        const ready = await service.getState('user', String(stage));
        expect('choices' in ready && ready.choices?.freshAction).toBe(action);
        await service.claim('user', last, String(stage));
        expect(park.level).toBe(stage + 1);
        expect(park.exp).toBe(0);
      }
      expect(park.growthClaims.filter((r) => r.xp > 0)).toHaveLength(60);
      await service.claim('user', last, '49');
      expect(park.growthClaims.filter((r) => r.xp > 0)).toHaveLength(60);
    },
  );
});
