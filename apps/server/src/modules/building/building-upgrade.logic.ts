import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { getViewingPlatformUpgrade } from '@dino-park/game-data';
import { pendingHarborCompletion } from '../park/park-harbor.logic';

type ParkBuilderProjects = {
  buildings: readonly { status: string }[];
  harborService?: unknown;
};

export async function hasClaimedFirstHero(tx: Prisma.TransactionClient, parkId: string) {
  const claim = await tx.firstSynthesisJob.findUnique({
    where: { parkId },
    select: { claimedAt: true },
  });
  return Boolean(claim?.claimedAt);
}

export function isBuilderBusy(building: { status: string }) {
  return building.status === 'CONSTRUCTING' || building.status === 'UPGRADING';
}

export function busyParkBuilderCount(park: ParkBuilderProjects, at: number) {
  return (
    park.buildings.filter(isBuilderBusy).length +
    Number(pendingHarborCompletion(park.harborService, at) !== null)
  );
}

export async function parkBuilderBlock(
  tx: Prisma.TransactionClient,
  park: ParkBuilderProjects & { id: string },
  at: number,
  claimedFirstHero?: boolean,
) {
  const busy = busyParkBuilderCount(park, at);
  if (!busy) return null;
  const earnedSecondSlot =
    busy === 1 && (claimedFirstHero ?? (await hasClaimedFirstHero(tx, park.id)));
  return earnedSecondSlot ? null : '진행 중인 공사를 먼저 마쳐주세요.';
}

export async function assertParkBuilderSlot(
  tx: Prisma.TransactionClient,
  park: ParkBuilderProjects & { id: string },
  at: number,
  claimedFirstHero?: boolean,
) {
  const block = await parkBuilderBlock(tx, park, at, claimedFirstHero);
  if (block) throw new BadRequestException(block);
}

export function getViewingPlatformProgressBlock(
  parkLevel: number,
  claimedFirstHero: boolean,
  upgrade: NonNullable<ReturnType<typeof getViewingPlatformUpgrade>>,
) {
  if (parkLevel < upgrade.requiredLevel)
    return `관람대 확장은 파크 Lv.${upgrade.requiredLevel}부터 가능해요.`;
  if (upgrade.materials.metal && !claimedFirstHero)
    return '첫 스테고케라톱스를 수령하면 금속 구매와 관람대 확장이 열려요.';
  return null;
}
