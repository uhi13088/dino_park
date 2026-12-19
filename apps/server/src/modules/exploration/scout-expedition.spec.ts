import {
  FIRST_EXPEDITION,
  getScoutMission,
  SCOUT_REGIONS,
  FREE_SURVEY_SPOTS,
  TECHNOLOGY_CATALOG,
} from '@dino-park/game-data';
import { countGrowthSurveyReports } from '../park/park-growth-evidence';
import { surveyResult } from '../park/survey-outcome';
import {
  EARLY_SYNTHESIS_SAFETY_FLAG,
  MaterialQuality,
  ResearchMaterial,
  type ScoutMission,
  type ScoutReward,
} from '@dino-park/shared';
import type { Prisma, ScoutAssignment } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { ParkOperationsService } from '../park/park-operations.service';
import { GLACIER_STORY_MISSION_ID } from '../story/personal-story-definitions';
import { travelTerms } from './hybrid-survey';
import { ScoutExpeditionService } from './scout-expedition.service';
import { scoutAbilities, scoutMissionBlock, scoutRewardForDispatch } from './scout-mission.rules';
import { FIRST_EXPEDITION_RECEIPT_STEPS, IGUANODON_CARE_RECEIPT } from './expedition-state';
import { grantScoutExpeditionReward } from './scout-reward';
import * as scoutReward from './scout-reward';
import type { ScoutWorld } from './scout-world';
import * as scoutWorld from './scout-world';

const now = new Date('2026-11-22T01:01:00.000Z');
const startedAt = new Date('2026-11-22T01:00:00.000Z');
const first = {
  id: FIRST_EXPEDITION.id,
  legacyMissionId: FIRST_EXPEDITION.id,
  title: '초원 정찰',
  seconds: 60,
  gold: 100,
  reward: { type: 'egg', speciesId: FIRST_EXPEDITION.speciesId, hatchSeconds: 60 },
  gate: { platform: true, once: true, noDuplicateEgg: true },
} satisfies ScoutMission;

function world() {
  return {
    park: { level: 5, firstSynthesis: null },
    platformReady: true,
    legacyBlocked: false,
    firstIguanodonRecorded: false,
    claimed: new Set<string>(),
    claimedDrives: new Set<string>(),
    registered: new Set<string>(),
    owned: new Set<string>(),
    flags: new Set<string>(),
    eggs: [],
    assignments: [],
  } as unknown as ScoutWorld;
}

