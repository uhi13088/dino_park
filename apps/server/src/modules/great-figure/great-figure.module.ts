import { Module } from '@nestjs/common';
import { GreatFigureController } from './great-figure.controller';
import { GreatFigureService } from './great-figure.service';
import { ParkOperationsModule } from '../park/park-operations.module';

@Module({
  imports: [ParkOperationsModule],
  controllers: [GreatFigureController],
  providers: [GreatFigureService],
  exports: [GreatFigureService],
})
export class GreatFigureModule {}
