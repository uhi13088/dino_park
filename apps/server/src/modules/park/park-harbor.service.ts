import { BadRequestException, Injectable } from '@nestjs/common';
import type { ParkHarborUpgradeLevel } from '@dino-park/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { ResourcesService } from '../resources/resources.service';
import { harborRecord } from './park-harbor.logic';
import { ParkOperationsService } from './park-operations.service';
import { assertNormalParkOperation } from './park-recovery.state';

@Injectable()
export class ParkHarborService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
    private readonly resources: ResourcesService,
  ) {}

  upgrade(userId: string, targetLevel: ParkHarborUpgradeLevel) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt, recoveryOpening } = await this.operations.settleInTransaction(
        tx,
        userId,
        true,
      );
      const current = await this.operations.readOperationsInTransaction(tx, userId);
      const { harbor } = current;
      const next = harbor.upgrade;
      if (targetLevel <= harbor.level || (next?.targetLevel === targetLevel && next.completesAt))
        return current;
      assertNormalParkOperation({ recoveryOpening });
      if (targetLevel !== next?.targetLevel)
        throw new BadRequestException('직전 선착장 강화를 먼저 완료해주세요.');
      if (next.unavailableReason) throw new BadRequestException(next.unavailableReason);
      const { id: parkId, harborService } = await tx.park.findUniqueOrThrow({
        where: { userId },
        select: { id: true, harborService: true },
      });

      const { gold, ...materials } = next.costs;
      await this.resources.spendGold(tx, userId, gold, '초승달 만 선착장 강화');
      await this.resources.consumeMaterials(tx, parkId, materials);
      await tx.park.update({
        where: { id: parkId },
        data: {
          harborService: {
            ...harborRecord(harborService),
            targetLevel,
            completesAt: settledAt.getTime() + next.durationSeconds * 1000,
          },
        },
      });
      return this.operations.readOperationsInTransaction(tx, userId);
    });
  }
}
