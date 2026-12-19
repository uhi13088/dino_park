import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsObject, ValidateNested } from 'class-validator';
import { LabPlanDto, LabReserveDto } from './policy-care-plans.dto';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import type { PolicyChange } from '@dino-park/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ParkPolicyService } from './park-policy.service';

const IfSet = () => ValidateIf((_, v) => v !== undefined);
class ChangeDto implements PolicyChange {
  @IfSet() @IsObject() @ValidateNested() @Type(() => LabPlanDto) labPlan?: LabPlanDto;
  @IfSet() @IsObject() @ValidateNested() @Type(() => LabReserveDto) secondLabPlan?: LabReserveDto;
  @IsArray()
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(50, { each: true })
  active!: number[];
  @IfSet()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  manual?: string[];
  @Min(0) @IsInt() revision!: number;
  @IfSet() @IsBoolean() paused?: boolean;
  @IfSet() @IsString() @MaxLength(140) target?: string;
  @IfSet() @IsString() @MaxLength(140) second?: string;
  @IfSet() @IsString() @MaxLength(150) goal?: string;
  @IfSet() @IsString() @MaxLength(150) nextGoal?: string;
  @IfSet() @IsInt() @Min(0) @Max(2147483647) reserve?: number;
  @IfSet() @IsInt() @Min(1) @Max(8640000000000000) deadline?: number;
  @IfSet() @IsInt() @Min(7) @Max(46) recover?: number;
  @IfSet() @IsInt() @Min(1) week?: number;
  @IfSet() @IsString() @MaxLength(24) dismiss?: string;
  @IfSet() @IsInt() @Min(0) @Max(13) trial?: number;
  @IfSet() @IsInt() @Min(0) @Max(2147483647) confirmGold?: number;
}
@UseGuards(JwtAuthGuard)
@Controller('parks/me/policies')
export class ParkPolicyController {
  constructor(private service: ParkPolicyService) {}
  @Get() read(@CurrentUser('id') id: string) {
    return this.service.read(id);
  }
  @Put() update(@CurrentUser('id') id: string, @Body() change: ChangeDto) {
    return this.service.read(id, change);
  }
}
