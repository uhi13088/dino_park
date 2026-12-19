import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  type ParkBranchRequest,
  PARK_LEADER_IDS,
  type ParkFirstParcelOfferId,
  type ParkLeaderId,
} from '@dino-park/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ParkRidesService } from './park-rides.service';
import { ParkParcelsService } from './park-parcels.service';

class SetLeaderDto {
  @IsIn(PARK_LEADER_IDS)
  leaderId!: ParkLeaderId;
}

class TrainRideDto {
  @IsString() @MinLength(1) @MaxLength(128) dinosaurId!: string;
}

class ConstructRideDto extends TrainRideDto {
  @IsInt() positionX!: number;
  @IsInt() positionY!: number;
}

class UpdateRideDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  dinosaurId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  enabled?: boolean;
}

class PurchaseFirstParcelDto {
  @IsIn(['right-upper', 'right-lower']) offerId!: ParkFirstParcelOfferId;
  @IsInt() @Min(1) expectedGridSizeX!: number;
  @IsInt() @Min(1) expectedGridSizeY!: number;
}

class PurchaseIslandParcelDto {
  @IsString() @MinLength(1) @MaxLength(96) parcelId!: string;
}

class BranchDto extends PurchaseIslandParcelDto implements ParkBranchRequest {
  @IsIn(['buy', 'build', 'assign', 'open', 'close']) action!: ParkBranchRequest['action'];
  @IsInt() @Min(0) revision!: number;
  @IsInt() @Min(0) quotedGold!: number;
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(['jeep', 'bus'])
  vehicle?: ParkBranchRequest['vehicle'];
}

@ApiTags('parks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('parks/me')
export class ParkRidesController {
  constructor(
    private readonly rides: ParkRidesService,
    private readonly parcels: ParkParcelsService,
  ) {}

  @Get('parcels')
  getParcels(@CurrentUser('id') userId: string) {
    return this.parcels.get(userId);
  }

  @Post('parcels/starter')
  purchaseStarterParcel(@CurrentUser('id') userId: string, @Body() dto: PurchaseFirstParcelDto) {
    return this.parcels.purchaseStarter(userId, dto);
  }

  @Post('parcels/branch')
  changeBranch(@CurrentUser('id') userId: string, @Body() dto: BranchDto) {
    return this.parcels.changeBranch(userId, dto);
  }

  @Post('parcels/island')
  purchaseIslandParcel(@CurrentUser('id') userId: string, @Body() dto: PurchaseIslandParcelDto) {
    return this.parcels.purchaseIsland(userId, dto);
  }

  @Get('rides')
  get(@CurrentUser('id') userId: string) {
    return this.rides.get(userId);
  }

  @Patch('leader')
  setLeader(@CurrentUser('id') userId: string, @Body() dto: SetLeaderDto) {
    return this.rides.setLeader(userId, dto.leaderId);
  }

  @Post('rides/train')
  train(@CurrentUser('id') userId: string, @Body() dto: TrainRideDto) {
    return this.rides.train(userId, dto.dinosaurId);
  }

  @Post('rides')
  construct(@CurrentUser('id') userId: string, @Body() dto: ConstructRideDto) {
    return this.rides.construct(userId, dto);
  }

  @Patch('rides/:id')
  update(@CurrentUser('id') userId: string, @Param('id') id: string, @Body() dto: UpdateRideDto) {
    return this.rides.update(userId, id, dto);
  }
}
