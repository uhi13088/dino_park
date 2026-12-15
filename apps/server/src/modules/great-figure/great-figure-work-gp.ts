import { GOLD_VAULT_ID, STARTER_PARK, getBuildingById, getTechnology } from '@dino-park/game-data';
import { BuildingCategory, getGreatFigureWorkPoints } from '@dino-park/shared';
import type { Prisma } from '@prisma/client';
import { isConnectedResearch } from '../research/technology-progress';
import { completedFigureBuildingLevel } from './great-figure-qualification';

type Construction = Parameters<typeof completedFigureBuildingLevel>[0];

const constructionSelect = {
  typeId: true,
  level: true,
  status: true,
  createdAt: true,
  completesAt: true,
} satisfies Prisma.BuildingSelect;
const suppliedBuildingTypes = new Set([
  ...STARTER_PARK.buildings.map(({ typeId }) => typeId),
  GOLD_VAULT_ID,
]);

export type WorkGpGrant = { key: string; points: number; track: 'research' | 'construction' };

export function constructionGpGrants(buildings: readonly Construction[], at: Date): WorkGpGrant[] {
  const highestByType = new Map<string, number>();
  for (const building of buildings) {
    const definition = getBuildingById(building.typeId);
    if (!definition || definition.category === BuildingCategory.DECORATION) continue;
    const level = Math.min(completedFigureBuildingLevel(building, at), definition.maxLevel);
    highestByType.set(building.typeId, Math.max(highestByType.get(building.typeId) ?? 0, level));
  }

  const grants: WorkGpGrant[] = [];
  for (const [typeId, highest] of highestByType) {
    const firstLevel = suppliedBuildingTypes.has(typeId) ? 2 : 1;
    for (let level = firstLevel; level <= highest; level += 1) {
      const points = getGreatFigureWorkPoints('construction', level);
      if (points > 0)
        grants.push({ key: `construction:${typeId}:${level}`, points, track: 'construction' });
    }
  }
  return grants;
}

export async function completedWorkGpGrants(
  tx: Prisma.TransactionClient,
  parkId: string,
  at: Date,
) {
  const [research, buildings] = await Promise.all([
    tx.parkTechnologyResearch.findMany({
      where: { parkId, completesAt: { lte: at } },
      select: { technologyId: true, level: true },
    }),
    tx.building.findMany({ where: { parkId }, select: constructionSelect }),
  ]);

  const grants = constructionGpGrants(buildings, at);
  for (const { technologyId, level } of research) {
    if (!isConnectedResearch(technologyId, level)) continue;
    const rank = getTechnology(technologyId)?.ranks.find((item) => item.level === level);
    if (!rank) continue;
    const points = getGreatFigureWorkPoints('research', rank.labLevel);
    if (points > 0)
      grants.push({ key: `research:${technologyId}:${level}`, points, track: 'research' });
  }
  return grants;
}
