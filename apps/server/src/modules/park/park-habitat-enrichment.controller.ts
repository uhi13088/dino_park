import { Body, Controller, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import type { HabitatEnrichmentKind } from '@dino-park/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ParkHabitatEnrichmentService } from './park-habitat-enrichment.service';

class EnrichmentTileDto {
  @IsIn(['tree', 'rock', 'pond'])
  kind!: HabitatEnrichmentKind;

  @IsInt()
  @Min(0)
  x!: number;

  @IsInt()
  @Min(0)
  y!: number;
}

class EnrichmentRevisionDto {
  @IsInt()
  @Min(0)
  revision!: number;
}

class PreviewEnrichmentDto extends EnrichmentRevisionDto {
  @IsArray()
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => EnrichmentTileDto)
  props!: EnrichmentTileDto[];
}

class EnrichmentMaterialsDto {
  @IsInt()
  @Min(0)
  wood!: number;

  @IsInt()
  @Min(0)
  stone!: number;
}

class SaveEnrichmentDto extends PreviewEnrichmentDto {
  @IsInt()
  @Min(0)
  quotedGold!: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => EnrichmentMaterialsDto)
  quotedMaterials?: EnrichmentMaterialsDto;
}

@ApiTags('parks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('parks/me/habitats/:habitatId/enrichment')
export class ParkHabitatEnrichmentController {
  constructor(private readonly enrichment: ParkHabitatEnrichmentService) {}

  @Get()
  get(@CurrentUser('id') userId: string, @Param('habitatId') id: string) {
    return this.enrichment.get(userId, id);
  }

  @Post('preview')
  preview(
    @CurrentUser('id') userId: string,
    @Param('habitatId') id: string,
    @Body() draft: PreviewEnrichmentDto,
  ) {
    return this.enrichment.get(userId, id, draft);
  }

  @Put()
  save(
    @CurrentUser('id') userId: string,
    @Param('habitatId') id: string,
    @Body() draft: SaveEnrichmentDto,
  ) {
    return this.enrichment.save(userId, id, draft);
  }

  @Post('keeper')
  assignKeeper(
    @CurrentUser('id') userId: string,
    @Param('habitatId') id: string,
    @Body() request: EnrichmentRevisionDto,
  ) {
    return this.enrichment.assignKeeper(userId, id, request.revision);
  }
}
