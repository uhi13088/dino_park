import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { Prisma, type Park } from '@prisma/client';
import { RESEARCH_LAB_ID, TECHNOLOGY_CATALOG } from '@dino-park/game-data';
import type {
  ResearchCosts,
  ResearchReservation,
  ResearchReservationOption,
  TechnologyPrerequisite,
} from '@dino-park/shared';
import type { ResourcesService } from '../resources/resources.service';
import type { readResearch } from './read-research';
import { researchEvidence, startPaidResearch } from './research-work';
import { quoteResearchRank, RESEARCH_MATERIALS } from './technology-progress';

type Tx = Prisma.TransactionClient;
type World = Awaited<ReturnType<typeof readResearch>>;
type Escrow = { costs: ResearchCosts; produced: Omit<ResearchCosts, 'gold'> };
type Booking = Pick<Escrow, 'produced'> & {
  buildingId: string;
  order: ResearchReservation;
  evidence: ReturnType<typeof researchEvidence>;
};
type Ledger = { booking?: Booking; refund?: Escrow };
type ParkAccount = Pick<Park, 'id' | 'level' | 'researchReservation'>;
const zero = { gold: 0, wood: 0, stone: 0, metal: 0 };

function ledger(value: Park['researchReservation']): Ledger {
  return (value ?? {}) as Ledger;
}

function save(tx: Tx, parkId: string, value: Ledger) {
  return tx.park.update({
    where: { id: parkId },
    data: {
      researchReservation:
        value.booking || value.refund
          ? (value as unknown as Prisma.InputJsonObject)
          : Prisma.DbNull,
    },
    select: { id: true },
  });
}

export function researchQueue(value: Park['researchReservation']) {
  const { booking, refund } = ledger(value);
  return {
    ...(booking && { reservation: booking.order }),
    ...(refund && { refund: refund.costs }),
  };
}

export function reservedLab(value: Park['researchReservation']) {
  return ledger(value).booking?.buildingId;
}

export function researchConflict(value: Park['researchReservation'], now: Date, seconds: number) {
  const { booking } = ledger(value);
  if (booking && now.getTime() + seconds * 1000 > Date.parse(booking.order.startsAt))
    return '예약한 연구와 시간이 겹쳐요. 예약을 유지하려면 더 짧은 연구를 선택하세요.';
}

// Both previews and purchases quote the same work after deducting the upgrade.
// A current job may finish a prerequisite before the booked start time.
function options(world: World, level: number, constructionEnds: Date, cost: ResearchCosts) {
  const { context, pending } = world;
  if (reservedLab(world.park.researchReservation) || level !== context.labLevel + 1) return [];
  const start = Math.max(
    constructionEnds.getTime(),
    ...pending.map((j) => j.completesAt.getTime()),
  );
  const completed = new Map(context.completed);
  for (const j of pending) completed.set(j.technologyId, j.level);
  const projected = {
    ...context,
    activeJobs: 0,
    completed,
    labLevel: level,
    gold: context.gold - cost.gold,
    stock: {
      wood: context.stock.wood - cost.wood,
      stone: context.stock.stone - cost.stone,
      metal: context.stock.metal - cost.metal,
    },
  };
  return TECHNOLOGY_CATALOG.flatMap((technology) => {
    const previous = completed.get(technology.id) ?? 0;
    const rank = technology.ranks.find((r) => r.labLevel === level && r.level > previous);
    if (!rank) return [];
    const quote = quoteResearchRank(technology, rank, projected);
    if (rank.level > previous + 1)
      quote.unavailableReason = `${technology.name} Lv.${rank.level - 1} 연구를 먼저 완료하세요.`;
    const { durationSeconds, costs, unavailableReason } = quote;
    const option: ResearchReservationOption = {
      technologyId: technology.id,
      level: rank.level,
      name: technology.name,
      costs,
      durationSeconds,
      startsAt: new Date(start).toISOString(),
      completesAt: new Date(start + durationSeconds * 1000).toISOString(),
      ...(unavailableReason && { unavailableReason }),
    };
    return [{ technology, quote, option, projected }];
  });
}

export function researchOptions(
  world: World,
  level: number,
  constructionEnds: Date,
  cost: ResearchCosts,
) {
  // Only order the preview. The purchase is always an explicit choice.
  const activity = world.park._count;
  const priorities = new Set<string>();
  if (world.park.user?._count?.hatchingQueue) {
    priorities.add('care-incubation');
    priorities.add('care-hatch-capacity');
  }
  if (activity?.hybridSurveys || activity?.repeatSyntheses || activity?.experimentalHybridJobs) {
    priorities.add('gene-synthesis-budget');
    priorities.add('gene-culture');
    priorities.add('exp-collection');
  }
  if (activity?.dinosaurs) {
    priorities.add('care-upkeep');
    if (activity.dinosaurs > 1) priorities.add('care-group-feeding');
  }
  return options(world, level, constructionEnds, cost)
    .map((candidate) => candidate.option)
    .sort(
      (a, b) =>
        Number(!!a.unavailableReason) - Number(!!b.unavailableReason) ||
        Number(priorities.has(b.technologyId)) - Number(priorities.has(a.technologyId)),
    );
}

