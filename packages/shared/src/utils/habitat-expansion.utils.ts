import type { BoundaryTile } from '../types/park-boundary.types';
import { getBoundaryRectangleTiles } from './park-boundary.utils';

export const HABITAT_EXPANSION_LEVEL = 10;
export const MAX_HABITAT_EXPANSION_TILES = 4096;

export const HABITAT_EXPANSION_TYPES: readonly string[] = [
  'habitat-grassland',
  'habitat-forest',
  'habitat-carnivore',
  'habitat-hybrid-zone',
  'habitat-desert',
  'habitat-volcanic',
  'habitat-glacier',
  'habitat-pterosaur-dome',
  'habitat-marine-aquarium',
];

export function habitatCanExpand(typeId: string) {
  return HABITAT_EXPANSION_TYPES.includes(typeId);
}

export function habitatFootprintOffsets(
  width: number,
  height: number,
  extraTiles: readonly BoundaryTile[] = [],
) {
  return [...getBoundaryRectangleTiles({ x: 0, y: 0, width, height }), ...extraTiles];
}

export function readHabitatExpansionOffsets(value: unknown): BoundaryTile[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_HABITAT_EXPANSION_TILES) return undefined;
  const seen = new Set<string>();
  const tiles: BoundaryTile[] = [];
  for (const point of value) {
    if (!point || typeof point !== 'object') return undefined;
    const { x, y } = point as Partial<BoundaryTile>;
    if (
      typeof x !== 'number' ||
      typeof y !== 'number' ||
      !Number.isSafeInteger(x) ||
      !Number.isSafeInteger(y) ||
      Math.abs(x) >= MAX_HABITAT_EXPANSION_TILES ||
      Math.abs(y) >= MAX_HABITAT_EXPANSION_TILES
    )
      return undefined;
    const key = `${x},${y}`;
    if (seen.has(key)) return undefined;
    seen.add(key);
    tiles.push({ x, y });
  }
  return tiles.sort((a, b) => a.y - b.y || a.x - b.x);
}

export function habitatExpansionGold(ownedTiles: number, requiredTiles: number) {
  const total = (tiles: number) =>
    Math.min(tiles, 3) * 600 +
    Math.min(Math.max(0, tiles - 3), 4) * 1200 +
    Math.max(0, tiles - 7) * 1600;
  return Math.max(0, total(requiredTiles) - total(ownedTiles));
}
