import { habitatMatchesSpecies } from '@dino-park/game-data';
import { getBuildingById, resolveDinosaurSpecies } from '@dino-park/game-data';
import {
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

function footprintContains(building: BuildingResponse, tile: BoundaryTile) {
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
  const candidates: Array<{ x: number; y: number }> = [];
  for (const building of buildings) {
    if (building.status.toLowerCase() !== 'active' || !habitatMatchesSpecies(species, building))
      continue;
    for (const { x, y } of buildingFootprint(building)) {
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
      if (!blocked) candidates.push({ x, y });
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
      separation(b) - separation(a) ||
      Math.abs(a.x - fallback.x) +
        Math.abs(a.y - fallback.y) -
        Math.abs(b.x - fallback.x) -
        Math.abs(b.y - fallback.y),
  );
  return candidates[0] ?? fallback;
}
