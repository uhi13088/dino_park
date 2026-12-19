import type { StaffPlan } from './park-staff.types';

export type HabitatEnrichmentKind = 'tree' | 'rock' | 'pond';
export type HabitatEnrichmentMaterials = { wood: number; stone: number };
export const HABITAT_ENRICHMENT_UNLOCK_LEVEL = 10;

export interface HabitatEnrichmentPlacement {
  kind: HabitatEnrichmentKind;
  x: number;
  y: number;
}

export interface HabitatEnrichmentMetrics {
  usableTiles: number;
  adequateTiles: number;
  stress: number;
  visibleSpots: number;
  totalSpots: number;
}

export interface HabitatKeeperReport {
  fed: number;
  completedAt: string;
  feedSpent?: number;
  /** Portion of feedSpent collected directly at the scheduled round. */
  factoryFeedSpent?: number;
  goldSpent?: number;
  /** In reach but waiting for feed. */
  unfed?: number;
  /** Hungry animals beyond the current team’s capacity. */
  uncovered?: number;
}

export interface ParkHabitatEnrichmentResponse {
  habitatId: string;
  gold: number;
  revision: number;
  props: HabitatEnrichmentPlacement[];
  tiles: { x: number; y: number }[];
  options: { kind: HabitatEnrichmentKind; gold: number; materials: HabitatEnrichmentMaterials }[];
  priceGold: number;
  priceMaterials: HabitatEnrichmentMaterials;
  issues: string[];
  before: HabitatEnrichmentMetrics;
  after: HabitatEnrichmentMetrics;
  keeper: {
    employed?: boolean;
    staffing?: StaffPlan;
    hourlyGold?: number;
    legacyBooking?: boolean;
    /** Compatibility quote for a prepaid period. Never debited on hire. */
    gold: number;
    hours: number;
    feedGoldPerShortage?: number;
    nextRoundAt?: string | null;
    activeUntil: string | null;
    report: HabitatKeeperReport | null;
  };
}
