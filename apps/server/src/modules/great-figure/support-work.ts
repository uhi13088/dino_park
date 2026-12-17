import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { profileAt, accepts, XP_STEPS, type Support } from './figure-support';
type Tx = Prisma.TransactionClient;

// All calls run in the operation's transaction with its park row locked.
// A single, bounded progress row per milestone prevents awarding it again.
export async function earnSupport(
  tx: Tx,
  userId: string,
  figureId: string | undefined,
  xp: number,
) {
  if (!figureId || xp <= 0) return;
  const where = { userId_figureId: { userId, figureId } };
  const member = await tx.userGreatFigure.findUnique({ where });
  if (!member || member.level >= 10) return;
  let exp = member.exp;
  // A settlement may contain several completed shifts. Cross the level-5 boundary
  // in order so a long session and many shorter sessions earn identical XP.
  const jobs = xp === 10 ? 1 : Math.floor(xp / 20);
  let remaining = jobs;
  for (const milestone of [1, 5]) {
    if (!remaining || (milestone === 1 && exp >= XP_STEPS[4])) continue;
    const required = milestone;
    const key = 'support:goal:' + figureId + ':' + milestone;
    const count = await tx.greatFigureActivity.count({ where: { userId, key } });
    if (milestone === 5 && exp < XP_STEPS[4]) {
      const steps = Math.min(remaining, Math.ceil((XP_STEPS[4] - exp) / 20));
      exp += steps * (xp === 10 ? 10 : 20);
      remaining -= steps;
    }
    const n = Math.min(required - count, remaining);
    if (n <= 0) continue;
    await tx.greatFigureActivity.createMany({
      data: Array.from({ length: n }, (_, i) => ({
        userId,
        key,
        subjectId: String(count + i + 1),
      })),
    });
    exp += n * (xp === 10 ? 10 : 20);
    remaining -= n;
    if (count + n === required) exp += 100;
  }
  exp += remaining * (xp === 10 ? 10 : 20);
  exp = Math.min(exp, XP_STEPS[9]);
  await tx.userGreatFigure.update({
    where,
    data: { exp, level: XP_STEPS.filter((t) => t <= exp).length },
  });
}

// The job and its supporter are captured before any later reassignment or training.
// Only non-cancellable work is clock-settled. Claimable work uses its actual outcome.
const dueKey = 'support:due';
const claimKey = 'support:claim:';
export async function scheduleSupport(
  tx: Tx,
  userId: string,
  b: Pick<Support, 'figureId'>,
  job: string,
  ready?: Date,
) {
  if (!b.figureId) return;
  await tx.greatFigureActivity.create({
    data: {
      userId,
      key: ready ? dueKey : claimKey + job,
      subjectId: ready ? b.figureId + '|' + job : b.figureId,
      recordedAt: ready ?? new Date(),
    },
  });
}
export async function resolveSupport(tx: Tx, userId: string, job: string, success: boolean) {
  const key = claimKey + job;
  const pending = await tx.greatFigureActivity?.findFirst?.({ where: { userId, key } });
  if (!pending) return;
  const paid = await tx.greatFigureActivity.deleteMany({ where: { userId, key } });
  if (success && paid.count) await earnSupport(tx, userId, pending.subjectId, 20);
}
export async function settleSupport(tx: Tx, userId: string, at: Date) {
  const where = { userId, key: dueKey, recordedAt: { lte: at } };
  const pending = await tx.greatFigureActivity.findMany({
    where,
    orderBy: [{ recordedAt: 'asc' }, { subjectId: 'asc' }],
  });
  if (!pending.length) return;
  await tx.greatFigureActivity.deleteMany({ where });
  for (const row of pending) await earnSupport(tx, userId, row.subjectId.split('|')[0], 20);
}

export async function changeSupport(
  tx: Tx,
  userId: string,
  input: { figureId?: string; buildingId?: string },
  assign: boolean,
) {
  if ((assign && !input.figureId) || (!input.figureId && !input.buildingId))
    throw new BadRequestException('위인과 시설을 확인해 주세요.');
  const figure = await tx.userGreatFigure.findFirst({
    where: {
      userId,
      ...(input.figureId
        ? { OR: [{ id: input.figureId }, { figureId: input.figureId }] }
        : { assignedBuildingId: input.buildingId }),
    },
  });
  if (!figure) throw new NotFoundException('해당 위인을 찾지 못했어요.');
  const buildingId = assign ? input.buildingId : figure.assignedBuildingId;
  if (!buildingId) throw new BadRequestException('배정할 시설을 확인해 주세요.');
  const building = await tx.building.findFirst({ where: { id: buildingId, park: { userId } } });
  if (!building && assign) throw new NotFoundException('시설을 찾지 못했어요.');
  if (!building) {
    // A removed facility may survive on an old profile. Clear only that profile.
    await tx.userGreatFigure.update({
      where: { id: figure.id },
      data: { assignedBuildingId: null },
    });
    return { ...figure, assignedBuildingId: null, message: '배정을 해제했어요.' };
  }
  if (assign) {
    if (!accepts(figure.figureId, building.typeId) || building.status !== 'ACTIVE')
      throw new BadRequestException('이 위인이 지원할 수 있는 완공된 시설을 선택하세요.');
    if (profileAt(figure).key === 'stress' && !building.habitatEnrichment)
      throw new BadRequestException('초원 안에 나무·바위·연못을 먼저 배치해 주세요.');
    if (figure.assignedBuildingId && figure.assignedBuildingId !== building.id)
      throw new BadRequestException('기존 시설에서 먼저 해제하세요.');
    if (
      building.assignedGreatFigureId &&
      ![figure.id, figure.figureId].includes(building.assignedGreatFigureId)
    )
      throw new BadRequestException('이미 다른 위인이 배정되어 있어요.');
    if (
      await tx.userGreatFigure.findFirst({
        where: { userId, assignedBuildingId: building.id, id: { not: figure.id } },
      })
    )
      throw new BadRequestException('이미 다른 위인이 배정되어 있어요.');
  } else if (
    await tx.greatFigureActivity.findFirst({
      where: {
        userId,
        OR: [
          { key: dueKey, subjectId: { startsWith: figure.figureId + '|' } },
          { key: { startsWith: claimKey }, subjectId: figure.figureId },
        ],
      },
    })
  ) {
    throw new BadRequestException('지원 중인 작업을 마치고 결과를 받은 뒤 해제하세요.');
  }
  const updated = await tx.userGreatFigure.update({
    where: { id: figure.id },
    data: { assignedBuildingId: assign ? building.id : null },
  });
  if (
    assign ||
    !building.assignedGreatFigureId ||
    [figure.figureId, figure.id].includes(building.assignedGreatFigureId)
  )
    await tx.building.update({
      where: { id: building.id },
      data: { assignedGreatFigureId: assign ? figure.id : null },
    });
  return { ...updated, message: assign ? '시설에 위인을 배정했어요.' : '배정을 해제했어요.' };
}
