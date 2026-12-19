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

// A paid follow-up starts on this facility's own completion, never on an unrelated builder release.
export function miraFollowup(queue: Prisma.JsonValue | undefined) {
  if (!queue || typeof queue !== 'object' || Array.isArray(queue)) return null;
  const { chainLevel, durationSeconds } = queue;
  const job = pendingMiraConstruction(queue, -Infinity);
  if (
    !job ||
    typeof chainLevel !== 'number' ||
    !Number.isSafeInteger(chainLevel) ||
    chainLevel < 2 ||
    typeof durationSeconds !== 'number' ||
    !Number.isSafeInteger(durationSeconds) ||
    durationSeconds < 1
  )
    return null;
  return { ...job, chainLevel, durationSeconds };
}

export async function beginMiraFollowup(
  tx: Prisma.TransactionClient,
  parkId: string,
  chain: NonNullable<ReturnType<typeof miraFollowup>>,
  at: Date,
) {
  const result = await tx.building.updateMany({
    where: { parkId, id: chain.buildingId, level: chain.chainLevel - 1, status: 'ACTIVE' },
    data: {
      status: 'UPGRADING',
      level: chain.chainLevel,
      completesAt: new Date(at.getTime() + chain.durationSeconds * 1000),
    },
  });
  if (!result.count) throw new BadRequestException('예약한 시설의 완공 상태를 확인해주세요.');
  await tx.park.update({ where: { id: parkId }, data: { miraConstructionQueue: Prisma.DbNull } });
}

export function miraConstructionStartsAt(
  queue: Prisma.JsonValue | undefined,
  buildingId: string,
  now = Date.now(),
) {
  if (miraFollowup(queue)) return null;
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
  followup?: { chainLevel: number; durationSeconds: number },
) {
  if (startsAt <= now) return null;
  const queue = { buildingId, startsAt: startsAt.toISOString(), ...followup };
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
  const chain = miraFollowup(park.miraConstructionQueue);
  if (chain) {
    if (chain.buildingId === releasedBuilding.id) await beginMiraFollowup(tx, park.id, chain, now);
    return;
  }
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
