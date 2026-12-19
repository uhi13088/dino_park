import { scoutSupport } from './hybrid-survey';
import { reserveConditional, settleConditional, type LeoApproval } from './leo-conditional';
import { scheduleSupport, resolveSupport } from '../great-figure/support-work';
import { teamOf } from '../great-figure/figure-support';
import { effectOf } from '@dino-park/game-data';
import { ExperimentalHybridService } from '../experimental-hybrid/experimental-hybrid.service';
import type { ExperimentalHybridSelection } from '@dino-park/shared';
import {
  previousRegion as transferFrom,
  surveyStatus,
  travelTerms,
  openSurvey,
  surveyEstimate,
  createSurvey,
  advanceSurvey,
  paySurveyRefunds,
} from './hybrid-survey';
import { isGrowthSurvey } from '../park/park-growth-evidence';
import { surveyHint, priorBundle } from '../park/survey-outcome';
import { recordParkActions } from '../park/late-guide-progress';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  getScoutFuelCost,
  getScoutMission,
  getScoutSpot,
  SCOUT_MISSIONS,
  SCOUT_REGIONS,
} from '@dino-park/game-data';
import {
  type DispatchScoutRequest,
  type ReserveScoutRequest,
  type ScoutDiscoveryRequest,
  type TrainScoutRequest,
  type ScoutExpeditionState,
  type ScoutMission,
  type ScoutReport,
  type ScoutReward,
} from '@dino-park/shared';
import type { Prisma, ScoutAssignment } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ParkOperationsService } from '../park/park-operations.service';
import { assertNormalParkOperation, readRecoveryOpening } from '../park/park-recovery.state';
import { payRecoveryPurchase } from '../park/park-recovery-loan-plan';
import { getExpeditionEnergy } from './expedition-state';
import {
  GLACIER_STORY_CHAPTER_ID,
  GLACIER_STORY_MISSION,
  GLACIER_STORY_MISSION_ID,
  GLACIER_STORY_SPOT_ID,
} from '../story/personal-story-definitions';
import {
  earlyDnaRepeatTerms,
  scoutAbilities,
  scoutLeaderDurationReduction,
  scoutMissionBlock,
  scoutRewardForDispatch,
} from './scout-mission.rules';
import { grantScoutExpeditionReward } from './scout-reward';
import { discoveryEstimate, discoveryMission, drawDiscovery } from './scout-discovery';
import { discoveryId, discoverySite } from './scout-discovery-id';
import { settleScoutTraining, trainingOffer } from './scout-training';
import {
  loadScoutWorld,
  restoreLegacyHatchingExperience,
  scoutClock,
  type ScoutWorld,
} from './scout-world';

const HIRE_COSTS = [0, 500, 1000, 2000];

function hireBlock(world: ScoutWorld) {
  const cost = HIRE_COSTS[world.park.scouts.length];
  if (cost === undefined) return '탐험가는 최대 4명까지 고용할 수 있어요.';
  if (cost === 0 && !world.platformReady) return '첫 관람대를 먼저 완공하세요.';
  if (world.currency.diamond < cost) return '다이아가 부족해요.';
  return undefined;
}

import { collectionBoundary, collectOnce, CollectionDto } from '../park/park-collection';
import { MATERIAL_QUALITY_LABELS, RESEARCH_MATERIAL_LABELS } from '@dino-park/shared';

function scoutReport(assignment: ScoutAssignment, reveal = false): ScoutReport {
  const discovery = assignment.discovery as unknown as ScoutReport['discovery'];
  return {
    id: assignment.id,
    spotId: assignment.spotId,
    missionId: assignment.missionId,
    readyAt: assignment.completesAt.toISOString(),
    ...(discovery && { discovery }),
    reward:
      discovery && !reveal && !assignment.claimedAt
        ? { type: 'report', title: '자유 조사' }
        : (assignment.reward as ScoutReward),
  };
}

