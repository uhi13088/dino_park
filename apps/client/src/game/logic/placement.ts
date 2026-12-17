import {
  AVIARY_ID,
  assessDinosaurCohabitation,
  aviaryShape,
  experimentalHybridEnvironmentForHabitat,
  exhibitFacilityPlan,
  getBuildingById,
  getDinosaurWelfareSpace,
  dinosaurWelfareProfile,
  habitatMatchesSpecies,
  resolveDinosaurSpecies,
} from '@dino-park/game-data';
import {
  DinosaurSize,
  habitatFootprintOffsets,
  type BoundaryTile,
  type BuildingResponse,
  type DinosaurResponse,
} from '@dino-park/shared';
import { gridToScreen } from '../engine/IsometricGrid';

type PendingDinosaur = Pick<
  DinosaurResponse,
  'id' | 'speciesId' | 'positionX' | 'positionY' | 'isInPark' | 'hybrid'
>;

export function buildingFootprint(
  building: Pick<BuildingResponse, 'typeId' | 'positionX' | 'positionY' | 'habitatTiles'>,
) {
  const { width, height } = getBuildingById(building.typeId)?.size ?? { width: 1, height: 1 };
  return habitatFootprintOffsets(width, height, building.habitatTiles ?? []).map(({ x, y }) => ({
    x: x + building.positionX,
    y: y + building.positionY,
  }));
}

export function footprintContains(building: BuildingResponse, tile: BoundaryTile) {
  return buildingFootprint(building).some(({ x, y }) => x === tile.x && y === tile.y);
}

/** Suggest a free compatible habitat cell, without changing saved placement or server validation. */
export function suggestDinosaurPlacement(
  dinosaur: PendingDinosaur,
  buildings: BuildingResponse[],
  dinosaurs: DinosaurResponse[],
  width: number,
  height: number,
  minX = 0,
  minY = 0,
) {
  const fallback = { x: dinosaur.positionX, y: dinosaur.positionY };
  if (dinosaur.isInPark) return fallback;
  const species = resolveDinosaurSpecies(dinosaur);
  const occupied = dinosaurs.filter((item) => item.isInPark && item.id !== dinosaur.id);
  const candidates: Array<{ x: number; y: number; affinity: number }> = [];
  for (const building of buildings) {
    if (building.status.toLowerCase() !== 'active' || !habitatMatchesSpecies(species, building))
      continue;
    const environment = experimentalHybridEnvironmentForHabitat(building.typeId) ?? 'land';
    const footprint = buildingFootprint(building);
    if (species && (environment !== 'land' || dinosaur.hybrid)) {
      const stage =
        building.typeId === AVIARY_ID ? aviaryShape(building.habitatTiles ?? []) : undefined;
      if (building.typeId === AVIARY_ID && !stage) continue;
      const residents = occupied.flatMap((resident) => {
        if (!footprint.some(({ x, y }) => x === resident.positionX && y === resident.positionY))
          return [];
        const item = resolveDinosaurSpecies(resident);
        return item
          ? [dinosaurWelfareProfile(item, resident.hybrid, environment, resident.id)]
          : [];
      });
      const capacity =
        exhibitFacilityPlan(building.typeId, building.level)?.capacity ??
        getBuildingById(building.typeId)?.baseStats.capacity;
      const assessment = assessDinosaurCohabitation({
        candidate: dinosaurWelfareProfile(species, dinosaur.hybrid, environment, dinosaur.id),
        environment,
        residents,
        availableSpace: stage?.flightPoints ?? footprint.length,
        occupantLimit: stage ? Math.min(stage.animalLimit, capacity ?? 0) : capacity,
        giantLimit: stage?.giantLimit,
        // The server checks usable cells, corner cuts and decorations before confirmation.
        hasGiantArea:
          footprint.length >= getDinosaurWelfareSpace(DinosaurSize.GIANT, 'land').minimum,
      });
      if (assessment.status === 'blocked') continue;
    }
    const affinity = dinosaur.hybrid?.affinity?.[environment] ?? 0;
    for (const { x, y } of footprint) {
      if (
        x < minX ||
        y < minY ||
        x >= width ||
        y >= height ||
        occupied.some((item) => item.positionX === x && item.positionY === y)
      )
        continue;
      const blocked = buildings.some((other) => {
        if (other.id === building.id) return false;
        return footprintContains(other, { x, y });
      });
      if (!blocked) candidates.push({ x, y, affinity });
    }
  }
  const occupiedPoints = occupied.map((item) => gridToScreen(item.positionX, item.positionY));
  const separation = (position: { x: number; y: number }) => {
    if (!occupiedPoints.length) return 0;
    const point = gridToScreen(position.x, position.y);
    return Math.min(...occupiedPoints.map(({ x, y }) => Math.hypot(point.x - x, point.y - y)));
  };
  candidates.sort(
    (a, b) =>
      b.affinity - a.affinity ||
      separation(b) - separation(a) ||
      Math.abs(a.x - fallback.x) +
        Math.abs(a.y - fallback.y) -
        Math.abs(b.x - fallback.x) -
        Math.abs(b.y - fallback.y),
  );
  const best = candidates[0];
  return best ? { x: best.x, y: best.y } : fallback;
}

export function aviaryOccupancy(
  building: BuildingResponse,
  dinosaurs: readonly DinosaurResponse[],
) {
  const tiles = new Set(buildingFootprint(building).map(({ x, y }) => x + ',' + y));
  const residents = dinosaurs.filter(
    (d) => d.isInPark && tiles.has(d.positionX + ',' + d.positionY),
  );
  const groups = new Map<string, { animal: DinosaurResponse; name: string; count: number }>();
  let used = 0,
    adequate = 0,
    giants = 0;
  for (const d of residents) {
    const species = resolveDinosaurSpecies(d);
    if (!species) continue;
    const group = groups.get(species.id);
    if (group) group.count++;
    else groups.set(species.id, { animal: d, name: species.nameKo, count: 1 });
    const { size } = dinosaurWelfareProfile(species, d.hybrid, 'flight', d.id);
    const space = getDinosaurWelfareSpace(size, 'flight');
    used += space.minimum;
    adequate += space.adequate;
    if (size === 'giant') giants++;
  }
  return {
    count: residents.length,
    used,
    adequate,
    giants,
    groups: [...groups.values()],
  };
}
