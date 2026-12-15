import type { BoundaryTile } from './park-boundary.types';

export const PARK_HABITAT_VIEWING = {
  unlockParkLevel: 10,
  levels: {
    1: { capacity: 22, gold: 4000 },
    2: { capacity: 32, gold: 7000 },
    3: { capacity: 44, gold: 11000 },
  },
} as const;

export type ParkHabitatViewingLevel = keyof typeof PARK_HABITAT_VIEWING.levels;

export interface ParkHabitatViewing {
  level: ParkHabitatViewingLevel;
  spots: BoundaryTile[];
}

export interface ParkHabitatViewingMetrics {
  viewingCapacity: number;
  crowdingPercent: number;
  satisfactionPercent: number;
}

export interface ParkHabitatViewingResponse {
  habitatId: string;
  level: 0 | ParkHabitatViewingLevel;
  gold: number;
  active: boolean;
  effectiveLevel: 0 | ParkHabitatViewingLevel;
  spots: BoundaryTile[];
  next: {
    level: ParkHabitatViewingLevel;
    gold: number;
    unavailableReason: string | null;
    before: ParkHabitatViewingMetrics | null;
    after: ParkHabitatViewingMetrics | null;
  } | null;
}
