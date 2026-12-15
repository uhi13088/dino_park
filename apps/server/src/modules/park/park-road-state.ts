import { MAX_GRID_SIZE, type BoundaryTile } from '@dino-park/shared';

export const MAX_ROAD_EDIT_TILES = MAX_GRID_SIZE * MAX_GRID_SIZE;
export const roadTileKey = ({ x, y }: BoundaryTile) => `${x},${y}`;

function readTile(value: unknown): BoundaryTile | undefined {
  if (!value || typeof value !== 'object') return;
  const { x, y } = value as Record<string, unknown>;
  if (
    typeof x !== 'number' ||
    !Number.isSafeInteger(x) ||
    typeof y !== 'number' ||
    !Number.isSafeInteger(y)
  )
    return;
  return { x, y };
}

export function readRoadEditTiles(value: unknown): BoundaryTile[] | null {
  if (!Array.isArray(value) || value.length > MAX_ROAD_EDIT_TILES) return null;
  const tiles = new Map<string, BoundaryTile>();
  for (const raw of value) {
    const tile = readTile(raw);
    if (!tile) return null;
    const id = roadTileKey(tile);
    if (tiles.has(id)) return null;
    tiles.set(id, tile);
  }
  return [...tiles.values()];
}

export function readParkRoadTiles(value: unknown): BoundaryTile[] | null {
  if (!Array.isArray(value)) return null;
  const tiles = new Map<string, BoundaryTile>();
  for (const raw of value) {
    const tile = readTile(raw);
    if (tile) tiles.set(roadTileKey(tile), tile);
  }
  return [...tiles.values()];
}