describe('scout fuel by destination', () => {
  const marineMission = 'natural-target-plesiosaurus';

  afterEach(() => jest.restoreAllMocks());

  function setup(explorationEnergy = 0) {
    const state: ScoutWorld = {
      ...world(),
      park: {
        ...world().park,
        level: 50,
        firstSynthesis: { claimedAt: now, exhibitedAt: now },
        scouts: [
          {
            id: 'scout',
            parkId: 'park',
            slot: 1,
            experience: 15,
            searchLevel: 1,
            trainingEndsAt: null,
            hiredAt: now,
          },
        ],
      },
      labLevel: 25,
      research: new Map([
        ['gene-uncommon-carnivore', 1],
        ['exp-deep-expedition', 3],
      ]),
      currency: {
        id: 'currency',
        userId: 'user',
        explorationEnergy,
        energyLastRechargedAt: now,
        gold: 10_000,
        greatFigurePoints: 0,
        researchGreatFigurePoints: 0,
        constructionGreatFigurePoints: 0,
        managementGreatFigurePoints: 0,
        explorationGreatFigurePoints: 0,
        husbandryGreatFigurePoints: 0,
        medicalGreatFigurePoints: 0,
        securityGreatFigurePoints: 0,
        legacyGreatFigurePoints: 0,
        diamond: 0,
        dna: 0,
        updatedAt: now,
      },
    };
    let clock = now;
    const guideKeys = new Set<string>();
    const tx = {
      parkGrowthClaim: {
        findMany: jest.fn(async () => [...guideKeys].map((goalId) => ({ goalId }))),
        createMany: jest.fn(async ({ data }: { data: { goalId: string }[] }) => {
          for (const { goalId } of data) guideKeys.add(goalId);
        }),
      },
      $queryRaw: jest.fn(async () => [{ now: clock }]),
      currency: {
        update: jest.fn(async ({ data }: Prisma.CurrencyUpdateArgs) => {
          if (typeof data.gold === 'object' && data.gold.decrement)
            state.currency.gold -= data.gold.decrement;
          if (typeof data.explorationEnergy === 'number')
            state.currency.explorationEnergy = data.explorationEnergy;
          if (data.energyLastRechargedAt instanceof Date)
            state.currency.energyLastRechargedAt = data.energyLastRechargedAt;
          return state.currency;
        }),
      },
      transaction: { create: jest.fn() },
      storyProgress: { findUnique: jest.fn() },
      scout: {
        update: jest.fn(
          async ({
            data,
          }: {
            data: {
              trainingEndsAt?: Date | null;
              searchLevel?: number;
              experience?: { increment: number };
            };
          }) => {
            const { experience, ...rest } = data;
            Object.assign(state.park.scouts[0], rest);
            if (experience) state.park.scouts[0].experience += experience.increment;
          },
        ),
      },
      driveRun: { create: jest.fn(async () => ({ id: 'drive' })) },
      hatchingQueue: { create: jest.fn() },
      scoutAssignment: {
        findFirst: jest.fn(
          async ({ where }: { where: { id?: string } }): Promise<{ id: string } | undefined> =>
            state.assignments.find(({ id }) => id === where.id),
        ),
        create: jest.fn(async ({ data }: { data: Omit<ScoutAssignment, 'id'> }) => {
          state.assignments.push({
            ...data,
            activeSlot: data.activeSlot ?? null,
            reservedSlot: data.reservedSlot ?? null,
            claimedAt: null,
            id: `report-${state.assignments.length + 1}`,
          });
        }),
        update: jest.fn(
          async ({ where, data }: { where: { id: string }; data: Partial<ScoutAssignment> }) => {
            Object.assign(state.assignments.find(({ id }) => id === where.id)!, data);
          },
        ),
        updateMany: jest.fn(
          async ({ where, data }: { where: { id: string }; data: Partial<ScoutAssignment> }) => {
            const assignment = state.assignments.find(({ id }) => id === where.id);
            if (!assignment || assignment.claimedAt) return { count: 0 };
            Object.assign(assignment, data);
            state.claimed.add(assignment.missionId);
            return { count: 1 };
          },
        ),
      },
    };
    jest.spyOn(scoutWorld, 'loadScoutWorld').mockImplementation(async () => ({
      ...state,
      assignments: state.assignments.filter(({ claimedAt }) => !claimedAt),
    }));
    const prisma = { $transaction: (run: (context: typeof tx) => unknown) => run(tx) };
    const operations = { settleInTransaction: jest.fn() };
    const service = new ScoutExpeditionService(
      prisma as unknown as PrismaService,
      operations as unknown as ParkOperationsService,
    );
    return {
      service,
      tx,
      state,
      advance: (minutes: number) => {
        clock = new Date(now.getTime() + minutes * 60_000);
      },
    };
  }

  const canyon = {
    scoutId: 'scout',
    spotId: 'submarine-canyon',
    missionId: 'discovery:submarine-canyon',
  };
  const focus = { ...canyon, focusSpeciesId: 'helicoprion' };
  function maxResearch(state: ScoutWorld) {
    for (const tech of TECHNOLOGY_CATALOG) state.research.set(tech.id, tech.ranks.length);
  }

  it('trains independently of reports, with the same lock for travel, reservations and training', async () => {
    const { service, state, advance, tx } = setup();
    const order = { scoutId: 'scout', targetLevel: 2 };
    const scout = state.park.scouts[0];
    expect((await service.getState('user')).scouts[0]).toMatchObject({
      searchLevel: 1,
      responseLevel: 3,
      mobilityLevel: 3,
    });
    await expect(service.train('user', { ...order, targetLevel: 3 })).rejects.toThrow('다음');
    state.labLevel = 4;
    await expect(service.train('user', order)).rejects.toThrow('Lv.5');
    state.labLevel = 5;
    expect((await service.train('user', order)).scouts[0].training).toMatchObject({
      endsAt: new Date(now.getTime() + 1800000).toISOString(),
      gold: 2000,
    });
    await service.train('user', order);
    expect(state.currency.gold).toBe(8000);
    advance(29);
    await expect(service.dispatch('user', canyon)).rejects.toThrow('훈련');
    await expect(service.dispatchPersonalGlacier('user', 'scout')).rejects.toThrow('훈련');
    await expect(
      service.dispatch('user', { scoutId: 'scout', spotId: 'quiet-bay', missionId: marineMission }),
    ).rejects.toThrow('훈련');
    advance(30);
    const next = { ...order, targetLevel: 3 };
    await expect(service.train('user', next)).rejects.toThrow('Lv.15');
    state.labLevel = 15;
    await expect(service.train('user', next)).rejects.toThrow('훈련비');
    state.currency.gold = 10000;
    await service.train('user', next);
    advance(209);
    expect((await service.getState('user')).scouts[0].searchLevel).toBe(2);
    advance(210);
    expect((await service.getState('user')).scouts[0].training).toBeUndefined();
    expect(scout.searchLevel).toBe(3);
    expect(tx.transaction.create).toHaveBeenCalledTimes(2);
    expect(state.currency.gold).toBe(0);
  });

  it('blocks locked sites, unavailable candidates, ineligible focus and forged spot IDs before charging', async () => {
    const { service, state, tx } = setup(10);
    const original = state.park.firstSynthesis;
    state.park.firstSynthesis = null;
    await expect(service.dispatch('user', canyon)).rejects.toThrow('스테고케라톱스');
    state.park.firstSynthesis = original;
    await expect(service.dispatch('user', canyon)).rejects.toThrow('희귀 육식');
    expect(() => service.dispatch('user', { ...canyon, spotId: 'quiet-bay' })).toThrow('목표');
    expect(() =>
      service.dispatch('user', { ...focus, spotId: 'quiet-bay', missionId: marineMission }),
    ).toThrow('자유 조사');
    state.research.clear();
    state.research.set('gene-legend-natural', 1);
    await expect(
      service.dispatch('user', {
        ...canyon,
        spotId: 'windy-plateau',
        missionId: 'discovery:windy-plateau',
      }),
    ).rejects.toThrow('후보');
    maxResearch(state);
    await expect(service.dispatch('user', focus)).rejects.toThrow('10%');
    state.park.scouts[0].searchLevel = 3;
    await expect(
      service.dispatch('user', { ...focus, focusSpeciesId: 'tylosaurus' }),
    ).rejects.toThrow('10%');
    await expect(service.dispatch('user', { ...focus, focusSpeciesId: 'fake' })).rejects.toThrow(
      '10%',
    );
    state.research.set('exp-objective-choice', 1);
    await expect(service.dispatch('user', focus)).rejects.toThrow('Lv.2');
    state.currency.explorationEnergy = 0;
    await expect(service.dispatch('user', canyon)).rejects.toThrow('연료');
    expect(tx.currency.update).not.toHaveBeenCalled();
    expect(state.assignments).toHaveLength(0);
  });

  it('requires the first registration for protected eggs and excludes owned, incubating and pending copies', async () => {
    const { service, state, advance, tx } = setup();
    const nest = { scoutId: 'scout', spotId: 'nest-hill', missionId: 'discovery:nest-hill' };
    state.research.clear();
    await expect(service.dispatch('user', nest)).rejects.toThrow('후보');
    state.registered.add('parasaurolophus');
    state.owned.add('parasaurolophus');
    await expect(service.dispatch('user', nest)).rejects.toThrow('후보');
    state.owned.clear();
    state.eggs.push({ speciesId: 'parasaurolophus' } as ScoutWorld['eggs'][number]);
    await expect(service.dispatch('user', nest)).rejects.toThrow('후보');
    state.eggs.length = 0;
    const sent = await service.dispatch('user', nest);
    const id = sent.scouts[0].assignment!.id;
    await expect(service.reserve('user', { ...nest, afterAssignmentId: id })).rejects.toThrow(
      '후보',
    );
    await expect(service.train('user', { scoutId: 'scout', targetLevel: 2 })).rejects.toThrow(
      '보고서',
    );
    advance(60);
    const claim = await service.claim('user', id);
    expect(claim.lastReport?.reward).toMatchObject({ type: 'egg', speciesId: 'parasaurolophus' });
    expect(tx.hatchingQueue.create).toHaveBeenCalledTimes(1);
    expect(tx.driveRun.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ missionId: nest.missionId }),
      select: { id: true },
    });
  });

  it('discounts Leo free and queued focused surveys once and removes the transfer cap from Lv.20', async () => {
    const { service, state } = setup(10);
    maxResearch(state);
    state.park.scouts[0].searchLevel = 3;
    state.park.leaderId = 'leo';
    state.transferHistory = [{ scoutId: 'scout', spotId: 'park-meadow' }];
    state.park.level = 19;
    expect(await service.estimateDiscovery('user', canyon)).toMatchObject({
      gold: 2000,
      seconds: 3024,
    });
    state.park.level = 20;
    expect(await service.estimateDiscovery('user', canyon)).toMatchObject({
      gold: 1840,
      fuel: 5,
      seconds: 3024,
    });
    const sent = await service.dispatch('user', canyon);
    const active = sent.scouts[0].assignment!;
    expect(Date.parse(active.readyAt) - now.getTime()).toBe(3024000);
    expect(await service.estimateDiscovery('user', focus)).toMatchObject({
      gold: 2000,
      seconds: 3802,
    });
    await service.reserve('user', { ...focus, afterAssignmentId: active.id });
    const second = state.assignments[1];
    expect(second.completesAt.getTime() - second.startedAt.getTime()).toBe(3802000);
    expect(state.currency.gold).toBe(6160);
  });

  it('freezes the hidden egg and paid distribution, including a prepaid focused reservation, through offline return', async () => {
    const { service, state, tx, advance } = setup(10);
    maxResearch(state);
    const scout = state.park.scouts[0];
    scout.searchLevel = 3;
    scout.experience = 0;
    const estimate = await service.estimateDiscovery('user', focus);
    expect(estimate).toMatchObject({
      gold: 2000,
      fuel: 5,
      seconds: 88 * 60,
      canFocus: true,
      researchLevel: 3,
    });
    expect(estimate.candidates[9]).toMatchObject({
      basisPoints: 1000,
      baseBasisPoints: 150,
      speciesId: 'helicoprion',
    });
    const dispatch = await service.dispatch('user', canyon);
    const active = dispatch.scouts[0].assignment!;
    expect(active.reward.type).toBe('report');
    const reservation = { ...focus, afterAssignmentId: active.id };
    const reserved = await service.reserve('user', reservation);
    const frozen = reserved.scouts[0].reservation!.discovery!;
    expect(frozen.candidates[9].basisPoints).toBe(1000);
    const reward = state.assignments[1].reward;
    await service.reserve('user', reservation);
    expect(state.currency.gold).toBe(6000);
    expect(state.currency.explorationEnergy).toBe(0);
    expect(tx.currency.update).toHaveBeenCalledTimes(2);
    expect(state.assignments).toHaveLength(2);
    await expect(service.claim('user', 'report-2')).rejects.toThrow('조사 중');
    state.research.clear();
    advance(158);
    const returned = await service.getState('user');
    expect(returned.scouts[0].assignment).toMatchObject({
      discovery: frozen,
      reward: { type: 'report' },
    });
    expect(returned.scouts[0].readyReports![0].reward.type).toBe('report');
    for (const id of ['report-2', 'report-2']) {
      const granted = await service.claim('user', id);
      expect(granted.lastReport?.reward).toEqual(reward);
      expect(granted.lastReport?.reward.type).toBe('egg');
    }
    expect(tx.hatchingQueue.create).toHaveBeenCalledTimes(1);
    expect(scout.experience).toBe(1);
    await service.claim('user', active.id);
    expect(tx.hatchingQueue.create).toHaveBeenCalledTimes(2);
    expect(scout.experience).toBe(2);
  });

  it('quotes every discovery site with exact normalized odds and awards growth only at the correct site', async () => {
    const { service, state } = setup(20);
    maxResearch(state);
    state.park.scouts[0].searchLevel = 3;
    for (const spot of FREE_SURVEY_SPOTS) {
      const estimate = await service.estimateDiscovery('user', {
        scoutId: 'scout',
        spotId: spot.spotId,
      });
      expect(estimate.blockedReason).toBeUndefined();
      expect(estimate.candidates.reduce((n, c) => n + c.basisPoints, 0)).toBe(10000);
    }
    const report = { spotId: canyon.spotId, missionId: canyon.missionId, _count: { _all: 3 } };
    expect(countGrowthSurveyReports([report, { ...report, spotId: 'quiet-bay' }])).toEqual({
      regions: 1,
      reports: 2,
    });
    expect(surveyResult(40, new Set(['survey:40:submarine-canyon|' + canyon.missionId]))).toBe(
      canyon.missionId,
    );
  });

  it.each(['dna1', 'dna2'])(
    'quotes and stores only post-exhibition repeat terms for %s',
    async (id) => {
      const { service, state } = setup();
      state.park.scouts[0].experience = 0;
      state.owned.add(FIRST_EXPEDITION.speciesId);
      state.flags.add(EARLY_SYNTHESIS_SAFETY_FLAG);
      state.flags.add(IGUANODON_CARE_RECEIPT);
      if (id === 'dna2') state.claimed.add('dna1');
      const spot = SCOUT_REGIONS.flatMap(({ spots }) => spots).find(({ missionIds }) =>
        missionIds.includes(id),
      )!;
      const request = { scoutId: 'scout', spotId: spot.id, missionId: id };

      const first = await service.dispatch('user', request);
      expect(first.missions[id]).not.toHaveProperty('repeatTerms');
      const pending = first.scouts[0].assignment;
      expect(pending).toMatchObject({
        readyAt: new Date(now.getTime() + 15 * 60_000).toISOString(),
        reward: { items: [{ amount: 10 }] },
      });

      state.claimedDrives.add(id);
      const saved = await service.getState('user');
      expect(saved.scouts[0].assignment).toEqual(pending);
      expect(saved.missions[id].repeatTerms).toMatchObject({
        seconds: 40 * 60,
        reward: { items: [{ amount: 4 }] },
      });

      state.assignments.length = 0;
      const repeat = await service.dispatch('user', request);
      expect(repeat.scouts[0].assignment).toMatchObject({
        readyAt: new Date(now.getTime() + 40 * 60_000).toISOString(),
        reward: saved.missions[id].repeatTerms?.reward,
      });
    },
  );

  it('dispatches the shared egg mission from the coast with an empty tank and preserves the recharge clock', async () => {
    const { service, state, tx } = setup();
    await expect(
      service.dispatch('user', {
        scoutId: 'scout',
        spotId: 'quiet-bay',
        missionId: marineMission,
      }),
    ).resolves.toMatchObject({ fuel: 0 });
    expect(state.assignments).toHaveLength(1);
    expect(state.currency.energyLastRechargedAt).toBe(now);
    expect(tx.currency.update.mock.calls[0][0].data).not.toHaveProperty('explorationEnergy');
    expect(tx.transaction.create).toHaveBeenCalledTimes(1);
  });

  it('requires the permanent glacier story, uses one scout and charges gold once without fuel', async () => {
    const { service, state, tx } = setup();
    await expect(service.dispatchPersonalGlacier('user', 'scout')).rejects.toThrow('이상 기온');
    expect(tx.currency.update).not.toHaveBeenCalled();

    tx.storyProgress.findUnique.mockResolvedValue({ id: 's3-progress' });
    await service.dispatchPersonalGlacier('user', 'scout');
    await service.dispatchPersonalGlacier('user', 'scout');
    expect(state.currency).toMatchObject({ gold: 8_000, explorationEnergy: 0 });
    expect(state.assignments).toHaveLength(1);
    expect(state.assignments[0]).toMatchObject({
      activeSlot: 'scout',
      missionId: GLACIER_STORY_MISSION_ID,
      reward: { type: 'report' },
    });
    expect(tx.currency.update).toHaveBeenCalledTimes(1);

    state.assignments.length = 0;
    tx.scoutAssignment.findFirst.mockResolvedValue({ id: 'previous-report' });
    await expect(service.dispatchPersonalGlacier('user', 'scout')).rejects.toThrow('이미 받았어요');
    expect(tx.currency.update).toHaveBeenCalledTimes(1);
  });

  it('blocks the same egg in deep sea, then consumes five naturally recovered fuel exactly once', async () => {
    const { service, state, tx, advance } = setup();
    const request = { scoutId: 'scout', spotId: 'continental-shelf', missionId: marineMission };
    await expect(service.dispatch('user', request)).rejects.toThrow('탐험 연료가 부족해요.');
    expect(tx.currency.update).not.toHaveBeenCalled();
    expect(state.assignments).toHaveLength(0);

    advance(50);
    await expect(service.dispatch('user', request)).resolves.toMatchObject({ fuel: 0 });
    await service.dispatch('user', request);
    expect(tx.currency.update).toHaveBeenCalledTimes(1);
    expect(tx.transaction.create).toHaveBeenCalledTimes(1);
    expect(state.currency.energyLastRechargedAt.getTime()).toBe(now.getTime() + 3_000_000);
    expect(state.assignments).toHaveLength(1);
  });

  it('uses ten for a long-range expedition in a land region', async () => {
    const { service, state, tx } = setup(9);
    const request = {
      scoutId: 'scout',
      spotId: 'collapse-crystal',
      missionId: 'mission.mineral-cave.crystal-core.v1',
    };
    await expect(service.dispatch('user', request)).rejects.toThrow('탐험 연료가 부족해요.');
    state.currency.explorationEnergy = 10;
    await expect(service.dispatch('user', request)).resolves.toMatchObject({ fuel: 0 });
    expect(tx.currency.update).toHaveBeenCalledTimes(1);
  });

  it('prepares one next trip and keeps both reports claimable after returning offline', async () => {
    const { service, state, tx, advance } = setup();
    const grant = jest.spyOn(scoutReward, 'grantScoutExpeditionReward').mockResolvedValue();
    state.park.scouts[0].experience = 0;
    state.owned.add(FIRST_EXPEDITION.speciesId);
    state.flags.add(IGUANODON_CARE_RECEIPT);
    const findSpot = (id: string) =>
      SCOUT_REGIONS.flatMap(({ spots }) => spots).find(({ missionIds }) =>
        missionIds.includes(id),
      )!;
    const firstTrip = { scoutId: 'scout', spotId: findSpot('trike').id, missionId: 'trike' };
    const nextTrip = { scoutId: 'scout', spotId: findSpot('stego').id, missionId: 'stego' };
    const dispatched = await service.dispatch('user', firstTrip);
    const firstReport = dispatched.scouts[0].assignment!;
    const reservation = { ...nextTrip, afterAssignmentId: firstReport.id };

    await expect(
      service.reserve('user', { ...firstTrip, afterAssignmentId: firstReport.id }),
    ).rejects.toThrow('이미 이 종의 알');
    const gold = state.currency.gold;
    state.currency.gold = 0;
    await expect(service.reserve('user', reservation)).rejects.toThrow('준비비');
    state.currency.gold = gold;
    const reserved = await service.reserve('user', reservation);
    await service.reserve('user', reservation);
    expect(reserved.scouts[0]).toMatchObject({
      assignment: firstReport,
      reservation: { missionId: 'stego', startsAt: firstReport.readyAt },
    });
    expect(tx.transaction.create).toHaveBeenCalledTimes(2);
    expect(tx.currency.update).toHaveBeenCalledTimes(2);
    expect(state.currency.gold).toBe(gold - getScoutMission('stego')!.gold);
    await expect(service.claim('user', 'report-2')).rejects.toThrow('아직 조사 중');
    await expect(
      service.reserve('user', { ...reservation, missionId: 'trike', spotId: firstTrip.spotId }),
    ).rejects.toThrow('이미 예약');

    advance(60);
    const returned = await service.getState('user');
    expect(returned.scouts[0]).not.toHaveProperty('reservation');
    expect(returned.scouts[0]).toMatchObject({
      assignment: {
        id: 'report-2',
        missionId: 'stego',
        readyAt: new Date(now.getTime() + 45 * 60_000).toISOString(),
      },
      readyReports: [firstReport],
    });
    const firstClaim = await service.claim('user', firstReport.id);
    expect(firstClaim.scouts[0].assignment?.id).toBe('report-2');
    expect(firstClaim.scouts[0].readyReports).toBeUndefined();
    await service.claim('user', firstReport.id);
    await service.claim('user', 'report-2');
    expect(grant).toHaveBeenCalledTimes(2);
    expect(tx.parkGrowthClaim.createMany).toHaveBeenCalledTimes(2);
    expect(tx.currency.update).toHaveBeenCalledTimes(2);
  });
});

