import { getBuildingById, SCOUT_REGIONS } from '@dino-park/game-data';
import { BuildingCategory, type ParkGrowthRouteId } from '@dino-park/shared';
import type { Building } from '@prisma/client';
import { personalExhibitVisitPrefix } from '../story/story-scene-gates';
import { discoverySite } from '../exploration/scout-discovery-id';
import {
  EXPANDED_HABITAT_OBSERVATION_FLAG,
  growthExpandedExhibitPrefix,
  growthPaidSpeciesPrefix,
  viewingGrowthFlagPrefix,
} from './park-growth-operations.logic';

export const growthFacilityFlagPrefix = 'park-growth-completed-';

export const goalReceiptId = (stage: number, id: string) =>
  stage <= 7 ? `park-${stage}-${id}` : `park-growth-${String(stage).padStart(2, '0')}-${id}`;

export const routeReceiptId = (stage: number, id: ParkGrowthRouteId) => `park-${stage}-route-${id}`;

export const growthExhibitEvidencePrefixes = [
  personalExhibitVisitPrefix,
  growthExpandedExhibitPrefix,
  growthPaidSpeciesPrefix,
  viewingGrowthFlagPrefix,
];

type GrowthBuilding = Pick<Building, 'typeId' | 'status' | 'level'>;

export function isGrowthFacility(typeId: string) {
  const type = getBuildingById(typeId);
  return type !== undefined && type.category !== BuildingCategory.DECORATION;
}

export function completedGrowthFacilityRank(building: GrowthBuilding) {
  if (!isGrowthFacility(building.typeId)) return 0;
  if (building.status === 'ACTIVE') return building.level;
  if (building.status === 'UPGRADING') return Math.max(0, building.level - 1);
  return 0;
}

export function countGrowthFacilityRanks(buildings: readonly GrowthBuilding[], flags: Set<string>) {
  const highest = new Map<string, number>();
  function rememberRank(typeId: string, level: number) {
    highest.set(typeId, Math.max(highest.get(typeId) ?? 0, level));
  }
  for (const building of buildings) {
    rememberRank(building.typeId, completedGrowthFacilityRank(building));
  }
  for (const flag of flags) {
    const receipt = /^park-growth-completed-(.+)-(\d+)-v1$/.exec(flag);
    if (receipt && isGrowthFacility(receipt[1])) rememberRank(receipt[1], Number(receipt[2]));
  }
  return [...highest.values()].reduce((sum, level) => sum + level, 0);
}

export function countGrowthExhibitAchievements(flags: Set<string>) {
  const count = [...flags].filter((flag) =>
    growthExhibitEvidencePrefixes.some((prefix) => flag.startsWith(prefix)),
  ).length;
  const hasSpecificExpansion = [...flags].some((flag) =>
    flag.startsWith(growthExpandedExhibitPrefix),
  );
  return count + Number(flags.has(EXPANDED_HABITAT_OBSERVATION_FLAG) && !hasSpecificExpansion);
}

const scoutSpots = new Map(
  SCOUT_REGIONS.flatMap(({ id: regionId, spots }) =>
    spots.map(({ id, missionIds }) => [id, { regionId, missionIds }] as const),
  ),
);

const openingMissions = new Set([
  'first-iguanodon-v1',
  'trike',
  'stego',
  'dna1',
  'dna2',
  'culture',
  'catalyst',
]);

export function isGrowthSurvey(missionId: string, spotId: string) {
  return (
    !!discoverySite(missionId, spotId) ||
    (!openingMissions.has(missionId) && !!scoutSpots.get(spotId)?.missionIds.includes(missionId))
  );
}

export function countGrowthSurveyReports(
  claimed: readonly { missionId: string; spotId: string; _count: { _all: number } }[],
) {
  const missions = new Map<string, number>();
  const regions = new Set<string>();
  for (const { missionId, spotId, _count } of claimed) {
    const spot = scoutSpots.get(spotId);
    if (_count._all < 1 || !spot || !isGrowthSurvey(missionId, spotId)) continue;
    missions.set(missionId, Math.min(2, (missions.get(missionId) ?? 0) + _count._all));
    regions.add(spot.regionId);
  }
  return {
    reports: [...missions.values()].reduce((sum, count) => sum + count, 0),
    regions: regions.size,
  };
}