export async function reserveResearch(
  tx: Tx,
  resources: ResourcesService,
  world: World,
  lab: { id: string; typeId: string; level: number },
  constructionEnds: Date,
  request: TechnologyPrerequisite,
) {
  const { park } = world;
  if (lab.typeId !== RESEARCH_LAB_ID)
    throw new BadRequestException('DNA 연구소 강화 시에만 연구를 예약할 수 있어요.');
  const current = ledger(park.researchReservation);
  if (current.booking) throw new BadRequestException('이미 예약한 연구가 있어요.');
  // The upgrade is already charged, inside the same locked transaction.
  const selected = options(world, lab.level, constructionEnds, zero).find(
    ({ option }) => option.technologyId === request.technologyId && option.level === request.level,
  );
  if (!selected) throw new BadRequestException('이번 강화로 열리는 다음 연구 단계를 선택하세요.');
  const { technology, quote, option, projected } = selected;
  if (quote.unavailableReason) throw new BadRequestException(quote.unavailableReason);
  const { costs } = quote;
  const produced = { wood: 0, stone: 0, metal: 0 };
  const materials: Partial<typeof produced> = {};
  for (const material of RESEARCH_MATERIALS) {
    if (!costs[material]) continue;
    materials[material] = costs[material];
    const row = park.resourceInventory.find((r) => r.material === material);
    produced[material] = Math.min(row?.produced ?? 0, costs[material]);
  }
  await resources.consumeMaterials(tx, park.id, materials);
  const id = randomUUID();
  if (costs.gold)
    await resources.spendGold(
      tx,
      park.userId,
      costs.gold,
      '연구 예약 · ' + technology.name,
      'reserve-study:' + id,
    );
  await save(tx, park.id, {
    ...current,
    booking: {
      buildingId: lab.id,
      order: {
        id,
        technologyId: technology.id,
        level: quote.level,
        name: technology.name,
        costs,
        startsAt: option.startsAt,
        completesAt: option.completesAt,
      },
      produced,
      evidence: researchEvidence(technology, quote, projected),
    },
  });
}

// Called with the park row locked, before simulating revenue, research effects or XP.
// Backdating the job preserves the same event boundaries after an offline interval.
export async function settleResearchReservation(
  tx: Tx,
  park: ParkAccount,
  userId: string,
  end: number,
) {
  const { booking, refund } = ledger(park.researchReservation);
  if (!booking || Date.parse(booking.order.startsAt) > end) return;
  const { technologyId, level, startsAt, completesAt } = booking.order;
  const job = await startPaidResearch(
    tx,
    park,
    userId,
    {
      technologyId,
      level,
      startedAt: new Date(startsAt),
      completesAt: new Date(completesAt),
    },
    booking.evidence,
  );
  await save(tx, park.id, refund ? { refund } : {});
  return job;
}

export async function expediteReservedResearch(
  tx: Tx,
  park: ParkAccount,
  userId: string,
  buildingId: string,
  now: Date,
) {
  const state = ledger(park.researchReservation);
  if (!state.booking || state.booking.buildingId !== buildingId) return;
  const { order } = state.booking;
  const pending = await tx.parkTechnologyResearch.findMany({
    where: { parkId: park.id, completesAt: { gt: now } },
    select: { technologyId: true, completesAt: true },
  });
  const start = Math.max(
    now.getTime(),
    ...pending
      .filter((j) => TECHNOLOGY_CATALOG.some((t) => t.id === j.technologyId))
      .map((j) => j.completesAt.getTime()),
  );
  const duration = Date.parse(order.completesAt) - Date.parse(order.startsAt);
  order.startsAt = new Date(start).toISOString();
  order.completesAt = new Date(start + duration).toISOString();
  if (start > now.getTime()) await save(tx, park.id, state);
  else await settleResearchReservation(tx, park, userId, start);
}

// Return as much as fits under the current limits. Keep both excess quantities
// and locally produced stock provenance for a later claim or another cancellation.
export async function refundResearch(tx: Tx, world: World, reservationId?: string) {
  const { park, context } = world;
  const state = ledger(park.researchReservation);
  if (reservationId !== undefined && reservationId !== state.booking?.order.id) return;
  const refund = state.refund ?? { costs: { ...zero }, produced: { wood: 0, stone: 0, metal: 0 } };
  if (reservationId !== undefined && state.booking) {
    const { booking } = state;
    refund.costs.gold += booking.order.costs.gold;
    for (const material of RESEARCH_MATERIALS) {
      refund.costs[material] += booking.order.costs[material];
      refund.produced[material] += booking.produced[material];
    }
    delete state.booking;
  } else if (!state.refund) return;
  const gold = Math.min(refund.costs.gold, Math.max(0, context.goldCapacity - context.gold));
  if (gold > 0) {
    const { gold: balanceAfter } = await tx.currency.update({
      where: { userId: park.userId },
      data: { gold: { increment: gold } },
    });
    await tx.transaction.create({
      data: {
        userId: park.userId,
        type: 'EARN',
        currencyType: 'gold',
        amount: gold,
        reason: '연구 예약 해제',
        balanceAfter,
      },
    });
    refund.costs.gold -= gold;
  }
  for (const material of RESEARCH_MATERIALS) {
    const amount = Math.min(
      refund.costs[material],
      Math.max(0, context.capacityPerMaterial - context.stock[material]),
    );
    if (!amount) continue;
    const produced = Math.min(amount, refund.produced[material]);
    const key = { parkId: park.id, material, quality: 0 };
    await tx.resourceInventory.upsert({
      where: { parkId_material_quality: key },
      create: { ...key, amount, produced },
      update: { amount: { increment: amount }, produced: { increment: produced } },
    });
    refund.costs[material] -= amount;
    refund.produced[material] -= produced;
  }
  if (Object.values(refund.costs).some((amount) => amount > 0)) state.refund = refund;
  else delete state.refund;
  await save(tx, park.id, state);
}
