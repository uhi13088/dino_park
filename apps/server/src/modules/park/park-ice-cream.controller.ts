import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsInt, IsString, Min } from 'class-validator';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ResourcesService } from '../resources/resources.service';
import { admissionResearch, admissionSnapshot } from './park-admission.logic';
import { ICE_CREAM_CLEANER, ParkIceCreamSettlement } from './park-ice-cream.logic';
import { ParkOperationsService } from './park-operations.service';

class AssignCleanerDto {
  @IsString()
  buildingId!: string;

  @IsInt()
  @Min(0)
  revision!: number;
}

@ApiTags('parks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('parks/me/ice-cream')
export class ParkIceCreamController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
    private readonly resources: ResourcesService,
  ) {}

  @Post('cleaner')
  assign(@CurrentUser('id') userId: string, @Body() { buildingId, revision }: AssignCleanerDto) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt } = await this.operations.settleInTransaction(tx, userId, true);
      const park = await tx.park.findUniqueOrThrow({
        where: { userId },
        include: { buildings: true, dinosaurs: true, technologyResearch: admissionResearch },
      });
      const at = settledAt.getTime();
      const { stallRoute, iceCream } = admissionSnapshot(park, at);
      if (!stallRoute || !iceCream || iceCream.buildingId !== buildingId || !iceCream.connected)
        throw new BadRequestException('전시로 이어지는 관람길에 아이스크림 가게를 연결해주세요.');
      if (iceCream.cleaner.activeUntil) return iceCream;
      if (revision !== iceCream.cleaner.revision)
        throw new ConflictException('미화원 근무 상태가 바뀌었어요. 다시 확인해주세요.');
      await this.resources.spendGold(
        tx,
        userId,
        ICE_CREAM_CLEANER.gold,
        '관람길 미화원 12시간 근무',
      );
      const settlement = new ParkIceCreamSettlement(park.iceCreamService);
      settlement.assign(buildingId, at);
      await tx.park.update({
        where: { id: park.id },
        data: { iceCreamService: settlement.update() as unknown as Prisma.InputJsonValue },
      });
      return settlement.summary(stallRoute, at);
    });
  }
}