function missionAtSpot({ spotId, missionId, focusSpeciesId }: DispatchScoutRequest) {
  if (missionId === discoveryId(spotId)) return discoveryMission(spotId, focusSpeciesId);
  if (focusSpeciesId !== undefined)
    throw new BadRequestException('자유 조사에서만 집중 추적할 수 있어요.');
  const mission = getScoutMission(missionId);
  if (!mission || !getScoutSpot(spotId)?.missionIds.includes(missionId))
    throw new NotFoundException('이 장소에서 찾을 수 있는 조사 목표가 아니에요.');
  return mission;
}

export function scoutFieldNotes(world: Pick<ScoutWorld, 'research'>) {
  return {
    risk: effectOf(world.research, 'exp-risk-reading'),
    compare: effectOf(world.research, 'exp-clue-comparison'),
    goals: effectOf(world.research, 'exp-objective-choice'),
  };
}
function response(world: ScoutWorld, now: Date): ScoutExpeditionState {
  const scouts = world.park.scouts.map((scout) => {
    const { id, slot, experience, searchLevel } = scout;
    const assignments = world.assignments.filter(({ scoutId }) => scoutId === id);
    const assignment = assignments.find(({ activeSlot }) => activeSlot === id);
    const pending = assignments.find(({ reservedSlot }) => reservedSlot === id);
    const readyReports = assignments
      .filter(
        ({ activeSlot, reservedSlot, completesAt }) =>
          !activeSlot && !reservedSlot && completesAt <= now,
      )
      .map((a) => scoutReport(a));
    return {
      id,
      transferFrom: transferFrom(world, id, assignment?.spotId),
      name: `탐험가 ${slot}`,
      experience,
      ...scoutAbilities(experience, searchLevel),
      training: trainingOffer(world, scout),
      assignment: assignment ? scoutReport(assignment) : null,
      ...(pending && {
        reservation: {
          spotId: pending.spotId,
          missionId: pending.missionId,
          discovery: scoutReport(pending).discovery,
          startsAt: pending.startedAt.toISOString(),
        },
      }),
      ...(readyReports.length > 0 && { readyReports }),
    };
  });
  const responseLevel = Math.max(1, ...scouts.map((scout) => scout.responseLevel));
  const leaderDurationReductionPercent = scoutLeaderDurationReduction(world);
  const missions = Object.fromEntries(
    SCOUT_MISSIONS.map((mission) => {
      const repeatTerms = earlyDnaRepeatTerms(world, mission);
      return [
        mission.id,
        {
          ...scoutMissionBlock(world, mission, responseLevel),
          ...(leaderDurationReductionPercent ? { leaderDurationReductionPercent } : {}),
          ...(repeatTerms ? { repeatTerms } : {}),
        },
      ];
    }),
  );
  const hireBlockedReason = hireBlock(world);
  const fuel = getExpeditionEnergy(world.currency, now);
  const level = world.park.level;
  const prior = priorBundle(new Set(world.recentGrowth?.map((g) => g.goalId)), level);
  const available = scouts.filter(
    (s) => !s.training?.endsAt && s.id !== openSurvey(world)?.scoutId,
  );
  const scout = available.find((s) => !s.assignment) ?? available.find((s) => !s.reservation);
  const minStars = level < 30 ? 1 : level < 40 ? 2 : level < 45 ? 3 : 4;
  const suggested =
    level >= 20 && level < 50 && scout
      ? SCOUT_REGIONS.flatMap((region) =>
          region.spots.flatMap((spot) =>
            spot.missionIds.flatMap((id) => {
              const mission = getScoutMission(id);
              if (
                !mission ||
                !isGrowthSurvey(id, spot.id) ||
                scoutMissionBlock(world, mission, scout.responseLevel)?.blockedReason ||
                getScoutFuelCost(spot.id, id) > fuel.value ||
                scout.assignment?.missionId === id
              )
                return [];
              const { gold, seconds } = travelTerms(
                world,
                mission,
                spot.id,
                scout,
                scout.assignment?.spotId,
              );
              if (gold > world.currency.gold) return [];
              const priority =
                Number(prior.includes(id)) * 16 +
                Number(world.cappedMissions?.includes(id)) * 8 +
                (spot.stars >= minStars
                  ? 0
                  : level >= 45 && spot.stars >= 3
                    ? 1
                    : mission.reward.type === 'materials'
                      ? 2
                      : 3);
              return [
                {
                  id,
                  stars: spot.stars,
                  spot: spot.id,
                  title: mission.title,
                  gold,
                  seconds,
                  priority,
                  scoutId: scout.id,
                },
              ];
            }),
          ),
        ).sort((a, b) => a.priority - b.priority || a.seconds - b.seconds || a.gold - b.gold)[0]
      : undefined;
  return {
    ...(world.park.level >= 20 &&
      world.park.level < 50 && {
        growthHint: surveyHint(world.park.level),
        repeatTargets: prior,
        suggested,
        cappedMissions: world.cappedMissions,
      }),
    fieldNotes: scoutFieldNotes(world),
    repeatedMaterials: SCOUT_MISSIONS.filter(
      (m) => m.reward.type === 'materials' && world.claimed.has(m.id) && !m.gate?.once,
    ).map((m) => m.id),
    ...surveyStatus(world, now),
    serverNow: now.toISOString(),
    gold: world.currency.gold,
    fuel: fuel.value,
    fuelMax: fuel.capacity,
    diamond: world.currency.diamond,
    scouts,
    hireDiamondCost: HIRE_COSTS[scouts.length] ?? null,
    ...(hireBlockedReason ? { hireBlockedReason } : {}),
    missions,
    ...(teamOf(world.park).length
      ? {
          supportBySpot: Object.fromEntries(
            SCOUT_REGIONS.flatMap((r) =>
              r.spots.map((s) => [s.id, scoutSupport(world, s.id).percent]),
            ),
          ),
        }
      : {}),
    ...(world.lastReport ? { lastReport: scoutReport(world.lastReport) } : {}),
  };
}

