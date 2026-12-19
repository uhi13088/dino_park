import { BadRequestException } from '@nestjs/common';
import { getScoutFuelCost, getScoutMission, SCOUT_REGIONS } from '@dino-park/game-data';
import type {
  FieldChoice,
  FieldJourney,
  ParkDesign,
  ScoutReward,
  ScoutDiscoverySnapshot,
} from '@dino-park/shared';
import type { Prisma, ScoutAssignment } from '@prisma/client';
import { scheduleSupport } from '../great-figure/support-work';
import { getParkStorageLimits } from '../economy/park-storage-limits';
import { readRecoveryOpening } from '../park/park-recovery.state';
import { readBudget } from '../park/policy-build-budget';
import { investmentPlans } from '../park/policy-build-investment';
import { policyInclude, policyPlan } from '../park/policy-types';
import { getExpeditionEnergy } from './expedition-state';
import { openSurvey, scoutSupport, travelTerms } from './hybrid-survey';
import { scoutAbilities, scoutMissionBlock, scoutRewardForDispatch } from './scout-mission.rules';
import type { ScoutWorld } from './scout-world';

type Tx = Prisma.TransactionClient;
type Leo = Extract<FieldChoice, { kind: 'leo' }>;
export type LeoApproval = {
  zone: string;
  after: string;
  target: string;
  found: string;
  missed: string;
  gold: number;
  fuel: number;
};
const conditional = 'leo:conditional';
const creditId = 'leo:unused';
type Credit = { gold: number; fuel: number };
const readProgram = (world: ScoutWorld, id: string) => {
  const p = (world.park.growthJournal as { design?: ParkDesign } | null)?.design?.zones.find(
    (z) => z.id === id,
  )?.program;
  if (
    world.park.leaderId === 'leo' &&
    world.park.level >= 25 &&
    p?.kind === 'leo' &&
    !readRecoveryOpening(world.park.recoveryOpening) &&
    !policyPlan(world.park.growthJournal).paused
  )
    return p;
};
const catalog = SCOUT_REGIONS.flatMap((region) =>
  region.spots.flatMap((spot) =>
    spot.missionIds.flatMap((id) => {
      const mission = getScoutMission(id);
      // A hidden discovery must never leak through availability of a unique-egg offer.
      if (
        !mission ||
        mission.gate?.once ||
        mission.gate?.noDuplicateEgg ||
        mission.reward.type === 'report'
      )
        return [];
      return [{ mission, spot, region, id: spot.id + '/' + id }];
    }),
  ),
);
export const leoRoutes = new Map(catalog.map((c) => [c.id, c]));
export function routesFor(world: ScoutWorld, active: ScoutAssignment): FieldJourney[] {
  const scout = world.park.scouts.find((s) => s.id === active.scoutId);
  if (
    !scout ||
    scout.trainingEndsAt ||
    openSurvey(world)?.scoutId === scout.id ||
    readRecoveryOpening(world.park.recoveryOpening)
  )
    return [];
  const ability = scoutAbilities(scout.experience, scout.searchLevel);
  return catalog.flatMap(({ mission, spot, region, id }) => {
    if (scoutMissionBlock(world, mission, ability.responseLevel)?.blockedReason) return [];
    const { gold, seconds } = travelTerms(world, mission, spot.id, scout, active.spotId);
    const fuel = getScoutFuelCost(spot.id, mission.id);
    return [
      {
        id,
        name: region.name + ' · ' + spot.name + ' · ' + mission.title,
        region: region.id,
        gold,
        fuel,
        detail: Math.ceil(seconds / 60) + '분',
      },
    ];
  });
}
export function canFind(active: ScoutAssignment, target: string) {
  const options = active.discovery as unknown as ScoutDiscoverySnapshot | null;
  if (options) return options.candidates.some((c) => c.speciesId === target && c.basisPoints > 0);
  const advertised = getScoutMission(active.missionId)?.reward;
  return advertised?.type === 'egg' && advertised.speciesId === target;
}
const matching = (p: Leo | undefined, a: LeoApproval) =>
  p && p.target === a.target && p.found === a.found && p.missed === a.missed;
