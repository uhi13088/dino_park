import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsObject,
  IsString,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  MaterialQuality,
  Rarity,
  REPEAT_SYNTHESIS_FOCI,
  type HybridGuidance,
  type PolicyLabPlan,
  type PolicyLabReserve,
} from '@dino-park/shared';

class GuidanceDto implements HybridGuidance {
  @IsIn(['water', 'land', 'flight']) environment!: HybridGuidance['environment'];
  @IsIn([MaterialQuality.MIDDLE, MaterialQuality.HIGH]) quality!: HybridGuidance['quality'];
}

export class LabPlanDto implements PolicyLabPlan {
  @IsIn([Rarity.EPIC, Rarity.LEGENDARY]) tier!: PolicyLabPlan['tier'];
  @IsIn([...REPEAT_SYNTHESIS_FOCI]) focus!: PolicyLabPlan['focus'];
  @ValidateIf((_, v) => v !== undefined) @IsBoolean() stabilizer?: boolean;
  @ValidateIf((_, v) => v !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => GuidanceDto)
  guidance?: GuidanceDto;
}

export class LabReserveDto extends LabPlanDto implements PolicyLabReserve {
  @IsArray()
  @ArrayUnique()
  @ArrayMinSize(2)
  @ArrayMaxSize(2)
  @IsString({ each: true })
  @MaxLength(140, { each: true })
  speciesIds!: [string, string];
}
