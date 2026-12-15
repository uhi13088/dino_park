import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { monday } from './park-projects';
import { levelEntryId } from './late-guide-progress';

export class CollectionDto {
  @IsUUID() requestId!: string;
  @IsArray()
  @ArrayUnique()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(130, { each: true })
  ids!: string[];
}
type Tx = Prisma.TransactionClient;
export type Collected = { received: string[]; held: string[]; items?: string[] };
export async function collectOnce(
  tx: Tx,
  userId: string,
  parkId: string,
  kind: string,
  input: CollectionDto,
  perform: () => Promise<Collected>,
) {
  const flagId = 'park-routine:' + parkId + ':' + kind + ':' + input.requestId;
  const previous = await tx.storyFlag.findUnique({ where: { userId_flagId: { userId, flagId } } });
  const signature = JSON.stringify(input.ids);
  if (previous) {
    const saved = previous.value as { signature: string; result: Collected };
    if (saved.signature !== signature)
      throw new BadRequestException('수령 목록을 다시 확인해주세요.');
    return saved.result;
  }
  const result = await perform();
  await tx.storyFlag.create({ data: { userId, flagId, value: { signature, result } } });
  return result;
}
export async function collectionBoundary(tx: Tx, park: { id: string; level: number }, now: Date) {
  const entry = await tx.parkGrowthClaim.findFirst({
    where: { parkId: park.id, goalId: levelEntryId(park.level) },
    select: { claimedAt: true },
  });
  return Math.max(monday(now.getTime()), entry?.claimedAt.getTime() ?? 0);
}
