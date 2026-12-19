import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsUUID, Min, ValidateIf } from 'class-validator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ParkSafariService } from './park-safari.service';
import type { TripAction } from './policy-build-tour';

class SafariTourRequest implements TripAction {
  @IsInt() @Min(0) revision!: number;
  @IsIn(['depart', 'return', 'finish']) stage!: TripAction['stage'];
  @ValidateIf((request: TripAction) => request.stage !== 'depart') @IsUUID() id?: string;
}
@ApiTags('parks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('parks/me/safari')
export class SafariTourController {
  constructor(private readonly safari: ParkSafariService) {}
  @Post('tour')
  record(@CurrentUser('id') userId: string, @Body() request: SafariTourRequest) {
    return this.safari.track(userId, request);
  }
}