describe('scout mission prerequisites', () => {
  it('shortens Leo starter, parent, repeat and material work once for every trip', () => {
    const state = world();
    const scout = { id: 'scout', experience: 0 };
    const quote = (id: string) => travelTerms(state, getScoutMission(id)!, 'park-meadow', scout);
    expect(quote(FIRST_EXPEDITION.id)).toEqual({ seconds: 180, gold: 100 });
    state.park.leaderId = 'leo';
    expect(quote(FIRST_EXPEDITION.id)).toEqual({ seconds: 162, gold: 100 });
    expect(quote('trike').seconds).toBe(1080);
    state.registered.add('gallimimus');
    state.claimed.add('gene-target-gallimimus');
    for (const id of ['gene-target-gallimimus', 'return-target-triceratops', 'culture']) {
      expect(quote(id).seconds).toBe(Math.ceil(getScoutMission(id)!.seconds * 0.9));
    }
  });

  it('protects the first egg from old and active scout routes', () => {
    const state = world();
    expect(scoutMissionBlock(state, first, 1)).toBeUndefined();
    state.legacyBlocked = true;
    expect(scoutMissionBlock(state, first, 1)?.blockedReason).toContain('기존 탐험');
    state.legacyBlocked = false;
    state.firstIguanodonRecorded = true;
    expect(scoutMissionBlock(state, first, 1)?.blockedReason).toContain('이미 수령');
    state.firstIguanodonRecorded = false;
    state.registered.add(FIRST_EXPEDITION.speciesId);
    expect(scoutMissionBlock(state, first, 1)?.blockedReason).toContain('이미 수령');
  });

  it('requires claimed early samples, locks old rewards until exhibition and leaves first yields fixed', () => {
    const state = world();
    const sample = {
      ...first,
      id: 'dna2',
      legacyMissionId: 'dna2',
      reward: {
        type: 'materials',
        items: [{ material: ResearchMaterial.DNA, quality: MaterialQuality.MIDDLE, amount: 10 }],
      },
      gate: { safety: true, claimed: ['dna1'], afterExhibitionToRepeat: true },
    } satisfies ScoutMission;
    expect(scoutMissionBlock(state, sample, 3)?.blockedReason).toContain('2장 안전');
    state.flags.add(EARLY_SYNTHESIS_SAFETY_FLAG);
    expect(scoutMissionBlock(state, sample, 3)?.blockedReason).toContain('보상을 수령');
    state.claimedDrives.add('dna1');
    expect(scoutMissionBlock(state, sample, 3)).toBeUndefined();
    expect(scoutRewardForDispatch(state, sample, 3)).toBe(sample.reward);
    state.claimedDrives.add('dna2');
    expect(scoutMissionBlock(state, sample, 3)?.blockedReason).toContain('전시');
    state.park.firstSynthesis = { claimedAt: now, exhibitedAt: now };
    expect(scoutMissionBlock(state, sample, 3)).toBeUndefined();
  });

  it('gates new riskier assignments using the dispatched scout rank', () => {
    const state = world();
    const reserved = { ...first, gate: { responseLevel: 3 } };
    expect(scoutAbilities(4).responseLevel).toBe(1);
    expect(
      scoutMissionBlock(state, reserved, scoutAbilities(14).responseLevel)?.blockedReason,
    ).toContain('Lv.3');
    expect(scoutMissionBlock(state, reserved, scoutAbilities(15).responseLevel)).toBeUndefined();
  });
});

