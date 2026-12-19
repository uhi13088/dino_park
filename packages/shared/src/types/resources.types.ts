import { MaterialQuality, type ResearchMaterial } from './codex.types';

/** Early ordinary resources. Quality is intentionally absent from this UI/API. */
export type EarlyResourceMaterial = 'wood' | 'stone' | 'metal';
export type SupplyMaterial = EarlyResourceMaterial | 'fuel' | 'feed';

export const RESEARCH_MATERIAL_UPGRADE = {
  ratio: 3,
  gold: { [MaterialQuality.LOW]: 50, [MaterialQuality.MIDDLE]: 150 },
} as const;

export interface UpgradeResearchMaterialRequest {
  material: ResearchMaterial;
  fromQuality: MaterialQuality.LOW | MaterialQuality.MIDDLE;
  quantity: number;
  requestId: string;
}

export interface ResourceInventoryItem {
  material: EarlyResourceMaterial;
  name: string;
  amount: number;
  buyPrice: number;
  procurementPercent?: number;
}

export interface ResourceProductionRecipe {
  material: SupplyMaterial;
  batchQuantity: number;
  batchCost: number;
  batchSeconds: number;
  timeReductionPercent?: number;
  maxLots: number;
}

export interface ResourceProductionJob {
  id: string;
  lots: number;
  quantity: number;
  readyAt: string;
  ready: boolean;
  claimBlocked: boolean;
}

export interface PassiveResourceProduction {
  stored: number;
  capacity: number;
  nextReadyAt: string | null;
}

export type MaterialOrder = {
  buildingId: string;
  goal: string;
  maxGold: number;
  lots: number;
  previous: string;
  revision: string;
  requestId: string;
  cancel: boolean;
};
export type MaterialOrderStatus = {
  title: string;
  revision: string;
  buildingId: string;
  message: string;
  pending: boolean;
};
export interface ResourcesResponse {
  parkId?: string;
  completedResearch?: Record<string, number>;
  targetOrder?: MaterialOrderStatus;
  gold: number;
  parkLevel: number;
  capacityPerMaterial: number;
  fuel: { amount: number; capacity: number; nextRechargeAt: string | null };
  feed?: { amount: number; capacity: number };
  inventory: ResourceInventoryItem[];
  harvestedQuantity?: number;
  researchMaterials?: { material: ResearchMaterial; quality: MaterialQuality; amount: number }[];
  facilities: Array<{
    typeId: string;
    name: string;
    unlockLevel: number;
    cost: number;
    constructionMaterials?: Partial<Record<EarlyResourceMaterial, number>>;
    constructionSeconds: number;
    unavailableReason?: string;
    building: {
      id: string;
      /** Last completed level, including during an upgrade. */
      level?: number;
      status: string;
      completesAt: string | null;
      startsAt?: string | null;
    } | null;
    recipe: ResourceProductionRecipe;
    passive?: PassiveResourceProduction;
    job: ResourceProductionJob | null;
  }>;
  platformUpgrade: {
    buildingId: string;
    level: number;
    targetLevel: number | null;
    completesAt: string | null;
    startsAt?: string | null;
    canReserve?: boolean;
    available: boolean;
    reason: string | null;
    cost: { gold: number; wood: number; stone: number; metal?: number };
    seconds: number;
    targetCapacity: number;
  } | null;
}

export interface PurchaseResourceRequest {
  material: Exclude<SupplyMaterial, 'feed'>;
  quantity: number;
  requestId?: string;
  quotedGold?: number;
}

export interface StartProductionRequest {
  buildingId: string;
  lots: number;
}
