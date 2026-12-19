import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { cancelLegacyBooking } from './park-duty';
import { assertNormalParkOperation } from './park-recovery.state';
import { IsBoolean, IsOptional, IsInt, IsString, Min } from 'class-validator';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { admissionResearch, admissionSnapshot } from './park-admission.logic';
import { ParkIceCreamSettlement } from './park-ice-cream.logic';
import { ParkOperationsService } from './park-operations.service';

class AssignCleanerDto {
  @IsOptional()
  @IsBoolean()
  employed?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  targetCount?: number;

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
  ) {}

  @Post('cleaner')
  cancelBooking(@CurrentUser('id') userId: string, @Body() request: AssignCleanerDto) {
    if (request.employed !== false || request.targetCount !== undefined)
      throw new BadRequestException('운영의 직원 관리에서 미화원 수를 조절해주세요.');
    return this.assign(userId, request, true);
  }

  assign(
    userId: string,
    { buildingId, revision, employed, targetCount }: AssignCleanerDto,
    cancellationOnly = false,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt, recoveryOpening } = await this.operations.settleInTransaction(
        tx,
        userId,
        true,
      );
      const park = await tx.park.findUniqueOrThrow({
        where: { userId },
        include: { buildings: true, dinosaurs: true, technologyResearch: admissionResearch },
      });
      const at = settledAt.getTime();
      const { stallRoute, iceCream } = admissionSnapshot(park, at);
      if (!stallRoute || !iceCream || iceCream.buildingId !== buildingId)
        throw new BadRequestException('전시로 이어지는 관람길에 아이스크림 가게를 연결해주세요.');
      const plan = iceCream.cleaner.staffing;
      if (!plan) throw new ConflictException('미화원 인원을 다시 확인해주세요.');
      const { count } = plan;
      if (cancellationOnly && count)
        throw new BadRequestException('운영의 직원 관리에서 미화원 수를 조절해주세요.');
      const next = targetCount === undefined ? Number(employed ?? true) : targetCount;
      if (
        !Number.isSafeInteger(next) ||
        next < 0 ||
        (employed !== undefined && (typeof employed !== 'boolean' || targetCount !== undefined))
      )
        throw new BadRequestException('미화원 인원을 확인해주세요.');
      // Old clients send only a boolean. A repeated hire is idempotent but a
      // boolean dismissal must never remove a whole team.
      if (targetCount === undefined && next === 1 && count) return iceCream;
      if (revision !== iceCream.cleaner.revision)
        throw new ConflictException('미화원 근무 상태가 바뀌었어요. 다시 확인해주세요.');
      const cancelOnly = targetCount === undefined && !count && !next;
      if (!cancelOnly && Math.abs(next - count) !== 1)
        throw new BadRequestException('미화원은 한 명씩 조절할 수 있어요.');
      if (next > count) {
        assertNormalParkOperation({ recoveryOpening });
        if (!iceCream.connected)
          throw new BadRequestException('전시로 이어지는 관람길에 아이스크림 가게를 연결해주세요.');
        if (!plan.addEffect)
          throw new BadRequestException('지금 인원으로 가게 주변을 충분히 청소할 수 있어요.');
      }
      await cancelLegacyBooking(tx, userId, buildingId);
      if (cancelOnly) return iceCream;
      const settlement = new ParkIceCreamSettlement(park.iceCreamService);
      settlement.setCount(buildingId, at, next);
      await tx.park.update({
        where: { id: park.id },
        data: { iceCreamService: settlement.update() as unknown as Prisma.InputJsonValue },
      });
      return settlement.summary(stallRoute, at, park);
    });
  }
}
