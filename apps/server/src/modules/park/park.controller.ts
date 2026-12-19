import { DutyRequest } from './park-duty';
import { Controller, Get, Post, Put, Patch, Param, Body, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiResponse, ApiProperty } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ParkService } from './park.service';
import {
  ArrayMaxSize,
  IsArray,
  IsString,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsUUID,
  Max,
  Min,
  MinLength,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  MAX_HABITAT_EXPANSION_TILES,
  PARK_ENTRANCE_SIDES,
  PARK_SHUTTLE,
  type BuyShuttleBusRequest,
  type BoundaryCornerCut,
  type BoundaryTile,
  type EditParkFenceRequest,
  type EditParkRoadsRequest,
  type HabitatExpansionDraft,
  type MoveParkEntranceRequest,
  type ParkEntranceSide,
  type SetShuttleRouteRequest,
  type ShuttleDepartureInterval,
  type SafariLayout,
  type SaveParkSafariRequest,
  type SaveHabitatExpansionRequest,
  type UpgradeParkHarborRequest,
} from '@dino-park/shared';
import { ParkHarborService } from './park-harbor.service';
import { ParkOperationsService } from './park-operations.service';
import { ParkShuttleService } from './park-shuttle.service';
import { ParkSafariService } from './park-safari.service';
import { ParkHabitatExpansionService } from './park-habitat-expansion.service';
import { ParkRecoveryService } from './park-recovery.service';

class JourneyDto {
  @IsString() @MinLength(1) @MaxLength(96) zone!: string;
  @IsInt() @Min(0) revision!: number;
  @IsArray()
  @ArrayMaxSize(3)
  @IsString({ each: true })
  @MaxLength(96, { each: true })
  stops!: string[];
}
class ParkOpenDto {
  @IsBoolean() isOpen!: boolean;
}
class ParkThemeDto {
  @IsBoolean() enabled!: boolean;
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(['herbivore-friends', 'giant-footprints'])
  program?: 'herbivore-friends' | 'giant-footprints';
}
class EntrancePositionDto implements MoveParkEntranceRequest {
  @IsInt() positionX!: number;
  @IsInt() positionY!: number;

