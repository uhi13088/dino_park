import type { MaterialQuality, ResearchMaterial } from './codex.types';
import type { DriveMissionId } from './drive-expedition.types';

export type ScoutReward =
  | { type: 'egg'; speciesId: string; hatchSeconds: number }
  | { type: 'report'; title: string }
  | {
      type: 'materials';
      items: { material: ResearchMaterial; quality: MaterialQuality; amount: number }[];
    };

export interface ScoutMission {
  id: string;
  title: string;
  reward: ScoutReward;
  seconds: number;
  gold: number;
  legacyMissionId?: DriveMissionId | 'first-iguanodon-v1';
  gate?: {
    platform?: boolean;
    iguanodon?: boolean;
    safety?: boolean;
    firstHero?: boolean;
    parkLevel?: number;
    labLevel?: number;
    research?: { id: string; name: string; level: number };
    claimed?: string[];
    registered?: string;
    responseLevel?: number;
    once?: boolean;
    noDuplicateEgg?: boolean;
    afterExhibitionToRepeat?: boolean;
  };
}

export interface ScoutSpot {
  id: string;
  name: string;
  stars: 1 | 2 | 3 | 4 | 5;
  missionIds: readonly string[];
}

export interface ScoutRegion {
  id: string;
  name: string;
  type: 'discovery' | 'material';
  spots: readonly ScoutSpot[];
}

export interface ScoutDiscoveryRequest {
  scoutId: string;
  spotId: string;
  focusSpeciesId?: string;
}

export interface ScoutDiscoverySnapshot {
  focusSpeciesId?: string;
  candidates: { speciesId: string; basisPoints: number }[];
}

export interface ScoutDiscoveryEstimate extends ScoutDiscoveryRequest {
  researchLevel: number;
  canFocus: boolean;
  gold: number;
  fuel: number;
  seconds: number;
  blockedReason?: string;
  candidates: {
    speciesId: string;
    basisPoints: number;
    baseBasisPoints: number;
    blockedReason?: string;
  }[];
}

export interface TrainScoutRequest {
  scoutId: string;
  targetLevel: number;
}

export interface ScoutReport {
  id: string;
  spotId: string;
  missionId: string;
  readyAt: string;
  reward: ScoutReward;
  discovery?: ScoutDiscoverySnapshot;
}

export interface ParkScout {
  transferFrom?: string;
  id: string;
  name: string;
  experience: number;
  searchLevel: number;
  mobilityLevel: number;
  responseLevel: number;
  assignment: ScoutReport | null;
  reservation?: Pick<ScoutReport, 'spotId' | 'missionId' | 'discovery'> & { startsAt: string };
  readyReports?: ScoutReport[];
  training?: {
    targetLevel: number;
    labLevel: number;
    gold: number;
    seconds: number;
    endsAt?: string;
    blockedReason?: string;
  };
}

export type ScoutMissionBlocker =
  | { kind: 'research'; technologyId: string; level: number }
  | { kind: 'lab' | 'park'; level: number };

export interface ScoutExpeditionState {
  fieldNotes?: { risk: number; compare: number; goals: number };
  repeatedMaterials?: string[];
  hybridSurvey?: HybridSurveyProgress;
  surveyRefund?: number;
  suggested?: {
    id: string;
    stars: number;
    spot: string;
    title: string;
    gold: number;
    seconds: number;
    scoutId: string;
  };
  growthHint?: string;
  cappedMissions?: string[];
  repeatTargets?: string[];
  serverNow: string;
  gold: number;
  fuel: number;
  fuelMax: number;
  diamond: number;
  scouts: ParkScout[];
  hireDiamondCost: number | null;
  hireBlockedReason?: string;
  supportBySpot?: Record<string, number>;
  missions: Record<
    string,
    {
      blockedReason?: string;
      blocker?: ScoutMissionBlocker;
      leaderDurationReductionPercent?: number;
      repeatTerms?: Pick<ScoutMission, 'seconds' | 'reward'>;
    }
  >;
  lastReport?: ScoutReport;
}

export interface DispatchScoutRequest extends ScoutDiscoveryRequest {
  missionId: string;
}

export interface ReserveScoutRequest extends DispatchScoutRequest {
  afterAssignmentId: string;
}

export interface HireScoutRequest {
  slot: number;
}

export function scoutTravelSeconds(seconds: number, mobilityLevel: number): number {
  return Math.max(30, Math.ceil((seconds * (11 - mobilityLevel)) / 10));
}

export interface HybridSurveyTrip {
  spotId: string;
  missionId: string;
  material: ResearchMaterial;
  amount: number;
  seconds: number;
  gold: number;
}
export interface HybridSurveyEstimate {
  scoutId: string;
  trips: HybridSurveyTrip[];
  seconds: number;
  gold: number;
  signature: string;
  remaining: { material: ResearchMaterial; amount: number }[];
  blockedReason?: string;
}
export interface HybridSurveyProgress {
  id: string;
  scoutId: string;
  selection: import('./experimental-hybrid.types').ExperimentalHybridSelection;
  prepaid: number;
  reserved: number;
  started: number;
  skipped: number;
  total: number;
  ready: number;
  endsAt: string;
}
