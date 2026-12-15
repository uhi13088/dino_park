import { researchAt, effectOf, type ResearchHistory } from '@dino-park/game-data';
import {
  EARLY_RESOURCE_CAPACITY,
  GOLD_VAULT_ID,
  RESEARCH_FACILITY_UPGRADES,
  RESEARCH_STORAGE_ID,
  getResearchFacilityUpgrade,
} from '@dino-park/game-data';
import { PARK_ADMISSION } from '@dino-park/shared';
import type { Building, Prisma } from '@prisma/client';
import { completionTime } from '../park/park-admission.logic';

const storageIds = [GOLD_VAULT_ID, RESEARCH_STORAGE_ID];
type StorageBuilding = Pick<Building, 'typeId' | 'level' | 'status' | 'createdAt' | 'completesAt'>;

export const MAX_MATERIAL_STORAGE = Math.max(
  ...RESEARCH_FACILITY_UPGRADES[RESEARCH_STORAGE_ID].map(({ effect }) => effect),
);

export function getStorageLimits(
  buildings: readonly StorageBuilding[],
  at = Date.now(),
  history?: ResearchHistory,
) {
  let goldCapacity: number = PARK_ADMISSION.baseGoldCapacity;
  let capacityPerMaterial: number = EARLY_RESOURCE_CAPACITY;
  let vault = false,
    warehouse = false;
  for (const building of buildings) {
    if (!storageIds.includes(building.typeId) || building.createdAt.getTime() > at) continue;
    const completed = building.status === 'ACTIVE' || (completionTime(building) ?? Infinity) <= at;
    const level = completed
      ? building.level
      : building.status === 'UPGRADING'
        ? building.level - 1
        : 0;
    const capacity = getResearchFacilityUpgrade(building.typeId, level)?.effect;
    if (capacity === undefined) continue;
    if (building.typeId === GOLD_VAULT_ID) {
      vault = true;
      goldCapacity = Math.max(goldCapacity, capacity);
    } else {
      warehouse = true;
      capacityPerMaterial = Math.max(capacityPerMaterial, capacity);
    }
  }
  const levels = researchAt(history, at);
  if (vault)
    goldCapacity = Math.floor((goldCapacity * (100 + effectOf(levels, 'ops-finance'))) / 100);
  if (warehouse)
    capacityPerMaterial = Math.floor(
      (capacityPerMaterial * (100 + effectOf(levels, 'ops-storage'))) / 100,
    );
  return { goldCapacity, capacityPerMaterial };
}

export async function getParkStorageLimits(
  tx: Prisma.TransactionClient,
  parkId: string,
  now: Date,
) {
  const buildings = await tx.building.findMany({
    where: { parkId, typeId: { in: storageIds } },
    select: { typeId: true, level: true, status: true, createdAt: true, completesAt: true },
  });
  const history = await tx.parkTechnologyResearch.findMany({
    where: {
      parkId,
      technologyId: { in: ['ops-finance', 'ops-storage'] },
      completesAt: { lte: now },
    },
    select: { technologyId: true, level: true, completesAt: true },
  });
  return getStorageLimits(buildings, now.getTime(), history);
}
