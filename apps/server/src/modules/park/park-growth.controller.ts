import { ParkProjectsService } from './park-projects.service';
import { CollectionDto } from '../park/park-collection';
import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
import { PARK_MIDGAME_GROWTH } from '@dino-park/game-data';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ParkGrowthService } from './park-growth.service';
import { ParkGuideMissionsService } from './park-guide-missions.service';

const stages = ['5', '6', '7', ...PARK_MIDGAME_GROWTH.map(({ stage }) => String(stage))];

@ApiTags('parks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('parks/me/growth')
export class ParkGrowthController {
  constructor(
    private readonly growth: ParkGrowthService,
    private readonly projects: ParkProjectsService,
    private readonly guide: ParkGuideMissionsService,
  ) {}

  @Get('projects')
  projectsState(@CurrentUser('id') userId: string) {
    return this.projects.read(userId);
  }

  @Post('projects/:action/:choice')
  projectAction(
    @CurrentUser('id') userId: string,
    @Param('action') action: string,
    @Param('choice') choice: string,
    @Query('week') week?: string,
  ) {
    return this.projects.read(userId, action, choice, Number(week));
  }

  @Post('guide/collect') collect(@CurrentUser('id') userId: string, @Body() input: CollectionDto) {
    return this.guide.collect(userId, input);
  }
  @Get('guide')
  getGuide(@CurrentUser('id') userId: string) {
    return this.guide.getState(userId);
  }

  @Post('guide/:id/claim')
  claimGuide(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.guide.claim(userId, id);
  }

  @Post('stable/:id')
  stable(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Query('stage') stage?: string,
  ) {
    return this.growth.manageExhibit(userId, id, stage);
  }

  @Get()
  @ApiQuery({ name: 'stage', required: false, enum: stages })
  getState(@CurrentUser('id') userId: string, @Query('stage') stage?: string) {
    return this.growth.getState(userId, stage);
  }

  @Post('goals/claim-pair')
  @ApiQuery({ name: 'stage', required: true, enum: stages })
  claimPair(
    @CurrentUser('id') userId: string,
    @Body('ids') ids: unknown,
    @Query('stage') stage: string,
  ) {
    return this.growth.claimPair(userId, ids, stage);
  }

  @Post('goals/:id/claim')
  @ApiQuery({ name: 'stage', required: false, enum: stages })
  claim(
    @CurrentUser('id') userId: string,
    @Param('id') goalId: string,
    @Query('stage') stage?: string,
  ) {
    return this.growth.claim(userId, goalId, stage);
  }

  @Post('routes/:id/claim')
  @ApiQuery({ name: 'stage', enum: ['6', '7'] })
  claimRoute(
    @CurrentUser('id') userId: string,
    @Param('id') routeId: string,
    @Query('stage') stage?: string,
  ) {
    return this.growth.claimRoute(userId, routeId, stage);
  }

  @Post('research/start')
  @ApiQuery({ name: 'stage', required: false, enum: ['5', '6', '7'] })
  startResearch(@CurrentUser('id') userId: string, @Query('stage') stage?: string) {
    return this.growth.startResearch(userId, stage);
  }
}
