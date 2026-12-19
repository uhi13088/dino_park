/**
 * 파크 관련 타입 정의
 */

import { BaseEntity } from './common.types';
import type { DriveMissionId } from './drive-expedition.types';
import type { PARK_HARBOR } from '../constants/park.constants';
import type { ParkIslandLayout } from '../utils/park-island.utils';

export type ParkHarborLevel = keyof typeof PARK_HARBOR.levels;
export type ParkHarborUpgradeLevel = keyof typeof PARK_HARBOR.upgrades;

export interface UpgradeParkHarborRequest {
  targetLevel: ParkHarborUpgradeLevel;
}

/** Ship and seat together identify a passenger until their visit ends. Times are server Unix ms. */
export interface ParkVoyage {
  departAt: number;
  ship: number;
  count: number;
  processed: number;
  intervalMs: number;
}

export interface ParkGateVisit {
  /** Omitted for pre-ledger saves. Null means that no safe first stop is available. */
  firstStop?: { exhibitId: string; arrivesAt: number; busAt?: number } | null;
  departAt: number;
  seat: number;
  enteredAt: number;
  leavesAt: number;
  price: number;
}

export interface ParkGateTraffic {
  at: number;
  voyages: ParkVoyage[];
  visits: ParkGateVisit[];
  waiting: number;
  approaching: number;
  nextTicketAt: number | null;
}

export interface ParkHarborResponse {
  traffic?: ParkGateTraffic;
  level: ParkHarborLevel;
  shipSize: 'small' | 'large';
  shipCount: number;
  seatsPerShip: number;
  roundTripSeconds: number;
  /** Elapsed time since the park opened, supplied only during its first minute. */
  openingElapsedSeconds?: number;
  visitorsPerMinute: number;
  upgrade: {
    targetLevel: ParkHarborUpgradeLevel;
    nextVisitorsPerMinute: number;
    requiredParkLevel: number;
    costs: { gold: number; wood: number; stone: number; metal?: number };
    durationSeconds: number;
    completesAt: string | null;
    unavailableReason: string | null;
  } | null;
}

export interface ParkResortResponse {
  unlocked: boolean;
  buildingId: string | null;
  status: 'locked' | 'available' | 'constructing' | 'disconnected' | 'closed' | 'open';
  roomCapacity: number;
  guests: number;
  reservedGuests: number;
  staySeconds: number;
  ticketGold: number;
  pendingGold: number;
  totalStays: number;
  totalGold: number;
  visitorPath?: Array<{ x: number; y: number }>;
}

export interface Park extends BaseEntity {
  userId: string;
  name: string;
  level: number;
  exp: number;
  gridSizeX: number;
  gridSizeY: number;
  islandLayout?: ParkIslandLayout;
  islandParcelIds?: string[];
  totalRevenue: number;
  totalVisitors: number;
}

export interface ParkStats {
  dinosaurCount: number;
  buildingCount: number;
  greatFigureCount: number;
  hourlyRevenue: number;
  hourlyMaintenance: number;
  netRevenue: number;
  popularity: number;
  satisfaction: number;
}

export interface ParkRecoveryLoanPurchase {
  kind: 'building' | 'dispatch' | 'feed';
  id: string;
  spotId?: string;
  gold: number;
  coveredGold: number;
}

export interface ParkRecoveryResponse {
  status: 'available' | 'active' | 'unavailable';
  reason?: string;
  action?: 'dinosaur' | 'exploration' | 'construction';
  canResume: boolean;
  resumeReason?: string;
  rescueDinosaurId?: string;
  temporaryHabitat?: boolean;
  usesOwnExhibit?: boolean;
  loan?: { principal: number; repaymentPercent: number; actions: ParkRecoveryLoanPurchase[] };
}

export type ParkGrowthGoalId = 'facility' | 'research' | 'field' | 'operation';
export type ParkRouteGrowthStage = 6 | 7;
export type ParkEarlyGrowthStage = 5 | ParkRouteGrowthStage;
export type ParkMidgameGrowthStage =
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16
  | 17
  | 18
  | 19
  | 20
  | 21
  | 22
  | 23
  | 24
  | 25
  | 26
  | 27
  | 28
  | 29
  | 30
  | 31
  | 32
  | 33
  | 34
  | 35
  | 36
  | 37
  | 38
  | 39
  | 40
  | 41
  | 42
  | 43
  | 44
  | 45
  | 46
  | 47
  | 48
  | 49;
export type ParkGrowthStage = ParkEarlyGrowthStage | ParkMidgameGrowthStage;
export type ParkGrowthRouteId = 'operations' | 'exploration';
export const PARK_GROWTH_CARRYOVER_GOAL_ID = 'carryover';

