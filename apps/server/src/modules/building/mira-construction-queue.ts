import { BadRequestException } from '@nestjs/common';
import { isMiraBuildingEligible } from '@dino-park/game-data';
import { PARK_LEADER_BENEFITS } from '@dino-park/shared';
import { Prisma, type Building } from '@prisma/client';
import { completionTime } from '../park/park-admission.logic';
import { pendingHarborCompletion } from '../park/park-harbor.logic';
import { assertParkBuilderSlot, hasClaimedFirstHero } from './building-upgrade.logic';

type QueuePark = {
  id: string;
  level: number;
  leaderId: string | null;
  miraConstructionQueue: Prisma.JsonValue;
  harborService?: Prisma.JsonValue;
};
type BuilderJob = Pick<Building, 'id' | 'status' | 'typeId' | 'createdAt' | 'completesAt'>;

export function pendingMiraConstruction(queue: Prisma.JsonValue | undefined, now: number) {
  if (!queue || typeof queue !== 'object' || Array.isArray(queue)) return null;
  const { buildingId, startsAt } = queue;
  if (typeof buildingId !== 'string' || typeof startsAt !== 'string') return null;
  const starts = Date.parse(startsAt);
  return starts > now ? { buildingId, startsAt, starts } : null;
}

export function miraConstructionStartsAt(
  queue: Prisma.JsonValue | undefined,
  buildingId: string,
  now = Date.now(),
) {
  const pending = pendingMiraConstruction(queue, now);
  return pending?.buildingId === buildingId ? pending.startsAt : null;
}

export async function scheduleMiraConstruction(
  tx: Prisma.TransactionClient,
  park: QueuePark & { buildings: BuilderJob[] },
  typeId: string,
  now: Date,
  reserve: boolean | undefined,
  claimedFirstHero?: boolean,
) {
  if (!reserve) {
    await assertParkBuilderSlot(tx, park, now.getTime(), claimedFirstHero);
    return now;
  }
  if (park.leaderId !== 'mira' || park.level < PARK_LEADER_BENEFITS.miraQueueParkLevel)
    throw new BadRequestException('미라의 공사 예약은 파크 Lv.15부터 이용할 수 있어요.');
  if (!isMiraBuildingEligible(typeId))
    throw new BadRequestException('일반 관람·생산 시설의 공사만 예약할 수 있어요.');
  if (pendingMiraConstruction(park.miraConstructionQueue, now.getTime()))
    throw new BadRequestException('예정된 공사가 시작되면 다음 공사를 예약할 수 있어요.');
  const finishes = park.buildings
    .map(completionTime)
    .filter((finish): finish is number => finish !== null && finish > now.getTime());
  const harborFinish = pendingHarborCompletion(park.harborService, now.getTime());
  if (harborFinish !== null) finishes.push(harborFinish);
  if (!finishes.length) return now;
  const capacity = (claimedFirstHero ?? (await hasClaimedFirstHero(tx, park.id))) ? 2 : 1;
  return finishes.length < capacity ? now : new Date(Math.min(...finishes));
}

export async function saveMiraConstruction(
  tx: Prisma.TransactionClient,
  parkId: string,
  buildingId: string,
  now: Date,
  startsAt: Date,
) {
  if (startsAt <= now) return null;
  const queue = { buildingId, startsAt: startsAt.toISOString() };
  await tx.park.update({ where: { id: parkId }, data: { miraConstructionQueue: queue } });
  return queue;
}

/** A cancellation or instant completion frees a builder as soon as it is settled. */
export async function releaseMiraConstruction(
  tx: Prisma.TransactionClient,
  park: Pick<QueuePark, 'id' | 'miraConstructionQueue'>,
  releasedBuilding: BuilderJob,
  now: Date,
) {
  const pending = pendingMiraConstruction(park.miraConstructionQueue, now.getTime());
  if (!pending) return;
  if (pending.buildingId !== releasedBuilding.id) {
    const releasedAt = completionTime(releasedBuilding);
    if (releasedAt === null) return;
    const reserved = await tx.building.findUnique({
      where: { id: pending.buildingId },
      select: { completesAt: true },
    });
    if (reserved?.completesAt) {
      const remainingDelay = pending.starts - now.getTime();
      await tx.building.update({
        where: { id: pending.buildingId },
        data: { completesAt: new Date(reserved.completesAt.getTime() - remainingDelay) },
      });
    }
  }
  await tx.park.update({
    where: { id: park.id },
    data: { miraConstructionQueue: Prisma.DbNull },
  });
}
