import {
  EARLY_PRODUCTION_RECIPES,
  METAL_WORKSHOP_TYPE_ID,
  getProductionDurationSeconds,
} from '@dino-park/game-data';
import { contains } from './park-admission.logic';
import { FEEDING_GOLD_COST, PARK_LEADER_BENEFITS } from '@dino-park/shared';
import { RESEARCH_MATERIALS } from '../research/technology-progress';
import {
  ORDER_FLAG,
  nadiaBatchSeconds,
  orderCost,
  productionLotLimit,
  productionTimeReduction,
  projectProduction,
  type TargetOrder,
} from '../resources/production-quote';
import { BATCH_RESEARCH_ID, PROCESSING_RESEARCH_ID } from '../resources/passive-production';
import { levelEntryId } from './late-guide-progress';
import { nextKeeperAppointment } from './design-keeper';
import { duties } from './park-duty';
import { keeperEndsAt, readHabitatEnrichment } from './park-habitat-enrichment.logic';
import { completedCleanerShift } from './park-ice-cream.logic';
import type { PolicyContext, PolicyReading } from './policy-types';
import type { Plans, PolicyGoal } from './policy-build-investment';
import { readTrips, SAFARI_TRIPS } from './policy-build-tour';

export async function readBudget(ctx: PolicyContext, plans: Plans) {
  const { tx, park, now, gold } = ctx;
  const { userId } = park;
  const pending = (await duties(tx, userId)).filter((d) => d.status === 'pending');
  const flags = await tx.storyFlag.findMany({
    where: { userId, flagId: { in: [ORDER_FLAG, SAFARI_TRIPS] } },
  });
  const trips = readTrips(flags.find((f) => f.flagId === SAFARI_TRIPS)?.value);
  const scheduled = flags.find((f) => f.flagId === ORDER_FLAG)?.value as unknown as
    | TargetOrder
    | undefined;
  const order =
    scheduled?.pending &&
    park.productionJobs.some(
      (job) =>
        !job.claimedAt && job.id === scheduled.previous && job.buildingId === scheduled.buildingId,
    )
      ? scheduled
      : undefined;
  let nextCharge = Math.min(Infinity, ...pending.map((d) => Math.max(now, d.due)));
  let held = (order?.gold ?? 0) + pending.reduce((n, row) => n + row.cost + row.allowance, 0);
  let completedShift = completedCleanerShift(park.iceCreamService, now);
  for (const building of park.buildings) {
    const state = readHabitatEnrichment(building);
    if (!state) continue;
    const end = keeperEndsAt(state);
    // Before permanent hiring, lastReport was written only after a completed
    // shift. New saves retain a partial report on dismissal as well.
    const completed =
      state.completedShiftAt === undefined
        ? !!state.lastReport
        : state.completedShiftAt > 0 && state.completedShiftAt <= now;
    if (completed || (end !== null && end <= now)) completedShift = true;
    const keeper = state.keeper;
    if (!keeper) continue;
    const nextRound = nextKeeperAppointment(park, building, now, state);
    if (!nextRound) continue;
    // The vault projection stops at the next change to care, even if it costs
    // no gold. Staff wages are already part of the hourly maintenance forecast.
    nextCharge = Math.min(nextCharge, Math.max(now, nextRound.at));
    if (!keeper.employed && keeper.usesSharedFeed) {
      const residents = park.dinosaurs.filter(
        (d) => !d.isRelief && d.isInPark && contains(building, { x: d.positionX, y: d.positionY }),
      ).length;
      // Direct shifts can authorize uncapped emergency feeding, once per current resident.
      held += Math.min(keeper.allowance ?? Infinity, residents * FEEDING_GOLD_COST);
    }
  }
  const goal = plans.resolve(
    ctx.goal ?? pending.find((d) => d.goal.key !== 'none')?.goal.key ?? order?.cost.key,
  );
  const next = ctx.nextGoal !== goal?.id ? plans.resolve(ctx.nextGoal) : undefined;
  const amount = Math.max(ctx.reserve ?? 0, goal?.costs.gold ?? 0);
  const protectedByDuty = Math.max(0, ...pending.map((d) => d.goal.gold));
  // Manual floor and quote describe the same envelope. Protect the larger amount exactly once.
  const available = gold - held - Math.max(protectedByDuty, ctx.active.includes(1) ? amount : 0);
  const example = Math.max(protectedByDuty, amount);
  const balance = gold - held - example;
  const reading: PolicyReading = {
    id: 1,
    target: goal?.ref,
    action: goal?.id.startsWith('build:') ? 'build' : 'research',
    status: !example ? 'waiting' : balance < 0 ? 'blocked' : 'done',
    summary: !example
      ? '남길 금액이나 다음 연구·시설 목표를 선택하세요.'
      : balance < 0
        ? `승인한 업무와 투자금을 지키려면 ${-balance}골드가 더 필요해요.`
        : `투자금 ${example}골드를 남겨도 ${balance}골드를 쓸 수 있어요.`,
    metrics: [
      `잔액 ${gold} · 미지급 약정 최대 ${held}골드`,
      ...(goal ? [goal.name + ' ' + goal.costs.gold + '골드'] : []),
      ...(ctx.goal && !goal ? ['기존 견적은 완료·선결제 또는 변경되어 제외했어요.'] : []),
    ],
  };
  return {
    trips,
    held,
    available,
    goal,
    next,
    order,
    nextCharge,
    completedShift,
    reading,
    free: gold - held - protectedByDuty,
  };
}