export function escrow(a: FieldJourney, b: FieldJourney) {
  return { gold: Math.max(a.gold, b.gold), fuel: Math.max(a.fuel, b.fuel) };
}
export async function reserveConditional(tx: Tx, world: ScoutWorld, now: Date, a: LeoApproval) {
  const p = readProgram(world, a.zone);
  const active = world.assignments.find((row) => row.activeSlot && row.id === a.after);
  if (!active || active.completesAt <= now || !matching(p, a) || !canFind(active, a.target))
    throw new BadRequestException('진행 중인 조사와 목표 알, 저장한 두 후보를 다시 확인하세요.');
  const pending = world.assignments.find((r) => r.reservedSlot === active.scoutId);
  if (pending) {
    const saved = pending.reward as unknown as LeoApproval;
    if (
      pending.missionId === conditional &&
      saved.after === a.after &&
      saved.zone === a.zone &&
      matching(p, saved)
    )
      return;
    throw new BadRequestException('이미 다음 파견을 예약한 탐험가예요.');
  }
  const options = routesFor(world, active);
  const x = options.find((r) => r.id === a.found),
    y = options.find((r) => r.id === a.missed);
  if (!x || !y || x.id === y.id)
    throw new BadRequestException('바로 파견 가능한 서로 다른 후속 후보 두 곳이 필요해요.');
  const charge = escrow(x, y);
  if (charge.gold !== a.gold || charge.fuel !== a.fuel)
    throw new BadRequestException('예약 비용이 바뀌었어요. 견적을 확인하세요.');
  const { userId } = world.park;
  const park = await tx.park.findUniqueOrThrow({ where: { userId }, include: policyInclude });
  const ctx = {
    ...policyPlan(park.growthJournal),
    tx,
    park,
    now: now.getTime(),
    gold: world.currency.gold,
  };
  const budget = await readBudget(ctx, investmentPlans(ctx));
  const energy = getExpeditionEnergy(world.currency, now);
  if (budget.available < a.gold || energy.value < a.fuel)
    throw new BadRequestException('약정과 보호 금액을 제외하면 준비비 또는 연료가 모자라요.');
  const wallet = await tx.currency.update({
    where: { userId },
    data: {
      gold: { decrement: a.gold },
      ...(a.fuel && {
        explorationEnergy: energy.value - a.fuel,
        energyLastRechargedAt: energy.last,
      }),
    },
  });
  if (a.gold)
    await tx.transaction.create({
      data: {
        userId,
        type: 'SPEND',
        currencyType: 'gold',
        amount: -a.gold,
        reason: '조건부 파견 준비비 예치',
        balanceAfter: wallet.gold,
      },
    });
  // The ordinary unique reservation slot is the escrow. No second journey is drawn here.
  await tx.scoutAssignment.create({
    data: {
      scoutId: active.scoutId,
      reservedSlot: active.scoutId,
      missionId: conditional,
      spotId: active.spotId,
      startedAt: active.completesAt,
      completesAt: active.completesAt,
      reward: { ...a },
    },
  });
}
export async function leoRefund(tx: Tx, userId: string): Promise<Credit> {
  const flag = await tx.storyFlag.findUnique({
    where: { userId_flagId: { userId, flagId: creditId } },
  });
  return (flag?.value as unknown as Credit) ?? { gold: 0, fuel: 0 };
}
export function chooseJourney(approval: LeoApproval, result: ScoutReward) {
  return result.type === 'egg' && result.speciesId === approval.target
    ? approval.found
    : approval.missed;
}
// Called with the park locked, before the normal reservedSlot → activeSlot transfer.
export async function settleConditional(tx: Tx, world: ScoutWorld, now: Date) {
  const due = world.assignments.filter(
    (a) => a.reservedSlot && a.missionId === conditional && a.startedAt <= now,
  );
  if (!due.length && (world.park.leaderId !== 'leo' || world.park.level < 25)) return false;
  const { userId } = world.park;
  const credit = await leoRefund(tx, userId);
  for (const row of due) {
    const a = row.reward as unknown as LeoApproval;
    const active = world.assignments.find(
      (x) => x.activeSlot === row.scoutId && x.id === a.after && x.completesAt <= row.startedAt,
    );
    const p = readProgram(world, a.zone);
    const choice =
      active && matching(p, a) ? chooseJourney(a, active.reward as ScoutReward) : undefined;
    const entry = choice ? leoRoutes.get(choice) : undefined;
    const option =
      active && entry ? routesFor(world, active).find((c) => c.id === choice) : undefined;
    const scout = world.park.scouts.find((s) => s.id === row.scoutId);
    credit.gold += a.gold;
    credit.fuel += a.fuel;
    if (!active || !scout || !entry || !option || option.gold > a.gold || option.fuel > a.fuel) {
      await tx.scoutAssignment.delete({ where: { id: row.id } });
      continue;
    }
    const { mission, spot } = entry;
    credit.gold -= option.gold;
    credit.fuel -= option.fuel;
    const { seconds } = travelTerms(world, mission, spot.id, scout, active.spotId);
    await tx.scoutAssignment.update({
      where: { id: row.id },
      data: {
        spotId: spot.id,
        missionId: mission.id,
        legacyMissionId: mission.legacyMissionId,
        reward: scoutRewardForDispatch(world, mission, scout.searchLevel),
        completesAt: new Date(row.startedAt.getTime() + seconds * 1000),
      },
    });
    await scheduleSupport(tx, userId, scoutSupport(world, spot.id), 'scout:' + row.id);
  }
  if (!credit.gold && !credit.fuel) return !!due.length;
  const { goldCapacity } = await getParkStorageLimits(tx, world.park.id, now);
  const energy = getExpeditionEnergy(world.currency, now);
  const gold = Math.min(credit.gold, Math.max(0, goldCapacity - world.currency.gold));
  const fuel = Math.min(credit.fuel, Math.max(0, energy.capacity - energy.value));
  if (gold || fuel) {
    const wallet = await tx.currency.update({
      where: { userId },
      data: {
        gold: { increment: gold },
        ...(fuel && { explorationEnergy: energy.value + fuel, energyLastRechargedAt: energy.last }),
      },
    });
    if (gold)
      await tx.transaction.create({
        data: {
          userId,
          type: 'EARN',
          currencyType: 'gold',
          amount: gold,
          reason: '조건부 파견 미사용 준비비 반환',
          balanceAfter: wallet.gold,
        },
      });
  }
  if (gold || fuel || due.length) {
    const value = { gold: credit.gold - gold, fuel: credit.fuel - fuel };
    await tx.storyFlag.upsert({
      where: { userId_flagId: { userId, flagId: creditId } },
      create: { userId, flagId: creditId, value },
      update: { value },
    });
    return true;
  }
  return false;
}
