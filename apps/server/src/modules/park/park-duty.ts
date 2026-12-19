import { shiftGold } from './park-leader-effects';
import type { Prisma } from '@prisma/client';
import { BadRequestException } from '@nestjs/common';
import { IsString, IsInt, Min, Max, MaxLength, IsBoolean, IsUUID } from 'class-validator';
import { admissionSnapshot, admissionResearch, contains, activeAt } from './park-admission.logic';
import { readHabitatEnrichment, keeperEndsAt, KEEPER_SHIFT } from './park-habitat-enrichment.logic';
import { ParkIceCreamSettlement } from './park-ice-cream.logic';
import { investmentCost, sameCost, type ProtectedCost } from './investment-goals';

type Tx = Prisma.TransactionClient;
export class DutyRequest {
  @IsString() @MaxLength(128) buildingId!: string;
  @IsString() @MaxLength(320) goal!: string;
  @IsInt() @Min(0) @Max(100000000) floor!: number;
  @IsInt() @Min(0) @Max(20000) allowance!: number;
  @IsInt() @Min(0) due!: number;
  @IsBoolean() cancel!: boolean;
  @IsUUID() requestId!: string;
  @IsString() @MaxLength(64) revision!: string;
}
type Duty = {
  id: string;
  office: string;
  due: number;
  cost: number;
  allowance: number;
  goal: ProtectedCost;
  requested: number;
  status: 'pending' | 'started' | 'stopped';
  message: string;
  revision: string;
};
const flagId = 'park-duty:v1';
export async function duties(tx: Tx, userId: string) {
  const saved = await tx.storyFlag?.findUnique?.({ where: { userId_flagId: { userId, flagId } } });
  const orders = (Array.isArray(saved?.value) ? saved.value : []) as Duty[];
  // The old quote is unpaid until the shift starts. Reprice it for the booking
  // panel, protected budget and settlement together. Never rewrite paid history.
  const pending = orders.filter(
    (row) =>
      row?.status === 'pending' &&
      row.office === '사육사' &&
      [1800, 1620, 800, 720].includes(row.cost),
  );
  if (!pending.length) return orders;
  const park = await tx.park.findUniqueOrThrow({
    where: { userId },
    select: { level: true, leaderId: true },
  });
  const cost = shiftGold(park, 'keeper', KEEPER_SHIFT.gold);
  return orders.map((row) => (pending.includes(row) ? { ...row, cost } : row));
}
export async function saveDuties(tx: Tx, userId: string, orders: Duty[]) {
  const value = orders as unknown as Prisma.InputJsonValue;
  await tx.storyFlag.upsert({
    where: { userId_flagId: { userId, flagId } },
    create: { userId, flagId, value },
    update: { value },
  });
}
// Prepaid work finishes once. A permanent hire supersedes only the unpaid reservation.
export async function cancelLegacyBooking(tx: Tx, userId: string, id: string) {
  const orders = await duties(tx, userId);
  const pending = orders.find((r) => r.id === id && r.status === 'pending');
  if (!pending) return;
  pending.status = 'stopped';
  pending.message = '이전 근무 예약 취소';
  await saveDuties(tx, userId, orders);
}
async function workplace(tx: Tx, userId: string, id: string, now: Date) {
  const park = await tx.park.findUniqueOrThrow({
    where: { userId },
    include: { buildings: true, dinosaurs: true, technologyResearch: admissionResearch },
  });
  const building = park.buildings.find((b) => b.id === id);
  if (!building || park.recoveryOpening || !activeAt(building, now.getTime())) return;
  if (building.typeId === 'habitat-grassland') {
    const state = readHabitatEnrichment(building);
    if (
      !state?.keeper ||
      state.keeper.employed ||
      !park.dinosaurs.some(
        (d) => d.isInPark && !d.isRelief && contains(building, { x: d.positionX, y: d.positionY }),
      )
    )
      return;
    return {
      state,
      park,
      office: '사육사',
      due: keeperEndsAt(state)!,
      cost: shiftGold(park, 'keeper', KEEPER_SHIFT.gold),
    };
  }
  const { iceCream } = admissionSnapshot(park, now.getTime());
  if (
    !iceCream?.connected ||
    iceCream.cleaner.employed ||
    iceCream.buildingId !== id ||
    !iceCream.cleaner.revision
  )
    return;
  return {
    park,
    office: '미화원',
    due: new ParkIceCreamSettlement(park.iceCreamService).legacyEnd() ?? 0,
    cost: iceCream.cleaner.gold,
  };
}
export async function requestDuty(tx: Tx, userId: string, input: DutyRequest) {
  const orders = await duties(tx, userId);
  const id = input.buildingId;
  const old = orders.find((row) => row.id === id);
  if (old?.revision === input.requestId) return orders;
  if ((old?.revision ?? '') !== input.revision)
    throw new BadRequestException('예약이 변경됐어요. 다시 확인하세요.');
  if (!input.cancel)
    throw new BadRequestException('근무 예약은 종료됐어요. 운영의 직원 관리에서 고용해주세요.');
  if (old?.status !== 'pending') throw new BadRequestException('이미 정산된 근무예요.');
  old.status = 'stopped';
  old.message = '다음 근무 예약 취소';
  old.revision = input.requestId;
  await saveDuties(tx, userId, orders);
  return orders;
}
export const dutyOrder = (a: Duty, b: Duty) =>
  a.due - b.due || a.requested - b.requested || a.id.localeCompare(b.id);
export async function startDuty(tx: Tx, userId: string, row: Duty, now: Date) {
  if (row.status !== 'pending') return;
  const stop = (reason: string) => {
    row.status = 'stopped';
    row.message = reason;
  };
  const work = await workplace(tx, userId, row.id, now);
  if (
    !work ||
    work.office !== row.office ||
    row.due !== work.due ||
    work.cost !== row.cost ||
    row.due !== now.getTime()
  )
    return stop('구호 중이거나 시설·근무 조건이 바뀌어 중단');
  if (!sameCost(row.goal, await investmentCost(tx, userId, now, row.goal.key)))
    return stop('목표 또는 견적이 바뀌어 중단');
  const debit = await tx.currency.updateMany({
    where: { userId, gold: { gte: row.cost + row.goal.gold } },
    data: { gold: { decrement: row.cost } },
  });
  if (!debit.count) return stop('근무비와 보호할 잔액이 부족해 중단');
  const { gold } = await tx.currency.findUniqueOrThrow({ where: { userId } });
  await tx.transaction.create({
    data: {
      userId,
      type: 'SPEND',
      currencyType: 'gold',
      amount: -row.cost,
      reason: row.office + ' 예약 근무',
      balanceAfter: gold,
    },
  });
  if (work.state) {
    const state = work.state;
    const saved = {
      ...state,
      revision: state.revision + 1,
      lastReport: state.keeper?.report ?? state.lastReport,
      keeper: {
        startedAt: row.due,
        usesSharedFeed: true,
        allowance: row.allowance,
        goal: row.goal,
        priority: row.requested,
      },
    };
    await tx.building.update({
      where: { id: row.id },
      data: { habitatEnrichment: saved as unknown as Prisma.InputJsonValue },
    });
  } else {
    const settlement = new ParkIceCreamSettlement(work.park.iceCreamService);
    settlement.assign(row.id, row.due);
    await tx.park.update({
      where: { id: work.park.id },
      data: { iceCreamService: settlement.update() as unknown as Prisma.InputJsonValue },
    });
  }
  row.status = 'started';
  row.message = row.office + ' 한 교대 시작 · ' + row.cost + '골드 결제';
}
