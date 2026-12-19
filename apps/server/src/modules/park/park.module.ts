import { ParkStaffController } from './park-staff.controller';
import { ParkDesignService, ParkDesignController } from './park-design.service';
import { SafariTourController } from './policy-build-tour.controller';
import { ParkPolicyService } from './park-policy.service';
import { ParkPolicyController } from './park-policy.controller';
import { ParkProjectsService } from './park-projects.service';
import { Module } from '@nestjs/common';
import { ParkController } from './park.controller';
import { ParkService } from './park.service';
import { ParkOperationsModule } from './park-operations.module';
import { ParkGrowthController } from './park-growth.controller';
import { ParkGrowthService } from './park-growth.service';
import { ParkGuideMissionsService } from './park-guide-missions.service';
import { ResourcesModule } from '../resources/resources.module';
import { ParkShuttleService } from './park-shuttle.service';
import { ParkSafariService } from './park-safari.service';
import { ParkRidesController } from './park-rides.controller';
import { ParkRidesService } from './park-rides.service';
import { ParkParcelsService } from './park-parcels.service';
import { ParkHarborService } from './park-harbor.service';
import { ParkHabitatExpansionService } from './park-habitat-expansion.service';
import { ParkExhibitViewingController } from './park-exhibit-viewing.controller';
import { ParkExhibitViewingService } from './park-exhibit-viewing.service';
import { ParkHabitatEnrichmentController } from './park-habitat-enrichment.controller';
import { ParkHabitatEnrichmentService } from './park-habitat-enrichment.service';
import { ParkIceCreamController } from './park-ice-cream.controller';
import { ParkRecoveryService } from './park-recovery.service';

@Module({
  imports: [ParkOperationsModule, ResourcesModule],
  controllers: [
    ParkStaffController,
    ParkDesignController,
    ParkPolicyController,
    SafariTourController,
    ParkController,
    ParkGrowthController,
    ParkRidesController,
    ParkExhibitViewingController,
    ParkHabitatEnrichmentController,
    ParkIceCreamController,
  ],
  providers: [
    ParkDesignService,
    ParkPolicyService,
    ParkService,
    ParkRecoveryService,
    ParkGrowthService,
    ParkGuideMissionsService,
    ParkProjectsService,
    ParkShuttleService,
    ParkSafariService,
    ParkRidesService,
    ParkParcelsService,
    ParkHarborService,
    ParkHabitatExpansionService,
    ParkExhibitViewingService,
    ParkHabitatEnrichmentService,
  ],
  exports: [ParkService],
})
export class ParkModule {}
