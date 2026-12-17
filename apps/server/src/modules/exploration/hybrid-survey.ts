import { scheduleSupport } from '../great-figure/support-work';
import { teamOf, support, shortened } from '../great-figure/figure-support';
import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import type { HybridSurveyPlan, Prisma } from '@prisma/client';
import {
  EARLY_DRIVE_MISSIONS,
  getScoutFuelCost,
  getScoutMission,
  SCOUT_REGIONS,
} from '@dino-park/game-data';
import {
  leaderDiscountedAmount,
  MaterialQuality,
  ResearchMaterial,
  scoutPreparationGold,
  scoutTravelSeconds,
  type ExperimentalHybridQuote,
  type ExperimentalHybridSelection,
  type HybridSurveyEstimate,
  type HybridSurveyProgress,
  type HybridSurveyTrip,
  type ScoutMission,
  type ScoutReward,
} from '@dino-park/shared';
import { getParkStorageLimits } from '../economy/park-storage-limits';
import { readRecoveryOpening } from '../park/park-recovery.state';
import { regionFor } from '../park/survey-outcome';
import {
  earlyDnaRepeatTerms,
  scoutAbilities,
  scoutLeaderDurationReduction,
  scoutMissionBlock,
  scoutMissionClaimed,
  scoutRewardForDispatch,
} from './scout-mission.rules';
import type { ScoutWorld } from './scout-world';

type Tx = Prisma.TransactionClient;
type Leg = HybridSurveyTrip & { assignmentId?: string; skipped?: boolean; actual?: number };
type Target = { material: ResearchMaterial; shortage: number; required: number };
type Itinerary = { targets: Target[]; legs: Leg[]; end: number };
const route = (plan: HybridSurveyPlan) => plan.itinerary as unknown as Itinerary;
const eligible = new Set<string>(
  EARLY_DRIVE_MISSIONS.filter((m) => m.reward.type === 'material').map((m) => m.id),
);
const spots = SCOUT_REGIONS.flatMap((region) =>
  region.spots.flatMap((spot) =>
    spot.missionIds
      .filter((id) => eligible.has(id) && !getScoutFuelCost(spot.id, id))
      .map((id) => ({ spotId: spot.id, mission: getScoutMission(id)! })),
  ),
);
export const openSurvey = (world: ScoutWorld) =>
  world.park.hybridSurveys?.find((p) => p.activeSlot);
