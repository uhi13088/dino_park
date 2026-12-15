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
  goldSpent?: number;
  unfed?: number;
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
    gold: number;
    hours: number;
    feedGoldPerShortage?: number;
    activeUntil: string | null;
    report: HabitatKeeperReport | null;
  };
}
