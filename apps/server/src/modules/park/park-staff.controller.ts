import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, Min } from 'class-validator';
import { STAFF_JOBS, type StaffJob } from '@dino-park/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { teamInclude } from '../great-figure/figure-support';
import { admissionResearch } from './park-admission.logic';
import { changeStaff, dismissStaffAdvice } from './park-staff';
import { ParkOperationsService } from './park-operations.service';

class StaffRoleDto {
  @IsIn(STAFF_JOBS) job!: StaffJob;
}
class ChangeStaffDto extends StaffRoleDto {
  @IsInt() @Min(0) targetCount!: number;
  @IsInt() @Min(0) revision!: number;
}

@ApiTags('parks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('parks/me/staff')
export class ParkStaffController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: ParkOperationsService,
  ) {}
  @Post()
  adjust(@CurrentUser('id') userId: string, @Body() request: ChangeStaffDto) {
    return this.perform(userId, request.job, request);
  }
  @Post('advice/dismiss')
  dismiss(@CurrentUser('id') userId: string, @Body() request: StaffRoleDto) {
    return this.perform(userId, request.job);
  }
  private perform(userId: string, job: StaffJob, change?: ChangeStaffDto) {
    return this.prisma.$transaction(async (tx) => {
      const { settledAt } = await this.operations.settleInTransaction(tx, userId, true);
      const park = await tx.park.findUniqueOrThrow({
        where: { userId },
        include: {
          ...teamInclude,
          buildings: true,
          dinosaurs: true,
          technologyResearch: admissionResearch,
        },
      });
      const at = settledAt.getTime();
      if (change) await changeStaff(tx, park, at, job, change.targetCount, change.revision);
      else await dismissStaffAdvice(tx, park, at, job);
      return { ok: true };
    });
  }
}