export function previousRegion(world: ScoutWorld, id: string, preceding?: string) {
  if (world.park.level < 20 || world.park.leaderId !== 'leo') return undefined;
  return regionFor(preceding ?? world.transferHistory?.find((a) => a.scoutId === id)?.spotId);
}
export function scoutSupport(world: ScoutWorld, spotId: string) {
  return support(teamOf(world.park), 'scout', { region: regionFor(spotId) });
}
export function travelTerms(
  world: ScoutWorld,
  mission: ScoutMission,
  spotId: string,
  scout: { id: string; experience: number },
  previous?: string,
) {
  const baseSeconds = earlyDnaRepeatTerms(world, mission)?.seconds ?? mission.seconds;
  const seconds = leaderDiscountedAmount(
    scoutTravelSeconds(baseSeconds, scoutAbilities(scout.experience).mobilityLevel),
    scoutLeaderDurationReduction(world, mission),
  );
  const gold = scoutPreparationGold(
    mission.gold,
    previousRegion(world, scout.id, previous),
    regionFor(spotId),
  );
  return { seconds: shortened(seconds, scoutSupport(world, spotId)), gold };
}
export function surveyStatus(world: ScoutWorld, now: Date) {
  const plan = openSurvey(world);
  const surveyRefund = world.park.hybridSurveys?.reduce((n, p) => n + p.refund, 0) ?? 0;
  if (!plan) return surveyRefund ? { surveyRefund } : {};
  const { legs, end } = route(plan);
  const hybridSurvey: HybridSurveyProgress = {
    id: plan.id,
    scoutId: plan.scoutId,
    selection: plan.selection as unknown as ExperimentalHybridSelection,
    prepaid: plan.prepaid,
    reserved: legs.reduce((n, l) => n + (l.assignmentId || l.skipped ? 0 : l.gold), 0),
    started: legs.filter((l) => l.assignmentId).length,
    skipped: legs.filter((l) => l.skipped).length,
    total: legs.length,
    ready: world.assignments.filter(
      (a) => a.completesAt <= now && legs.some((l) => l.assignmentId === a.id),
    ).length,
    endsAt: new Date(
      end + legs.reduce((n, l) => n + (l.assignmentId || l.skipped ? 0 : l.seconds * 1000), 0),
    ).toISOString(),
  };
  return { hybridSurvey, surveyRefund };
}
function targetsFor(quote: ExperimentalHybridQuote): Target[] {
  return quote.ingredients
    .filter(
      (i) =>
        i.quality === MaterialQuality.MIDDLE &&
        i.material !== ResearchMaterial.STABILIZER &&
        i.amount > i.available,
    )
    .map((i) => ({ material: i.material, shortage: i.amount - i.available, required: i.amount }));
}
// Precision collection adds low-grade DNA alongside the recipe's middle-grade DNA.
// Keep the full reward for collection but only count the recipe grade toward a leg.
function surveyAmount(reward: ScoutReward, material: ResearchMaterial) {
  if (reward.type !== 'materials') return 0;
  return reward.items.reduce(
    (sum, item) =>
      item.material === material && item.quality === MaterialQuality.MIDDLE
        ? sum + item.amount
        : sum,
    0,
  );
}
export function surveyEstimate(
  world: ScoutWorld,
  quote: ExperimentalHybridQuote,
  scoutId: string,
): HybridSurveyEstimate {
  const scout = world.park.scouts.find((s) => s.id === scoutId);
  if (!scout) throw new BadRequestException('탐험가를 선택하세요.');
  const trips: HybridSurveyTrip[] = [];
  const remaining: HybridSurveyEstimate['remaining'] = [];
  const targets = targetsFor(quote);
  for (const t of targets) {
    let left = t.shortage;
    while (left > 0 && trips.length < 7) {
      const options = spots.flatMap(({ mission, spotId }) => {
        if (
          !scoutMissionClaimed(world, mission) ||
          scoutMissionBlock(world, mission, scoutAbilities(scout.experience).responseLevel)
            ?.blockedReason
        )
          return [];
        const reward = earlyDnaRepeatTerms(world, mission)?.reward ?? mission.reward;
        const amount = surveyAmount(reward, t.material);
        if (!amount) return [];
        return [
          {
            spotId,
            missionId: mission.id,
            material: t.material,
            amount,
            ...travelTerms(world, mission, spotId, scout, trips.at(-1)?.spotId),
          },
        ];
      });
      const trip = options.sort((a, b) => a.seconds - b.seconds || a.gold - b.gold)[0];
      if (!trip) break;
      left -= trip.amount;
      trips.push(trip);
    }
    if (left > 0) remaining.push({ material: t.material, amount: left });
  }
  const seconds = trips.reduce((n, t) => n + t.seconds, 0),
    gold = trips.reduce((n, t) => n + t.gold, 0);
  const { parentIds, focus, tier, stabilizer, guidance } = quote.selection;
  const signature = createHash('sha256')
    .update(
      JSON.stringify([
        scoutId,
        parentIds,
        focus,
        tier,
        !!stabilizer,
        quote.gold,
        targets,
        trips,
        ...(guidance ? [guidance.environment, guidance.quality] : []),
      ]),
    )
    .digest('hex');
  const blockedReason =
    process.env.HYBRID_SURVEY_ENABLED === 'false'
      ? '지금은 새 연속 조사를 시작할 수 없어요. 개별 조사로 재료를 모을 수 있어요.'
      : readRecoveryOpening(world.park.recoveryOpening)
        ? '일반 운영을 재개하세요.'
        : scout.trainingEndsAt
          ? '탐색력 훈련을 먼저 마쳐주세요.'
          : openSurvey(world)
            ? '기존 연속 조사를 마쳐주세요.'
            : world.assignments.some((a) => a.scoutId === scoutId)
              ? '이 탐험가의 파견과 보고서 수령을 먼저 마쳐주세요.'
              : !trips.length
                ? targets.length
                  ? targets.every((t) => t.material === ResearchMaterial.MUTATION_CELL)
                    ? '변이 분화구에서 중급 변이세포를 조사하세요.'
                    : '첫 조사 보고서를 탐험에서 먼저 받으세요.'
                  : '조사할 중급 재료가 충분해요.'
                : world.currency.gold < gold
                  ? '조사 준비비가 부족해요.'
                  : undefined;
  return { scoutId, trips, seconds, gold, signature, remaining, blockedReason };
}

export async function createSurvey(
  tx: Tx,
  world: ScoutWorld,
  now: Date,
  quote: ExperimentalHybridQuote,
  scoutId: string,
  requestId: string,
  signature: string,
) {
  const estimate = surveyEstimate(world, quote, scoutId);
  if (estimate.blockedReason) throw new BadRequestException(estimate.blockedReason);
  if (estimate.signature !== signature)
    throw new BadRequestException('재고 또는 파견 조건이 바뀌었어요. 견적을 다시 확인하세요.');
  const { gold, trips } = estimate;
  const parkId = world.park.id,
    userId = world.park.userId;
  const currency = await tx.currency.update({
    where: { userId },
    data: { gold: { decrement: gold } },
  });
  await tx.transaction.create({
    data: {
      userId,
      type: 'SPEND',
      currencyType: 'gold',
      amount: -gold,
      reason: '합성 재료 연속 조사 준비',
      balanceAfter: currency.gold,
    },
  });
  const itinerary: Itinerary = { targets: targetsFor(quote), legs: trips, end: now.getTime() };
  const plan = await tx.hybridSurveyPlan.create({
    data: {
      parkId,
      activeSlot: parkId,
      requestId,
      scoutId,
      prepaid: gold,
      selection: quote.selection as unknown as Prisma.InputJsonValue,
      itinerary: itinerary as unknown as Prisma.InputJsonValue,
      createdAt: now,
    },
  });
  world.park.hybridSurveys.push(plan);
  await advanceSurvey(tx, world, now);
}