export type ParkGrowthCondition =
  | { kind: 'building'; typeId: string; level: number; name: string }
  | { kind: 'research'; technologyId: string; level: number }
  | { kind: 'dispatch'; missionId: string; reward: 'egg' | 'material' }
  | { kind: 'owned'; speciesId: string }
  | { kind: 'synthesis'; speciesId: string }
  | { kind: 'connected-exhibits'; amount: number }
  | { kind: 'viewing-improvements'; amount: number }
  | { kind: 'expanded-habitat-observation' }
  | { kind: 'facility-ranks' | 'research-ranks' | 'exhibit-achievements'; amount: number }
  | { kind: 'survey-reports'; amount: number; regions: number }
  | { kind: 'paid'; amount: number };

export interface ParkMidgameGrowthDefinition {
  stage: ParkMidgameGrowthStage;
  targetLevel: number;
  labPreparation: number;
  requiredChoices?: number;
  goals: readonly {
    id: ParkGrowthGoalId;
    rewardXp: number;
    alternatives: readonly ParkGrowthCondition[];
  }[];
}

export type ParkGrowthAlternativeView = ParkGrowthCondition & {
  label: string;
  status: 'complete' | 'incomplete' | 'unavailable';
  progress?: number;
  regionsVisited?: number;
};

export interface ParkGrowthGoal {
  id: ParkGrowthGoalId;
  status: 'locked' | 'incomplete' | 'claimable' | 'claimed';
  xp: number;
  progress: number;
  target: number;
}

export interface ParkGrowthRoutes {
  rewardXp: number;
  claimedRoute: ParkGrowthRouteId | null;
  operations: {
    status: ParkGrowthGoal['status'];
    exhibits: number;
    targetExhibits: number;
    visitors: number;
    targetVisitors: number;
    achieved: boolean;
  };
  exploration: {
    status: ParkGrowthGoal['status'];
    completedMissions: DriveMissionId[];
    researchCompleted: boolean;
  };
}

export interface ParkEarlyGrowthResponse {
  stage?: ParkEarlyGrowthStage;
  unlocked: boolean;
  level: number;
  exp: number;
  expForNextLevel: number;
  targetLevel: 6 | 7 | 8;
  goals: ParkGrowthGoal[];
  routes?: ParkGrowthRoutes;
  research: {
    status: 'locked' | 'available' | 'running' | 'completed';
    completesAt: string | null;
    costs: { gold: number; wood: number; stone: number };
    durationSeconds: number;
    entranceBonusPercent: number;
    careDecayReductionPercent?: number;
    blockedByResearch?: boolean;
    unavailableReason: string | null;
  };
}

export interface ParkMidgameGrowthResponse {
  stage: ParkMidgameGrowthStage;
  unlocked: boolean;
  level: number;
  exp: number;
  expForNextLevel: number;
  targetLevel: number;
  goals: Array<
    Omit<ParkGrowthGoal, 'status'> & {
      status: ParkGrowthGoal['status'] | 'skipped';
      alternatives: ParkGrowthAlternativeView[];
    }
  >;
  choices?: {
    required: number;
    claimed: number;
    carryoverXp: number;
    outcome?: {
      areas: {
        id: string;
        name: string;
        reason: string;
        visits: number;
        comfortable?: boolean;
        cared?: boolean;
        feedId?: string;
        load?: number;
        projectedCrowding?: number;
        projectedSatisfaction?: number;
      }[];
      stable?: {
        id: string;
        minutes: number;
        guests: number;
        reason: string;
        comfortable?: number;
        comfortableMinutes?: number;
      };
      target: { hours: number; guests: number; comfortable?: number; comfortableMinutes?: number };
      vault?: { gold: number; capacity: number; paused: boolean };
      result?: string;
      service?: string;
      reports?: number;
      regions?: number;
      field: string;
    };
    usedFacility?: { typeId: string; level: number };
    freshAction?: 'needed' | 'operations' | 'exploration' | 'development';
  };
}

export type ParkGrowthResponse = ParkEarlyGrowthResponse | ParkMidgameGrowthResponse;

export interface ParkGuideMission {
  id: string;
  level: number;
  title: string;
  action: string;
  nextUse: string;
  reward: { kind: 'gold' | 'wood' | 'stone' | 'metal' | 'feed'; amount: number };
}

export interface ParkGuideMissionView extends ParkGuideMission {
  progressLabel?: string;
  status: 'locked' | 'incomplete' | 'claimable' | 'claimed';
  storageBlocked: boolean;
  missingRoom?: number;
}

export interface ParkGuideMissionResponse {
  missions: ParkGuideMissionView[];
}
