import type { BoundaryTile } from '../types/park-boundary.types';
import type { ParkParcelBounds } from '../types/park-rides.types';
import { getIslandParcel } from './park-island-parcels.utils';

export function readParkParcelBounds(value: unknown): ParkParcelBounds | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const bounds = value as Partial<ParkParcelBounds>;
  const { x, y, width, height } = bounds;
  if (
    x === undefined ||
    y === undefined ||
    width === undefined ||
    height === undefined ||
    ![x, y, width, height].every(Number.isSafeInteger) ||
    x < 0 ||
    y < 0 ||
    width <= 0 ||
    height <= 0
  )
    return null;
  return bounds as ParkParcelBounds;
}

export function ownsParkTile(
  gridSizeX: number,
  gridSizeY: number,
  earlyParcel: unknown,
  x: number,
  y: number,
  islandParcelIds: readonly string[] = [],
) {
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) return false;
  if (x >= 0 && y >= 0 && x < gridSizeX && y < gridSizeY) return true;
  const firstParcel = readParkParcelBounds(earlyParcel);
  if (firstParcel && inPlot(firstParcel, x, y)) return true;
  return islandParcelIds.some((id) => {
    const parcel = getIslandParcel(id);
    return parcel !== undefined && inPlot(parcel.bounds, x, y);
  });
}

function inPlot(plot: ParkParcelBounds, x: number, y: number) {
  return x >= plot.x && y >= plot.y && x < plot.x + plot.width && y < plot.y + plot.height;
}

export function getParkOwnedPlots(
  gridSizeX: number,
  gridSizeY: number,
  earlyParcel: unknown,
  islandParcelIds: readonly string[] = [],
): ParkParcelBounds[] {
  const first = readParkParcelBounds(earlyParcel);
  return [
    { x: 0, y: 0, width: gridSizeX, height: gridSizeY },
    ...(first ? [first] : []),
    ...islandParcelIds.flatMap((id) => {
      const parcel = getIslandParcel(id);
      return parcel ? [parcel.bounds] : [];
    }),
  ];
}

export function getParkLandBounds(
  gridSizeX: number,
  gridSizeY: number,
  earlyParcel: unknown,
  islandParcelIds: readonly string[] = [],
): { width: number; height: number; minX?: number; minY?: number } {
  const plots = getParkOwnedPlots(gridSizeX, gridSizeY, earlyParcel, islandParcelIds);
  const bounds = {
    width: Math.max(...plots.map((plot) => plot.x + plot.width)),
    height: Math.max(...plots.map((plot) => plot.y + plot.height)),
  };
  return islandParcelIds.length
    ? {
        ...bounds,
        minX: Math.min(...plots.map((plot) => plot.x)),
        minY: Math.min(...plots.map((plot) => plot.y)),
      }
    : bounds;
}

export function getOwnedParkTiles(
  gridSizeX: number,
  gridSizeY: number,
  earlyParcel: unknown,
  islandParcelIds: readonly string[] = [],
): BoundaryTile[] {
  const tiles = new Map<string, BoundaryTile>();
  for (const plot of getParkOwnedPlots(gridSizeX, gridSizeY, earlyParcel, islandParcelIds)) {
    for (let x = plot.x; x < plot.x + plot.width; x++) {
      for (let y = plot.y; y < plot.y + plot.height; y++) {
        tiles.set(`${x},${y}`, { x, y });
      }
    }
  }
  return [...tiles.values()];
}
