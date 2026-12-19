import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { StaffPlan } from '@dino-park/shared';
import { activeAt, contains, type AdmissionWorld } from './park-admission.logic';
import { cancelLegacyBooking } from './park-duty';
import {
  KEEPER_SHIFT,
  emptyHabitatEnrichment,
  keeperEndsAt,
  readHabitatEnrichment,
  type HabitatEnrichmentState,
} from './park-habitat-enrichment.logic';
import { KEEPER_CAPACITY, keeperCount, keeperWorkload } from './park-keeper-staff';

// Existing contracts remain the single source of pay and clock information.
// Their storage building is internal: each round is dispatched park-wide.
function contracts(world: AdmissionWorld, at: number) {
  return world.buildings
    .filter((home) => home.typeId === 'habitat-grassland' && home.createdAt.getTime() <= at)
    .map((home) => {
      const state = readHabitatEnrichment(home) ?? emptyHabitatEnrichment();
      const { keeper } = state;
      const count = keeperCount(keeper);
      const end = keeper?.employed ? keeper.prepaidUntil : keeperEndsAt(state);
      return {
        home,
        state,
        count,
        active: activeAt(home, at),
        paid: end && end > at ? end : 0,
      };
    })
    .sort((a, b) => a.home.id.localeCompare(b.home.id));
}

export function globalKeeperPlan(world: AdmissionWorld, at: number) {
  const roster = contracts(world, at);
  const count = roster.reduce((sum, item) => sum + item.count, 0);
  const revision = roster.reduce((sum, item) => sum + item.state.revision, 0);
  const prepaidCount = roster.filter((item) => item.paid && item.count).length;
  const homes = roster.filter((item) => item.active);
  const residents = world.dinosaurs.filter(
    (d) =>
      d.isInPark &&
      !d.isRelief &&
      d.createdAt.getTime() <= at &&
      homes.some(({ home }) => contains(home, { x: d.positionX, y: d.positionY })),
  );
  const work = residents.reduce((sum, d) => sum + keeperWorkload(d), 0);
  const recommended = Math.ceil(work / KEEPER_CAPACITY);
  const capacity = count * KEEPER_CAPACITY;
  const shortage = work - capacity;
  const available = homes.some((item) => !item.paid || !item.count);
  const need = shortage > 0 && available;
  const extra = count > recommended;
  const reason = !work
    ? count
      ? '초원에 돌볼 공룡이 없어요.'
      : '초원에 공룡을 전시하면 사육사를 고용할 수 있어요.'
    : shortage > 0 && !available
      ? '선결제 근무가 끝나면 인원을 더 늘릴 수 있어요.'
      : `전체 초원에 공룡 ${residents.length}마리가 있어요. 체급을 고려하면 중형 ${work}마리 분량이에요.` +
        (extra ? ` 지금은 사육사 ${recommended}명이면 충분해요.` : '');
  const preview = (next: number) => {
    if (!work) return '돌봄에 영향이 없어요.';
    if (!next) return '이제 직접 먹이를 줘야 해요.';
    const remaining = work - next * KEEPER_CAPACITY;
    return remaining <= 0
      ? `사료가 충분하면 ${KEEPER_SHIFT.hours}시간마다 ${residents.length}마리 모두 돌볼 수 있어요.`
      : `중형 ${next * KEEPER_CAPACITY}마리 분량까지 돌보고 ${remaining}마리 분량은 직접 챙겨야 해요.`;
  };
  const addDeferred = homes.some((item) => item.paid && !item.count);
  const staging = addDeferred || prepaidCount > 0;
  const after = staging ? '선결제 근무가 끝나면 ' : '';
  const staffing: StaffPlan = {
    count,
    recommended: !available && count ? Math.min(recommended, count) : recommended,
    reason,
    currentEffect: count
      ? `모든 초원에서 허기가 높은 공룡부터 ${KEEPER_SHIFT.hours}시간에 중형 ${capacity}마리 분량을 돌봐요.`
      : `사육사 한 명은 전체 초원을 돌며 한 번에 중형 ${KEEPER_CAPACITY}마리 분량을 돌봐요.`,
    addEffect: need ? after + preview(count + 1) : null,
    removeEffect: count ? after + preview(count - 1) : null,
    priority: need ? (staging ? 20 : 55 + Math.min(40, 5 * shortage)) : extra ? 35 : 0,
  };
  return { staffing, prepaidCount, revision, addDeferred };
}

export async function resizeKeepers(
  tx: Prisma.TransactionClient,
  world: AdmissionWorld & { userId?: string },
  at: number,
  targetCount: number,
) {
  const { staffing } = globalKeeperPlan(world, at);
  const delta = targetCount - staffing.count;
  if (Math.abs(delta) !== 1 || (delta > 0 ? !staffing.addEffect : !staffing.removeEffect))
    throw new BadRequestException('사육사는 현재 수요 안에서 한 명씩 조절할 수 있어요.');
  const roster = contracts(world, at);
  const item =
    delta > 0
      ? (roster.find((s) => s.active && s.paid && !s.count) ??
        roster.find((s) => s.active && !s.paid && s.count) ??
        roster.find((s) => s.active && !s.paid))
      : (roster.find((s) => !s.paid && s.count) ?? roster.find((s) => s.count));
  if (!item) throw new BadRequestException('초원과 근무 상태를 확인해주세요.');
  const { home, state, count, paid } = item;
  const old = state.keeper;
  const next = count + delta;
  const saved: HabitatEnrichmentState = {
    ...state,
    revision: state.revision + 1,
    completedShiftAt:
      state.completedShiftAt ??
      (state.lastReport ? Date.parse(state.lastReport.completedAt) || at : 0),
  };
  if (old && paid) {
    if (world.userId) await cancelLegacyBooking(tx, world.userId, home.id);
    saved.keeper = {
      ...old,
      employed: next > 0,
      count: next,
      prepaidUntil: paid,
      ...(next > 0 && { hiredAt: at, allowance: 0, usesSharedFeed: true }),
    };
  } else if (old?.employed && next > 0) {
    saved.keeper = { ...old, count: next };
  } else {
    if (
      old?.report &&
      (!saved.lastReport || saved.lastReport.completedAt <= old.report.completedAt)
    )
      saved.lastReport = old.report;
    const end = keeperEndsAt(state);
    if (end && end <= at) saved.completedShiftAt = end;
    if (next)
      saved.keeper = {
        startedAt: at,
        hiredAt: at,
        count: next,
        employed: true,
        usesSharedFeed: true,
        allowance: 0,
      };
    else delete saved.keeper;
  }
  await tx.building.update({
    where: { id: home.id },
    data: { habitatEnrichment: saved as unknown as Prisma.InputJsonValue },
  });
  home.habitatEnrichment = saved as unknown as Prisma.JsonValue;
}
