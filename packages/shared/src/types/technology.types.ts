export type TechnologyFamily = 'ops' | 'care' | 'exp' | 'gene';

export interface TechnologyPrerequisite {
  technologyId: string;
  level: number;
}

export interface ResearchCosts {
  gold: number;
  wood: number;
  stone: number;
  metal: number;
}

export interface TechnologyRankDefinition {
  level: number;
  labLevel: number;
  afterFirstHero: boolean;
  costs: ResearchCosts;
  durationSeconds: number;
  minimumDurationSeconds: number;
  prerequisites?: readonly TechnologyPrerequisite[];
}

export interface TechnologyDefinition {
  id: string;
  name: string;
  description: string;
  family: TechnologyFamily;
  prerequisites: readonly TechnologyPrerequisite[];
  ranks: readonly TechnologyRankDefinition[];
}

export interface ResearchFacilityUpgrade {
  level: number;
  costs: ResearchCosts;
  durationSeconds: number;
  minimumDurationSeconds: number;
  parkLevel: number;
  afterFirstHero: boolean;
  effect: number;
  upkeep: number;
  prerequisite?: TechnologyPrerequisite;
}

export interface ResearchPrerequisite extends TechnologyPrerequisite {
  name: string;
  completedLevel: number;
}

export interface ResearchRankQuote extends TechnologyRankDefinition {
  unavailableReason?: string;
}

export interface ResearchTechnologyState {
  id: string;
  name: string;
  family: TechnologyFamily;
  connected: boolean;
  completedLevel: number;
  maxLevel: number;
  prerequisites: ResearchPrerequisite[];
  next: ResearchRankQuote | null;
}

export interface ResearchFacilityQuote extends Omit<
  ResearchFacilityUpgrade,
  'upkeep' | 'afterFirstHero' | 'prerequisite'
> {
  prerequisite?: ResearchPrerequisite;
  unavailableReason?: string;
  researchOptions?: ResearchReservationOption[];
}

export interface ResearchReservationOption extends TechnologyPrerequisite {
  name: string;
  costs: ResearchCosts;
  durationSeconds: number;
  startsAt: string;
  completesAt: string;
  unavailableReason?: string;
}

export interface ResearchReservation extends TechnologyPrerequisite {
  id: string;
  name: string;
  costs: ResearchCosts;
  startsAt: string;
  completesAt: string;
}

export interface ResearchFacilityState {
  typeId: string;
  name: string;
  completedLevel: number;
  effect: number;
  cap: number;
  building: { id: string; level: number; status: string; completesAt: string | null } | null;
  next: ResearchFacilityQuote | null;
}

export interface ResearchStateResponse {
  investment?: ParkInvestmentAdvice;
  /** Available only while the vault is paused and no other investment is protected. */
  platformBudget?: number;
  serverNow: string;
  parkLevel: number;
  gold: number;
  goldCapacity: number;
  capacityPerMaterial: number;
  stock: Omit<ResearchCosts, 'gold'>;
  queue: {
    capacity: number;
    reservation?: ResearchReservation;
    refund?: ResearchCosts;
    jobs: Array<{
      technologyId: string;
      name: string;
      level: number;
      startedAt: string;
      completesAt: string;
    }>;
  };
  technologies: ResearchTechnologyState[];
  facilities: ResearchFacilityState[];
}

/** A live, read-only estimate. The existing purchase screens own confirmation. */
export interface ParkInvestmentAdvice {
  kind: 'facility' | 'tech' | 'hybrid' | 'wait';
  id: string;
  title: string;
  reason: string;
  remaining?: number;
  cost?: number;
  protected: boolean;
}
