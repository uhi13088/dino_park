import { Body, Controller, Get, Param, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import type { ParkHabitatViewingLevel } from '@dino-park/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ParkExhibitViewingService } from './park-exhibit-viewing.service';

class UpgradeExhibitViewingDto {
  @IsIn([1, 2, 3])
  targetLevel!: ParkHabitatViewingLevel;
}

@ApiTags('parks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('parks/me/habitats/:habitatId/viewing')
export class ParkExhibitViewingController {
  constructor(private readonly exhibits: ParkExhibitViewingService) {}

  @Get()
  get(@CurrentUser('id') userId: string, @Param('habitatId') habitatId: string) {
    return this.exhibits.get(userId, habitatId);
  }

  @Put()
  upgrade(
    @CurrentUser('id') userId: string,
    @Param('habitatId') habitatId: string,
    @Body() dto: UpgradeExhibitViewingDto,
  ) {
    return this.exhibits.upgrade(userId, habitatId, dto.targetLevel);
  }
}
