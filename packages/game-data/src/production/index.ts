import type { EarlyResourceMaterial, ResourceProductionRecipe } from '@dino-park/shared';

/** Runtime numeric owner for the first ordinary-resource flow. */
export const EARLY_RESOURCE_CAPACITY = 100;
export const FUEL_DEPOT_TYPE_ID = 'production-fuel-depot';
export const METAL_WORKSHOP_TYPE_ID = 'production-metal-workshop';
export const FEED_FACTORY_TYPE_ID = 'production-feed-factory';
export const FEED_FACTORY_FIRST_HARVEST_FLAG = 'park-growth-feed-factory-first-harvest-v1';
export const FUEL_BUY_PRICE = 100;
export const EARLY_RESOURCES: Array<{
  id: EarlyResourceMaterial;
  name: string;
  buyPrice: number;
  bulkBuyPrice: number;
}> = [
  { id: 'wood', name: '목재', buyPrice: 20, bulkBuyPrice: 40 },
  { id: 'stone', name: '석재', buyPrice: 30, bulkBuyPrice: 60 },
  { id: 'metal', name: '금속', buyPrice: 80, bulkBuyPrice: 120 },
];

export const BASIC_PURCHASE_STOCK_LIMIT = 20;
const GRADUATED_MATERIAL_PRICES_PARK_LEVEL = 6;

export function getMaterialBulkBuyPrice(material: EarlyResourceMaterial, parkLevel: number) {
  return parkLevel >= GRADUATED_MATERIAL_PRICES_PARK_LEVEL
    ? EARLY_RESOURCES.find(({ id }) => id === material)?.bulkBuyPrice
    : undefined;
}

export function getMaterialPurchaseCost(
  buyPrice: number,
  bulkBuyPrice: number | undefined,
  stock: number,
  quantity: number,
) {
  if (quantity <= 0) return 0;
  if (bulkBuyPrice === undefined) return buyPrice * quantity;
  const atBasicPrice = Math.max(0, Math.min(quantity, BASIC_PURCHASE_STOCK_LIMIT - stock));
  return buyPrice * atBasicPrice + bulkBuyPrice * (quantity - atBasicPrice);
}

export const EARLY_PRODUCTION_RECIPES: Array<
  ResourceProductionRecipe & { buildingTypeId: string }
> = [
  {
    buildingTypeId: 'production-lumberyard',
    material: 'wood',
    batchQuantity: 20,
    batchCost: 200,
    batchSeconds: 300,
    maxLots: 3,
  },
  {
    buildingTypeId: 'production-quarry',
    material: 'stone',
    batchQuantity: 20,
    batchCost: 300,
    batchSeconds: 360,
    maxLots: 3,
  },
  {
    buildingTypeId: METAL_WORKSHOP_TYPE_ID,
    material: 'metal',
    batchQuantity: 10,
    batchCost: 0,
    batchSeconds: 600,
    maxLots: 3,
  },
  {
    buildingTypeId: FEED_FACTORY_TYPE_ID,
    material: 'feed',
    batchQuantity: 1,
    batchCost: 0,
    batchSeconds: 3600,
    maxLots: 4,
  },
  {
    buildingTypeId: FUEL_DEPOT_TYPE_ID,
    material: 'fuel',
    batchQuantity: 5,
    batchCost: 300,
    batchSeconds: 600,
    maxLots: 3,
  },
];

export function getEarlyProductionRecipe(typeId: string) {
  return EARLY_PRODUCTION_RECIPES.find((recipe) => recipe.buildingTypeId === typeId);
}

export function passiveProductionMaterial(typeId: string): 'metal' | 'feed' | undefined {
  if (typeId === FEED_FACTORY_TYPE_ID) return 'feed';
  if (typeId === METAL_WORKSHOP_TYPE_ID) return 'metal';
  return undefined;
}

export function getProductionDurationSeconds(
  recipe: Pick<ResourceProductionRecipe, 'batchSeconds' | 'timeReductionPercent'>,
  lots: number,
) {
  return Math.ceil((recipe.batchSeconds * lots * (100 - (recipe.timeReductionPercent ?? 0))) / 100);
}