export type PolicyBudget = Awaited<ReturnType<typeof readBudget>>;
const names = { wood: '목재', stone: '석재', metal: '금속' };

export async function materialAdvice(
  ctx: PolicyContext,
  plans: Plans,
  budget: PolicyBudget,
  paired: boolean,
): Promise<PolicyReading> {
  const id = paired ? 33 : 16;
  const { goal, next, order } = budget;
  const action = 'resources';
  if (!goal || (paired && (!next || next.id === goal.id)))
    return {
      id,
      action: 'research',
      status: 'waiting',
      summary: paired
        ? '차례로 진행할 서로 다른 두 투자 목표를 골라주세요.'
        : '다음 연구나 시설을 고르면 필요한 자재를 계산해요.',
    };
  const { park, now } = ctx;
  const cap = plans.context.capacityPerMaterial;
  const targets: PolicyGoal[] = paired && next ? [goal, next] : [goal];
  const metrics = targets.map((t, i) => `${i + 1}. ${t.name} · ${t.costs.gold}골드`);
  let gold = 0;
  let shortage = false;
  let collectible = false;
  let lackingPlant = false;
  let newOrder = false;
  let future = false;
  for (const key of RESEARCH_MATERIALS) {
    const name = names[key];
    const first = goal.costs[key];
    const second = paired && next ? next.costs[key] : 0;
    const need = first + second;
    const available = plans.stock[key];
    if (need <= available) continue;
    shortage = true;
    if (
      Math.max(first, second) > Math.max(available, cap) ||
      second > Math.max(cap, available - first)
    )
      return {
        id,
        action: 'research',
        status: 'blocked',
        summary: `${name} 보관 한도 ${cap}개를 먼저 늘리세요.`,
        metrics,
      };
    const recipe = EARLY_PRODUCTION_RECIPES.find((r) => r.material === key)!;
    const plant = park.buildings.find(
      (b) => b.typeId === recipe.buildingTypeId && b.status === 'ACTIVE',
    );
    const jobs = park.productionJobs.filter((j) => j.material === key && !j.claimedAt);
    let ready = 0;
    let progress = 0;
    for (const job of jobs) {
      if (job.readyAt.getTime() <= now) ready += job.quantity;
      else progress += job.quantity;
    }
    let metalReady: number | undefined;
    if (plant?.typeId === METAL_WORKSHOP_TYPE_ID && !jobs.length) {
      const checkpoint = await ctx.tx.passiveProduction.findUnique({
        where: { buildingId: plant.id },
      });
      if (checkpoint) {
        const growthClaims = park.growthClaims.filter(
          (c) => c.goalId === levelEntryId(PARK_LEADER_BENEFITS.nadiaMetalLevel),
        );
        const batch = projectProduction(
          recipe,
          checkpoint,
          new Date(now),
          park.technologyResearch,
          { ...park, growthClaims },
        );
        ready = Math.round(batch.storedLots * recipe.batchQuantity);
        if (batch.nextReadyAt) metalReady = Math.ceil((+batch.nextReadyAt - now) / 1000);
      }
    }
    const reserved =
      plant && order?.buildingId === plant.id ? order.lots * recipe.batchQuantity : 0;
    const room = Math.max(0, cap - available);
    const collect = Math.min(room, ready);
    const missing = Math.max(0, need - available);
    const firstNeeds = Math.max(0, first - available);
    const remaining = Math.max(0, missing - ready - progress);
    collectible ||= collect > 0;
    future ||= progress > 0 || reserved > 0 || metalReady !== undefined;
    metrics.push(
      `${name} 부족 ${firstNeeds}개${paired ? ' + ' + (missing - firstNeeds) + '개' : ''} · 수확 가능 ${collect} · 진행 ${progress}${reserved ? ' · 예약 최대 ' + reserved : ''}`,
    );
    if (!remaining) continue;
    if (!plant) {
      metrics.push(name + ' 생산 시설을 완공하거나 자재를 확보하세요.');
      lackingPlant = true;
      continue;
    }
    if (key === 'metal') {
      metrics.push(
        metalReady === undefined
          ? '제철소 수확 후 자동 생산'
          : `다음 금속 ${recipe.batchQuantity}개까지 ${metalReady}초`,
      );
      continue;
    }
    if (reserved > 0) continue;
    const limit = productionLotLimit(
      recipe,
      plans.context.completed.get(BATCH_RESEARCH_ID) ?? 0,
      park.leaderId,
    );
    const bag = recipe.batchQuantity;
    const firstRoom = Math.max(0, room - ready - progress);
    const maxNow = Math.ceil(firstRoom / bag);
    const lots = Math.min(limit, Math.ceil(remaining / bag), maxNow);
    if (lots === 0) {
      metrics.push('첫 투자 뒤 창고를 비우고 다시 계산해요.');
      continue;
    }
    const cost = lots * orderCost(recipe, park);
    const duration = getProductionDurationSeconds(
      {
        ...recipe,
        batchSeconds: nadiaBatchSeconds(recipe, park),
        timeReductionPercent: productionTimeReduction(
          recipe,
          plans.context.completed.get(PROCESSING_RESEARCH_ID) ?? 0,
        ),
      },
      lots,
    );
    const extra = Math.max(0, lots * bag - remaining);
    metrics.push(`${name} ${lots}회분 · ${cost}골드 · ${duration}초 · 잉여 ${extra}개`);
    gold += cost;
    newOrder = true;
  }
  const delay = paired && newOrder && budget.free - gold < goal.costs.gold;
  if (delay)
    return {
      id,
      action,
      status: 'blocked',
      summary: '첫 투자금을 지키기 위해 묶음 주문을 보류해요.',
      metrics,
      estimated: true,
    };
  return {
    id,
    action,
    status: !shortage
      ? 'done'
      : collectible || newOrder
        ? 'ready'
        : lackingPlant
          ? 'blocked'
          : future
            ? 'waiting'
            : 'done',
    estimated: true,
    metrics,
    // Harvesting existing output is free. A paid order is reconsidered after collection.
    ...(newOrder && !collectible && { cost: gold }),
    summary: !shortage
      ? '선택한 투자에 필요한 자재가 이미 있어요.'
      : collectible
        ? '시설에 있는 자재부터 수확하세요.'
        : newOrder
          ? `기존 생산분을 뺀 추가 주문은 ${gold}골드예요.`
          : lackingPlant
            ? '생산 시설이나 보관 공간을 확인하세요.'
            : '첫 지출이나 기존 생산이 끝나면 다시 계산해요.',
  };
}