describe('scout completion receipts', () => {
  function setup() {
    const tx = {
      exploration: {
        findUnique: jest.fn(async (): Promise<{ id: string; status: string } | null> => null),
        create: jest.fn(async () => ({ id: 'exploration' })),
        update: jest.fn(async () => ({ id: 'old-first' })),
      },
      hatchingQueue: { create: jest.fn() },
      user: { updateMany: jest.fn() },
      driveRun: { create: jest.fn(async () => ({ id: 'drive' })) },
      resourceInventory: { upsert: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
      storyFlag: { createMany: jest.fn() },
    };
    return { tx, prisma: tx as unknown as Prisma.TransactionClient };
  }

  it('creates the historical first receipt and queues a normal hatch', async () => {
    const { tx, prisma } = setup();
    await grantScoutExpeditionReward(
      prisma,
      'owner',
      'park',
      {
        missionId: first.id,
        legacyMissionId: first.legacyMissionId,
        startedAt,
        completesAt: now,
      },
      first.reward,
      now,
    );
    expect(tx.exploration.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'owner',
        missionId: FIRST_EXPEDITION.id,
        status: 'CLAIMED',
        missionStep: FIRST_EXPEDITION_RECEIPT_STEPS,
      }),
    });
    expect(tx.hatchingQueue.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'owner',
        sourceExplorationId: 'exploration',
        readyToStart: true,
      }),
    });
    expect(tx.driveRun.create).not.toHaveBeenCalled();
  });

  it('reuses an unfinished manual row for a newly completed scout report', async () => {
    const { tx, prisma } = setup();
    tx.exploration.findUnique.mockResolvedValue({ id: 'old-first', status: 'IN_PROGRESS' });
    const report = { missionId: first.id, legacyMissionId: first.id, startedAt, completesAt: now };
    await grantScoutExpeditionReward(prisma, 'owner', 'park', report, first.reward, now);
    expect(tx.exploration.create).not.toHaveBeenCalled();
    expect(tx.exploration.update).toHaveBeenCalledWith({
      where: { id: 'old-first' },
      data: expect.objectContaining({ status: 'CLAIMED', completedAt: now }),
    });
    expect(tx.hatchingQueue.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ sourceExplorationId: 'old-first', readyToStart: true }),
    });
  });

  it('does not overwrite a completed manual report or grant its egg twice', async () => {
    const { tx, prisma } = setup();
    tx.exploration.findUnique.mockResolvedValue({ id: 'old-first', status: 'COMPLETED' });
    const report = { missionId: first.id, legacyMissionId: first.id, startedAt, completesAt: now };
    await expect(
      grantScoutExpeditionReward(prisma, 'owner', 'park', report, first.reward, now),
    ).rejects.toThrow('이미 완료');
    expect(tx.exploration.update).not.toHaveBeenCalled();
    expect(tx.hatchingQueue.create).not.toHaveBeenCalled();
  });

  it('preserves early growth dates and persists each material of a report once', async () => {
    const { tx, prisma } = setup();
    const reward: ScoutReward = {
      type: 'materials',
      items: [
        { material: ResearchMaterial.DNA, quality: MaterialQuality.MIDDLE, amount: 10 },
        { material: ResearchMaterial.DNA, quality: MaterialQuality.LOW, amount: 2 },
      ],
    };
    tx.resourceInventory.findMany.mockResolvedValue(reward.items);
    await grantScoutExpeditionReward(
      prisma,
      'owner',
      'park',
      {
        missionId: 'new-map-dna1',
        legacyMissionId: 'dna1',
        startedAt,
        completesAt: now,
      },
      reward,
      now,
    );
    expect(tx.driveRun.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'CLAIMED',
          missionId: 'dna1',
          createdAt: startedAt,
          claimedAt: now,
        }),
      }),
    );
    expect(tx.resourceInventory.upsert).toHaveBeenCalledTimes(2);
    expect(tx.storyFlag.createMany).toHaveBeenCalledWith({
      skipDuplicates: true,
      data: [
        {
          userId: 'owner',
          flagId: 'policy:two-qualities',
          value: {
            material: ResearchMaterial.DNA,
            qualities: [MaterialQuality.MIDDLE, MaterialQuality.LOW],
          },
        },
      ],
    });
    expect(tx.resourceInventory.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: { amount: { increment: 10 } },
      }),
    );
  });
});