  @ApiProperty({
    description: '입구가 닿는 파크 테두리',
    enum: PARK_ENTRANCE_SIDES,
    required: false,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsIn(PARK_ENTRANCE_SIDES)
  side?: ParkEntranceSide;
}

class RenameParkDto {
  @ApiProperty({ description: '파크 이름', example: '공룡 왕국', minLength: 2, maxLength: 20 })
  @IsString()
  @MinLength(2)
  @MaxLength(20)
  name!: string;
}

class BuyShuttleBusDto implements BuyShuttleBusRequest {
  @IsUUID('4') requestId!: string;
}

class UpgradeParkHarborDto implements UpgradeParkHarborRequest {
  @IsIn([2, 3]) targetLevel!: UpgradeParkHarborRequest['targetLevel'];
}

class SetShuttleRouteDto implements SetShuttleRouteRequest {
  @IsInt() @Min(0) @Max(PARK_SHUTTLE.maxBuses) busCount!: number;
  @IsIn(PARK_SHUTTLE.departureIntervals) departureIntervalSeconds!: ShuttleDepartureInterval;
}

class SaveParkSafariDto implements SaveParkSafariRequest {
  @IsInt() @Min(0) revision!: number;
  @IsObject() layout!: SafariLayout;
}

class EditParkFenceDto implements EditParkFenceRequest {
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  habitatId?: string;
  @IsObject() cut!: BoundaryCornerCut;
  @IsBoolean() remove!: boolean;
}

class EditParkRoadsDto implements EditParkRoadsRequest {
  @IsArray() add!: EditParkRoadsRequest['add'];
  @IsArray() remove!: EditParkRoadsRequest['remove'];
}

class HabitatExpansionDraftDto implements HabitatExpansionDraft {
  @IsInt() @Min(0) revision!: number;
  @IsArray() @ArrayMaxSize(MAX_HABITAT_EXPANSION_TILES) extraTiles!: BoundaryTile[];
}

class SaveHabitatExpansionDto
  extends HabitatExpansionDraftDto
  implements SaveHabitatExpansionRequest
{
  @IsInt() @Min(0) quotedGold!: number;
}

@ApiTags('parks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('parks')
export class ParkController {
  constructor(
    private readonly parkService: ParkService,
    private readonly operations: ParkOperationsService,
    private readonly shuttle: ParkShuttleService,
    private readonly safari: ParkSafariService,
    private readonly harbor: ParkHarborService,
    private readonly habitatExpansion: ParkHabitatExpansionService,
    private readonly recovery: ParkRecoveryService,
  ) {}

  @Get('me/duties')
  duties(@CurrentUser('id') userId: string) {
    return this.operations.dutyState(userId);
  }
  @Post('me/duties')
  bookDuty(@CurrentUser('id') userId: string, @Body() input: DutyRequest) {
    return this.operations.dutyState(userId, input);
  }
  @Get('me/operations')
  getOperations(@CurrentUser('id') userId: string) {
    return this.operations.getOperations(userId);
  }

  @Get('me/recovery')
  getRecovery(@CurrentUser('id') userId: string) {
    return this.recovery.get(userId);
  }

  @Post('me/recovery/start')
  startRecovery(@CurrentUser('id') userId: string) {
    return this.recovery.start(userId);
  }

  @Post('me/recovery/resume')
  resumeOperations(@CurrentUser('id') userId: string) {
    return this.recovery.resume(userId);
  }

  @Post('me/harbor/upgrade')
  upgradeHarbor(@CurrentUser('id') userId: string, @Body() dto: UpgradeParkHarborDto) {
    return this.harbor.upgrade(userId, dto.targetLevel);
  }

  @Get('themed-exhibition')
  getTheme(@CurrentUser('id') userId: string) {
    return this.operations.getTheme(userId);
  }

  @Put('themed-exhibition')
  setTheme(@CurrentUser('id') userId: string, @Body() dto: ParkThemeDto) {
    return this.operations.setTheme(userId, dto.enabled, dto.program);
  }

  @Patch('me/fences')
  editFence(@CurrentUser('id') userId: string, @Body() dto: EditParkFenceDto) {
    return this.operations.editFence(userId, dto);
  }

  @Patch('me/roads')
  editRoads(@CurrentUser('id') userId: string, @Body() dto: EditParkRoadsDto) {
    return this.operations.editRoads(userId, dto);
  }

  @Get('me/habitats/:habitatId/expansion')
  getHabitatExpansion(@CurrentUser('id') userId: string, @Param('habitatId') habitatId: string) {
    return this.habitatExpansion.get(userId, habitatId);
  }

  @Post('me/habitats/:habitatId/expansion/preview')
  previewHabitatExpansion(
    @CurrentUser('id') userId: string,
    @Param('habitatId') habitatId: string,
    @Body() dto: HabitatExpansionDraftDto,
  ) {
    return this.habitatExpansion.get(userId, habitatId, dto);
  }

  @Put('me/habitats/:habitatId/expansion')
  saveHabitatExpansion(
    @CurrentUser('id') userId: string,
    @Param('habitatId') habitatId: string,
    @Body() dto: SaveHabitatExpansionDto,
  ) {
    return this.habitatExpansion.save(userId, habitatId, dto);
  }

  @Get('me/safari')
  getSafari(@CurrentUser('id') userId: string) {
    return this.safari.get(userId);
  }

  @Put('me/safari')
  saveSafari(@CurrentUser('id') userId: string, @Body() dto: SaveParkSafariDto) {
    return this.safari.save(userId, dto.revision, dto.layout);
  }

  @Post('me/shuttle/vehicles')
  buyShuttleBus(@CurrentUser('id') userId: string, @Body() dto: BuyShuttleBusDto) {
    return this.shuttle.buyVehicle(userId, dto.requestId);
  }

  @Post('me/shuttle/journey')
  dispatchJourney(@CurrentUser('id') userId: string, @Body() dto: JourneyDto) {
    return this.shuttle.dispatch(userId, dto.zone, dto.revision, dto.stops);
  }

  @Put('me/shuttle/routes/:exhibitId')
  setShuttleRoute(
    @CurrentUser('id') userId: string,
    @Param('exhibitId') exhibitId: string,
    @Body() dto: SetShuttleRouteDto,
  ) {
    return this.shuttle.setRoute(userId, exhibitId, dto);
  }

  @Patch('me/open')
  setOpen(@CurrentUser('id') userId: string, @Body() dto: ParkOpenDto) {
    return this.operations.setOpen(userId, dto.isOpen);
  }

  @Patch('me/entrance')
  moveEntrance(@CurrentUser('id') userId: string, @Body() dto: EntrancePositionDto) {
    return this.operations.moveEntrance(userId, dto.positionX, dto.positionY, dto.side);
  }

  @Post('me/starter')
  @ApiOperation({ summary: '빈 파크에 시작 공룡과 기본 시설을 한 번 지급' })
  async claimStarter(@CurrentUser('id') userId: string) {
    return this.parkService.claimStarter(userId);
  }

  /**
   * 내 파크 전체 조회 (공룡, 건물 포함)
   */
  @Get('me')
  @ApiOperation({ summary: '내 파크 조회 (전체)' })
  @ApiResponse({
    status: 200,
    description: '파크 전체 정보 (공룡, 건물 포함)',
    schema: {
      example: {
        id: 'clx1234...',
        name: '멋진 공룡 파크',
        level: 5,
        exp: 800,
        expForNextLevel: 1520,
        gridSizeX: 28,
        gridSizeY: 28,
        maxGridSize: 28,
        dinosaurs: [{ id: '...', speciesId: 'triceratops', level: 3 }],
        buildings: [{ id: '...', typeId: 'visitor_center', level: 2 }],
      },
    },
  })
  async getMyPark(@CurrentUser('id') userId: string) {
    return this.parkService.getByUserId(userId);
  }

  /**
   * 내 파크 요약 조회 (메인 화면용)
   */
  @Get('me/summary')
  @ApiOperation({ summary: '내 파크 요약 조회' })
  @ApiResponse({
    status: 200,
    description: '파크 요약 정보',
    schema: {
      example: {
        id: 'clx1234...',
        name: '멋진 공룡 파크',
        level: 5,
        exp: 800,
        expForNextLevel: 1520,
        gridSizeX: 28,
        gridSizeY: 28,
        dinosaurCount: 12,
        buildingCount: 8,
      },
    },
  })
  async getParkSummary(@CurrentUser('id') userId: string) {
    return this.parkService.getSummary(userId);
  }

  /**
   * 파크 이름 변경
   */
  @Patch('me/name')
  @ApiOperation({ summary: '파크 이름 변경' })
  @ApiResponse({ status: 200, description: '이름 변경 완료' })
  async renamePark(@CurrentUser('id') userId: string, @Body() dto: RenameParkDto) {
    return this.parkService.rename(userId, dto.name);
  }

  /**
   * 파크 수익 정보 조회
   */
  @Get('me/revenue')
  @ApiOperation({ summary: '파크 수익 정보 조회' })
  @ApiResponse({
    status: 200,
    description: '파크 수익 정보',
    schema: {
      example: {
        grossRevenue: 15000,
        maintenanceCost: 1500,
        netRevenue: 13500,
        revenuePerMinute: 225,
        dinosaurCount: 12,
        buildingCount: 8,
        buildingBonus: 40,
      },
    },
  })
  async getParkRevenue(@CurrentUser('id') userId: string) {
    return this.parkService.calculateRevenue(userId);
  }
}
