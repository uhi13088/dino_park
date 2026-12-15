import {
  PARK_HABITAT_VIEWING,
  type BoundaryTile,
  type ParkHabitatViewing,
  type ParkHabitatViewingLevel,
} from '@dino-park/shared';
import { roadTileKey } from './park-road-state';

type Frontage = { tile: BoundaryTile; face: number };

export function readExhibitViewing(value: unknown): Map<string, ParkHabitatViewingLevel> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return new Map();
  return new Map(
    Object.entries(value).filter(
      (entry): entry is [string, ParkHabitatViewingLevel] =>
        entry[1] === 1 || entry[1] === 2 || entry[1] === 3,
    ),
  );
}

export function connectedViewingSpots(
  frontage: readonly Frontage[] | undefined,
  level: ParkHabitatViewingLevel,
): BoundaryTile[] {
  if (!frontage?.length) return [];
  if (level < 3) return [frontage[0].tile];
  // A corner can touch two sides. A second physical space still has to be available.
  for (const anchor of frontage) {
    const other = frontage.find(
      ({ face, tile }) => face !== anchor.face && roadTileKey(tile) !== roadTileKey(anchor.tile),
    );
    if (other) return [anchor.tile, other.tile];
  }
  return [];
}

export function activeExhibitViewing(
  frontage: readonly Frontage[] | undefined,
  level: ParkHabitatViewingLevel,
): ParkHabitatViewing | undefined {
  const spots = connectedViewingSpots(frontage, level);
  if (spots.length) return { level, spots };
  if (level === 3 && frontage?.[0]) return { level: 2, spots: [frontage[0].tile] };
}

export function localViewingCapacity(viewing: ParkHabitatViewing | undefined) {
  return viewing ? PARK_HABITAT_VIEWING.levels[viewing.level].capacity : 0;
}