// Synchronize in chronological order under the park lock, including on an offline return.
// A leg consumes its prepaid share only when an actual assignment is created.
export async function advanceSurvey(tx: Tx, world: ScoutWorld, now: Date, cancelId?: string) {
  const plan = openSurvey(world);
  if (!plan) return false;
  const { scoutId } = plan;
  const { legs, targets, end } = route(plan);
  const cancel = cancelId === plan.id || !!readRecoveryOpening(world.park.recoveryOpening);
  if (end > now.getTime() && !cancel) return false;
  const scout = world.park.scouts.find((s) => s.id === scoutId);
  const stock = await tx.resourceInventory.findMany({
    where: { parkId: world.park.id, quality: { gte: MaterialQuality.MIDDLE } },
  });
  const abilities = scoutAbilities(scout?.experience ?? 0, scout?.searchLevel);
  let refund = plan.refund,
    until = end,
    changed = false;
  for (const leg of legs) {
    if (leg.assignmentId || leg.skipped) continue;
    if (until > now.getTime() && !cancel) break;
    const mission = getScoutMission(leg.missionId);
    const target = targets.find((t) => t.material === leg.material)!;
    const produced = legs
      .filter((l) => l.material === leg.material)
      .reduce((n, l) => n + (l.actual ?? 0), 0);
    const unclaimed = legs
      .filter(
        (l) =>
          l.material === leg.material && world.assignments.some((a) => a.id === l.assignmentId),
      )
      .reduce((n, l) => n + (l.actual ?? 0), 0);
    const available = stock
      .filter(
        (i) =>
          i.material === leg.material &&
          (i.material !== ResearchMaterial.MUTATION_CELL || i.quality === MaterialQuality.MIDDLE),
      )
      .reduce((n, i) => n + i.amount, unclaimed);
    changed = true;
    if (
      cancel ||
      !scout ||
      !mission ||
      !scoutMissionClaimed(world, mission) ||
      getScoutFuelCost(leg.spotId, leg.missionId) ||
      scoutMissionBlock(world, mission, abilities.responseLevel)?.blockedReason ||
      produced >= target.shortage ||
      available >= target.required
    ) {
      leg.skipped = true;
      refund += leg.gold;
      continue;
    }
    const active = world.assignments.find((a) => a.activeSlot === scoutId);
    if (active) {
      await tx.scoutAssignment.update({ where: { id: active.id }, data: { activeSlot: null } });
      active.activeSlot = null;
    }
    const reward: ScoutReward = scoutRewardForDispatch(world, mission, abilities.searchLevel);
    const actual = surveyAmount(reward, leg.material);
    if (!actual) throw new BadRequestException('재료 조사 조건을 다시 확인하세요.');
    const data = {
      scoutId,
      activeSlot: scoutId,
      spotId: leg.spotId,
      missionId: mission.id,
      legacyMissionId: mission.legacyMissionId,
      reward,
      startedAt: new Date(until),
      completesAt: new Date(until + leg.seconds * 1000),
    };
    const a = await tx.scoutAssignment.create({ data });
    await scheduleSupport(tx, world.park.userId, scoutSupport(world, leg.spotId), 'scout:' + a.id);
    world.assignments.push(a);
    leg.assignmentId = a.id;
    leg.actual = actual;
    until = a.completesAt.getTime();
  }
  const closed = legs.every(
    (l) => l.skipped || (l.assignmentId && !world.assignments.some((a) => a.id === l.assignmentId)),
  );
  if (changed || closed)
    await tx.hybridSurveyPlan.update({
      where: { id: plan.id },
      data: {
        itinerary: { targets, legs, end: until } as unknown as Prisma.InputJsonValue,
        refund,
        activeSlot: closed ? null : plan.parkId,
      },
    });
  return changed || closed;
}
export async function paySurveyRefunds(tx: Tx, world: ScoutWorld, now: Date) {
  const pending = world.park.hybridSurveys?.filter((p) => p.refund > 0);
  if (!pending?.length) return false;
  const { userId, id } = world.park;
  const { goldCapacity } = await getParkStorageLimits(tx, id, now);
  let room = Math.max(0, goldCapacity - world.currency.gold),
    paid = 0;
  for (const p of pending) {
    if (!room) break;
    const amount = Math.min(room, p.refund);
    await tx.hybridSurveyPlan.update({
      where: { id: p.id },
      data: { refund: { decrement: amount } },
    });
    paid += amount;
    room -= amount;
  }
  if (paid) {
    const wallet = await tx.currency.update({
      where: { userId },
      data: { gold: { increment: paid } },
    });
    await tx.transaction.create({
      data: {
        userId,
        type: 'EARN',
        currencyType: 'gold',
        amount: paid,
        reason: '연속 조사 미사용 준비비 반환',
        balanceAfter: wallet.gold,
      },
    });
  }
  return paid > 0;
}