@Injectable()
export class ScoutExpeditionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
    private readonly hybrids?: ExperimentalHybridService,
  ) {}

  private async inPark<T>(
    userId: string,
    perform: (tx: Prisma.TransactionClient, world: ScoutWorld, now: Date) => Promise<T>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.operations.settleInTransaction(tx, userId, true);
      const now = await scoutClock(tx);
      let world = await loadScoutWorld(tx, userId, now);
      await settleScoutTraining(tx, world, now);
      world = await this.sync(tx, world, now);
      if (await settleConditional(tx, world, now)) world = await loadScoutWorld(tx, userId, now);
      // Settlement holds the park lock. Use the scheduled start even after a long absence.
      for (const pending of world.assignments) {
        if (!pending.reservedSlot || pending.startedAt > now) continue;
        const active = world.assignments.find(({ activeSlot }) => activeSlot === pending.scoutId);
        if (active) {
          await tx.scoutAssignment.update({ where: { id: active.id }, data: { activeSlot: null } });
          active.activeSlot = null;
        }
        await tx.scoutAssignment.update({
          where: { id: pending.id },
          data: { activeSlot: pending.scoutId, reservedSlot: null },
        });
        pending.activeSlot = pending.scoutId;
        pending.reservedSlot = null;
      }
      return perform(tx, world, now);
    });
  }

  private async sync(
    tx: Prisma.TransactionClient,
    world: ScoutWorld,
    now: Date,
    cancelId?: string,
  ) {
    if (await advanceSurvey(tx, world, now, cancelId))
      world = await loadScoutWorld(tx, world.park.userId, now);
    if (await paySurveyRefunds(tx, world, now))
      world = await loadScoutWorld(tx, world.park.userId, now);
    return world;
  }
  estimate(userId: string, scoutId: string, selection: ExperimentalHybridSelection) {
    return this.inPark(userId, async (tx, world, now) =>
      surveyEstimate(world, await this.hybrids!.surveyQuote(tx, userId, selection, now), scoutId),
    );
  }
  startSurvey(
    userId: string,
    scoutId: string,
    selection: ExperimentalHybridSelection,
    requestId: string,
    signature: string,
  ) {
    return this.inPark(userId, async (tx, world, now) => {
      const existing = await tx.hybridSurveyPlan.findUnique({
        where: { parkId_requestId: { parkId: world.park.id, requestId } },
      });
      if (existing) return response(world, now);
      assertNormalParkOperation(world.park);
      const quote = await this.hybrids!.surveyQuote(tx, userId, selection, now);
      await createSurvey(tx, world, now, quote, scoutId, requestId, signature);
      return response(await loadScoutWorld(tx, userId, now), now);
    });
  }
  cancelSurvey(userId: string, id: string) {
    return this.inPark(userId, async (tx, world, now) =>
      response(await this.sync(tx, world, now, id), now),
    );
  }
  receiveSurvey(userId: string, id: string) {
    return this.inPark(userId, async (tx, world, now) => {
      const plan = openSurvey(world);
      if (!plan || plan.id !== id) return response(world, now);
      const due = world.assignments
        .filter((a) => a.scoutId === plan.scoutId && a.completesAt <= now)
        .sort((a, b) => a.completesAt.getTime() - b.completesAt.getTime());
      for (const a of due) {
        await this.grant(tx, world, now, userId, a);
        world = await loadScoutWorld(tx, userId, now);
      }
      return response(await this.sync(tx, world, now), now);
    });
  }

  getState(userId: string) {
    return this.inPark(userId, async (tx, world, now) => {
      await restoreLegacyHatchingExperience(tx, userId, world, now);
      return response(world, now);
    });
  }

  hire(userId: string, slot: number) {
    return this.inPark(userId, async (tx, world, now) => {
      if (world.park.scouts.some((scout) => scout.slot === slot)) return response(world, now);
      const reason = hireBlock(world);
      if (reason) throw new BadRequestException(reason);
      const index = world.park.scouts.length;
      if (slot !== index + 1)
        throw new BadRequestException('다음 탐험가부터 순서대로 고용해주세요.');
      const cost = HIRE_COSTS[index];
      if (cost > 0) {
        assertNormalParkOperation(world.park);
        const currency = await tx.currency.update({
          where: { userId },
          data: { diamond: { decrement: cost } },
        });
        await tx.transaction.create({
          data: {
            userId,
            type: 'SPEND',
            currencyType: 'diamond',
            amount: -cost,
            reason: '탐험가 고용',
            balanceAfter: currency.diamond,
          },
        });
      }
      await tx.scout.create({ data: { parkId: world.park.id, slot, hiredAt: now } });
      return response(await loadScoutWorld(tx, userId, now), now);
    });
  }

  train(userId: string, { scoutId, targetLevel }: TrainScoutRequest) {
    return this.inPark(userId, async (tx, world, now) => {
      const scout = world.park.scouts.find((s) => s.id === scoutId);
      if (!scout) throw new NotFoundException('고용한 탐험가를 찾을 수 없어요.');
      if (scout.searchLevel === targetLevel) return response(world, now);
      const offer = trainingOffer(world, scout);
      if (!offer || offer.targetLevel !== targetLevel)
        throw new BadRequestException('다음 탐색력 단계만 훈련할 수 있어요.');
      if (offer.endsAt) return response(world, now);
      if (offer.blockedReason) throw new BadRequestException(offer.blockedReason);
      assertNormalParkOperation(world.park);
      const currency = await tx.currency.update({
        where: { userId },
        data: { gold: { decrement: offer.gold } },
      });
      await tx.transaction.create({
        data: {
          userId,
          type: 'SPEND',
          currencyType: 'gold',
          amount: -offer.gold,
          reason: `탐험가 ${scout.slot} 탐색력 Lv.${targetLevel} 훈련`,
          balanceAfter: currency.gold,
        },
      });
      await tx.scout.update({
        where: { id: scoutId },
        data: { trainingEndsAt: new Date(now.getTime() + offer.seconds * 1000) },
      });
      return response(await loadScoutWorld(tx, userId, now), now);
    });
  }

  estimateDiscovery(userId: string, request: ScoutDiscoveryRequest) {
    return this.inPark(userId, async (_tx, world, now) => discoveryEstimate(world, now, request));
  }

  dispatch(userId: string, request: DispatchScoutRequest) {
    return this.dispatchMission(
      userId,
      request.scoutId,
      request.spotId,
      missionAtSpot(request),
      undefined,
      request.focusSpeciesId,
    );
  }

  conditional(userId: string, request: LeoApproval) {
    return this.inPark(userId, async (tx, world, now) => {
      await reserveConditional(tx, world, now, request);
      return response(await loadScoutWorld(tx, userId, now), now);
    });
  }

  reserve(userId: string, request: ReserveScoutRequest) {
    return this.dispatchMission(
      userId,
      request.scoutId,
      request.spotId,
      missionAtSpot(request),
      request.afterAssignmentId,
      request.focusSpeciesId,
    );
  }

  dispatchPersonalGlacier(userId: string, scoutId: string) {
    return this.dispatchMission(userId, scoutId, GLACIER_STORY_SPOT_ID, GLACIER_STORY_MISSION);
  }

  private dispatchMission(
    userId: string,
    scoutId: string,
    spotId: string,
    mission: ScoutMission,
    afterAssignmentId?: string,
    focusSpeciesId?: string,
  ) {
    const missionId = mission.id;
    return this.inPark(userId, async (tx, world, now) => {
      const scout = world.park.scouts.find(({ id }) => id === scoutId);
      if (!scout) throw new NotFoundException('고용한 탐험가를 찾을 수 없어요.');
      if (scout.trainingEndsAt) throw new BadRequestException('탐색력 훈련을 먼저 마쳐주세요.');
      const sameRequest = (a: ScoutAssignment) =>
        a.spotId === spotId &&
        a.missionId === missionId &&
        scoutReport(a).discovery?.focusSpeciesId === focusSpeciesId;
      if (openSurvey(world)?.scoutId === scoutId)
        throw new BadRequestException('연속 조사 보고서를 먼저 받아주세요.');
      const active = world.assignments.find(({ activeSlot }) => activeSlot === scoutId);
      if (afterAssignmentId) {
        if (!active || active.id !== afterAssignmentId || active.completesAt <= now)
          throw new BadRequestException('이미 파견 상태가 바뀌었어요. 탐험가 목록을 확인하세요.');
        const pending = world.assignments.find(({ reservedSlot }) => reservedSlot === scoutId);
        if (pending) {
          if (sameRequest(pending)) return response(world, now);
          throw new BadRequestException('이 탐험가는 다음 파견을 이미 예약했어요.');
        }
        assertNormalParkOperation(world.park);
      } else if (active) {
        if (sameRequest(active)) return response(world, now);
        throw new BadRequestException('이 탐험가의 보고서를 먼저 수령해주세요.');
      }
      if (mission.reward.type !== 'egg') assertNormalParkOperation(world.park);
      if (missionId === GLACIER_STORY_MISSION_ID) {
        const progress = await tx.storyProgress.findUnique({
          where: { userId_chapterId: { userId, chapterId: GLACIER_STORY_CHAPTER_ID } },
          select: { id: true },
        });
        if (!progress) throw new BadRequestException('시즌 3 이상 기온 장면을 먼저 시작하세요.');
        if (world.assignments.some((assignment) => assignment.missionId === missionId))
          throw new BadRequestException('진행 중인 빙하 조사의 귀환 보고서를 먼저 받으세요.');
        const completed = await tx.scoutAssignment.findFirst({
          where: { scout: { parkId: world.park.id }, missionId, claimedAt: { not: null } },
          select: { id: true },
        });
        if (completed) throw new BadRequestException('빙하 동굴 조사 보고서를 이미 받았어요.');
      }
      const abilities = scoutAbilities(scout.experience, scout.searchLevel);
      const reason = scoutMissionBlock(world, mission, abilities.responseLevel);
      if (reason?.blockedReason) throw new BadRequestException(reason.blockedReason);
      const estimate =
        missionId === discoveryId(spotId)
          ? discoveryEstimate(world, now, { scoutId, spotId, focusSpeciesId })
          : undefined;
      if (estimate?.blockedReason) throw new BadRequestException(estimate.blockedReason);
      const fuelCost = estimate?.fuel ?? getScoutFuelCost(spotId, missionId);
      const fuel = fuelCost > 0 ? getExpeditionEnergy(world.currency, now) : null;
      const { gold: fee, seconds } =
        estimate ?? travelTerms(world, mission, spotId, scout, active?.spotId);
      const needsLoan = world.currency.gold < fee;
      if (needsLoan && (afterAssignmentId || !readRecoveryOpening(world.park.recoveryOpening)))
        throw new BadRequestException('탐험 준비비가 부족해요.');
      if (fuel && fuel.value < fuelCost) throw new BadRequestException('탐험 연료가 부족해요.');
      const walletSpent = needsLoan
        ? (
            await payRecoveryPurchase(
              tx,
              userId,
              now,
              { kind: 'dispatch', id: missionId, spotId },
              fee,
            )
          ).walletSpent
        : fee;
      let balanceAfter = world.currency.gold - walletSpent;
      if (fuel || (!needsLoan && fee > 0)) {
        const currency = await tx.currency.update({
          where: { userId },
          data: {
            ...(!needsLoan && { gold: { decrement: fee } }),
            ...(fuel && {
              explorationEnergy: fuel.value - fuelCost,
              energyLastRechargedAt: fuel.last,
            }),
          },
        });
        balanceAfter = currency.gold;
      }
      if (walletSpent > 0)
        await tx.transaction.create({
          data: {
            userId,
            type: 'SPEND',
            currencyType: 'gold',
            amount: -walletSpent,
            reason: `${mission.title} 준비`,
            balanceAfter,
          },
        });
      const startsAt = afterAssignmentId && active ? active.completesAt : now;
      const sent = await tx.scoutAssignment.create({
        data: {
          scoutId,
          ...(afterAssignmentId ? { reservedSlot: scoutId } : { activeSlot: scoutId }),
          spotId,
          missionId,
          legacyMissionId: mission.legacyMissionId,
          ...(estimate
            ? drawDiscovery(estimate)
            : { reward: scoutRewardForDispatch(world, mission, abilities.searchLevel) }),
          startedAt: startsAt,
          completesAt: new Date(startsAt.getTime() + seconds * 1000),
        },
      });
      await scheduleSupport(tx, userId, scoutSupport(world, spotId), 'scout:' + sent?.id);
      return response(await loadScoutWorld(tx, userId, now), now);
    });
  }

  collect(userId: string, input: CollectionDto) {
    return this.inPark(userId, async (tx, world, now) =>
      collectOnce(tx, userId, world.park.id, 'reports', input, async () => {
        const received: string[] = [],
          held: string[] = [],
          items: string[] = [];
        const after = await collectionBoundary(tx, world.park, now);
        const known = new Set(world.claimed);
        const reserved = openSurvey(world)?.scoutId;
        for (const id of input.ids) {
          const a = world.assignments.find((x) => x.id === id);
          if (!a || a.completesAt > now) {
            held.push('이미 받은 보고서 또는 조사 중');
            continue;
          }
          const reward = a.reward as ScoutReward;
          const mission = getScoutMission(a.missionId);
          if (
            !mission ||
            !known.has(a.missionId) ||
            mission.gate?.once ||
            reward.type !== 'materials' ||
            a.scoutId === reserved ||
            a.startedAt.getTime() < after
          ) {
            held.push(
              (mission?.title ?? '조사') + ' · 첫 수령, 연속 조사 또는 주간·레벨 변경은 개별 확인',
            );
            continue;
          }
          await this.grant(tx, world, now, userId, a);
          received.push(id);
          items.push(
            '탐험가 ' +
              (world.park.scouts.find((s) => s.id === a.scoutId)?.slot ?? '') +
              ' · ' +
              reward.items
                .map(
                  (i) =>
                    MATERIAL_QUALITY_LABELS[i.quality] +
                    ' ' +
                    RESEARCH_MATERIAL_LABELS[i.material] +
                    ' +' +
                    i.amount,
                )
                .join(' · '),
          );
          world = await loadScoutWorld(tx, userId, now);
        }
        if (received.length) await this.sync(tx, world, now);
        return { received, held, items };
      }),
    );
  }
  claim(userId: string, id: string, missionId?: string) {
    return this.inPark(userId, async (tx, world, now) => {
      const assignment = await tx.scoutAssignment.findFirst({
        where: { id, missionId, scout: { parkId: world.park.id } },
      });
      if (!assignment) throw new NotFoundException('탐험 보고서를 찾을 수 없어요.');
      const lastReport = scoutReport(assignment, true);
      if (assignment.claimedAt) return { ...response(world, now), lastReport };
      if (assignment.completesAt > now)
        throw new BadRequestException('탐험가가 아직 조사 중이에요.');

      await this.grant(tx, world, now, userId, assignment);
      return {
        ...response(await this.sync(tx, await loadScoutWorld(tx, userId, now), now), now),
        lastReport,
      };
    });
  }

  private async grant(
    tx: Prisma.TransactionClient,
    world: ScoutWorld,
    now: Date,
    userId: string,
    assignment: ScoutAssignment,
  ) {
    const taken = await tx.scoutAssignment.updateMany({
      where: { id: assignment.id, claimedAt: null },
      data: { claimedAt: now, activeSlot: null },
    });
    if (!taken.count) return;
    await resolveSupport(tx, userId, 'scout:' + assignment.id, true);
    const received = assignment.reward as ScoutReward;
    const site = discoverySite(assignment.missionId, assignment.spotId);
    const source =
      site && received.type === 'egg'
        ? site.candidates.find((c) => c.speciesId === received.speciesId)?.mission
        : getScoutMission(assignment.missionId);
    const gate = source?.gate?.research;
    await recordParkActions(tx, world.park, [
      {
        kind: 'report',
        spot: assignment.spotId,
        mission: assignment.missionId,
        completedAt: assignment.completesAt,
        items: received.type === 'materials' ? received.items : undefined,
        available:
          world.park.level >= 20
            ? SCOUT_MISSIONS.filter(
                (m) =>
                  !scoutMissionBlock(
                    world,
                    m,
                    Math.max(
                      1,
                      ...world.park.scouts.map((s) => scoutAbilities(s.experience).responseLevel),
                    ),
                  )?.blockedReason,
              ).map((m) => m.id)
            : undefined,
      },
      ...(gate
        ? [
            {
              kind: 'application' as const,
              proofs: [gate.id + ':' + gate.level],
              label: '해금한 탐사 기술 첫 활용',
              at: assignment.completesAt.getTime(),
            },
          ]
        : []),
    ]);
    await grantScoutExpeditionReward(
      tx,
      userId,
      world.park.id,
      assignment,
      assignment.reward as ScoutReward,
      now,
    );
    await tx.scout.update({
      where: { id: assignment.scoutId },
      data: { experience: { increment: 1 } },
    });
  }
}
