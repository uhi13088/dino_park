import { CollectionDto } from '../park/park-collection';
import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { HybridQuoteDto } from '../experimental-hybrid/experimental-hybrid.controller';
import {
  IsUUID,
  Length,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ScoutExpeditionService } from './scout-expedition.service';

class TrainScoutDto {
  @IsString() @IsNotEmpty() @MaxLength(96) scoutId!: string;
  @IsInt() @Min(2) @Max(3) targetLevel!: number;
}

class ScoutDiscoveryDto {
  @IsString() @IsNotEmpty() @MaxLength(96) scoutId!: string;
  @IsString() @IsNotEmpty() @MaxLength(120) spotId!: string;
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  focusSpeciesId?: string;
}

class DispatchScoutDto extends ScoutDiscoveryDto {
  @IsString() @IsNotEmpty() @MaxLength(120) missionId!: string;
}

class ReserveScoutDto extends DispatchScoutDto {
  @IsString() @IsNotEmpty() @MaxLength(96) afterAssignmentId!: string;
}

class ConditionalScoutDto {
  @IsString() @Length(1, 96) zone!: string;
  @IsString() @Length(1, 96) after!: string;
  @IsString() @Length(1, 120) target!: string;
  @IsString() @Length(1, 240) found!: string;
  @IsString() @Length(1, 240) missed!: string;
  @IsInt() @Min(0) gold!: number;
  @IsInt() @Min(0) fuel!: number;
}

class SurveyDto extends HybridQuoteDto {
  @IsString() @IsNotEmpty() @MaxLength(96) scoutId!: string;
}
class StartSurveyDto extends SurveyDto {
  @IsUUID('4') requestId!: string;
  @IsString() @Length(64, 64) signature!: string;
}
class HireScoutDto {
  @IsInt() @Min(1) @Max(4) slot!: number;
}

@UseGuards(JwtAuthGuard)
@Controller('explorations/scouts')
export class ScoutExpeditionController {
  constructor(private readonly service: ScoutExpeditionService) {}

  @Post('collect') collect(@CurrentUser('id') userId: string, @Body() input: CollectionDto) {
    return this.service.collect(userId, input);
  }
  @Get() getState(@CurrentUser('id') userId: string) {
    return this.service.getState(userId);
  }

  @Post('survey/estimate')
  estimate(@CurrentUser('id') userId: string, @Body() { scoutId, ...selection }: SurveyDto) {
    return this.service.estimate(userId, scoutId, selection);
  }
  @Post('survey/start')
  start(
    @CurrentUser('id') userId: string,
    @Body() { scoutId, requestId, signature, ...selection }: StartSurveyDto,
  ) {
    return this.service.startSurvey(userId, scoutId, selection, requestId, signature);
  }
  @Post('survey/:id/cancel')
  cancel(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.service.cancelSurvey(userId, id);
  }
  @Post('survey/:id/claim')
  receive(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.service.receiveSurvey(userId, id);
  }

  @Post('hire') hire(@CurrentUser('id') userId: string, @Body() dto: HireScoutDto) {
    return this.service.hire(userId, dto.slot);
  }

  @Post('train') train(@CurrentUser('id') userId: string, @Body() dto: TrainScoutDto) {
    return this.service.train(userId, dto);
  }

  @Post('discovery/estimate')
  discoveryEstimate(@CurrentUser('id') userId: string, @Body() dto: ScoutDiscoveryDto) {
    return this.service.estimateDiscovery(userId, dto);
  }

  @Post('dispatch') dispatch(@CurrentUser('id') userId: string, @Body() dto: DispatchScoutDto) {
    return this.service.dispatch(userId, dto);
  }

  @Post('reserve') reserve(@CurrentUser('id') userId: string, @Body() dto: ReserveScoutDto) {
    return this.service.reserve(userId, dto);
  }

  @Post('conditional')
  conditional(@CurrentUser('id') userId: string, @Body() dto: ConditionalScoutDto) {
    return this.service.conditional(userId, dto);
  }

  @Post('reports/:id/claim') claim(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.service.claim(userId, id);
  }
}
