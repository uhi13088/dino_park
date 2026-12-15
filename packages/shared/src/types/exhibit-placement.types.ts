import type { DinosaurWelfareAssessment } from './habitat-welfare.types';

export interface ExhibitPlacementRates {
  demandPerMinute: number;
  visitorsPerMinute: number;
  occupancyCapacity: number;
  exhibitCount: number;
}

export interface ExhibitPlacementEstimate {
  current: ExhibitPlacementRates;
  proposed: ExhibitPlacementRates | null;
  explanation: string | null;
  welfare?: DinosaurWelfareAssessment;
  exhibit?: {
    currentVisitors: number;
    proposedVisitors: number;
    proposedCrowdingPercent: number;
  };
}
