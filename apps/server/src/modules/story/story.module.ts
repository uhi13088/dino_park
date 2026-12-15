import { Module } from '@nestjs/common';
import { StoryController } from './story.controller';
import { StoryService } from './story.service';
import { ExplorationModule } from '../exploration/exploration.module';
import { ParkOperationsModule } from '../park/park-operations.module';
import { PersonalStoryService } from './personal-story.service';

@Module({
  imports: [ExplorationModule, ParkOperationsModule],
  controllers: [StoryController],
  providers: [StoryService, PersonalStoryService],
  exports: [StoryService],
})
export class StoryModule {}
