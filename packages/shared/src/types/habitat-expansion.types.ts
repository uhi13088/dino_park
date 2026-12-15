import type { DinosaurWelfareAssessment } from './habitat-welfare.types';
import type { BoundaryTile } from './park-boundary.types';

export interface HabitatExpansionDraft {
  revision: number;
  extraTiles: BoundaryTile[];
}

export interface SaveHabitatExpansionRequest extends HabitatExpansionDraft {
  quotedGold: number;
}

export interface HabitatExpansionAdmission {
  capacity: number;
  currentVisitors: number;
  visitorsPerMinute: number;
}

export interface HabitatExpansionState extends HabitatExpansionDraft {
  habitatId: string;
  typeId: string;
  paidTiles: number;
  usedTiles: number;
  gold: number;
  priceGold: number;
  availableArea: number;
  minimumArea: number;
  adequateArea: number;
  issues: string[];
  welfare?: DinosaurWelfareAssessment;
  admissionBefore: HabitatExpansionAdmission;
  admissionAfter: HabitatExpansionAdmission;
}
