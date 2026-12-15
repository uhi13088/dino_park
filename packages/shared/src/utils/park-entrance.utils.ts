import { getBoundaryRectangleTiles } from './park-boundary.utils';
import { ownsParkTile, readParkParcelBounds } from './park-land.utils';

export const PARK_ENTRANCE_SIDES = ['bottom', 'right', 'top', 'left'] as const;
export type ParkEntranceSide = (typeof PARK_ENTRANCE_SIDES)[number];

type EntrancePlot = { x: number; y: number; width: number; height: number };

export function getParkEntranceSides(
  gridWidth: number,
  gridHeight: number,
  { x, y, width, height }: EntrancePlot,
): ParkEntranceSide[] {
  if (x < 0 || y < 0 || x + width > gridWidth || y + height > gridHeight) return [];

  const sides: ParkEntranceSide[] = [];
  if (y + height === gridHeight) sides.push('bottom');
  if (x + width === gridWidth) sides.push('right');
  if (y === 0) sides.push('top');
  if (x === 0) sides.push('left');
  return sides;
}

export function getParkLandEntranceSides(
  gridWidth: number,
  gridHeight: number,
  earlyParcel: unknown,
  plot: EntrancePlot,
  islandParcelIds: readonly string[] = [],
): ParkEntranceSide[] {
  const parcel = readParkParcelBounds(earlyParcel);
  if (!parcel && !islandParcelIds.length) return getParkEntranceSides(gridWidth, gridHeight, plot);
  const { x, y, width, height } = plot;
  const owns = (x: number, y: number) =>
    ownsParkTile(gridWidth, gridHeight, parcel, x, y, islandParcelIds);
  if (!getBoundaryRectangleTiles(plot).every((tile) => owns(tile.x, tile.y))) return [];

  const middleX = x + Math.floor(width / 2);
  const middleY = y + Math.floor(height / 2);
  const xs = Array.from({ length: width }, (_, offset) => x + offset);
  const ys = Array.from({ length: height }, (_, offset) => y + offset);
  const sides: ParkEntranceSide[] = [];
  if (owns(middleX, y - 1) && xs.every((column) => !owns(column, y + height))) sides.push('bottom');
  if (owns(x - 1, middleY) && ys.every((row) => !owns(x + width, row))) sides.push('right');
  if (owns(middleX, y + height) && xs.every((column) => !owns(column, y - 1))) sides.push('top');
  if (owns(x + width, middleY) && ys.every((row) => !owns(x - 1, row))) sides.push('left');
  return sides;
}

export function resolveParkEntranceSide(
  gridWidth: number,
  gridHeight: number,
  plot: EntrancePlot,
  preferredSide?: string | null,
): ParkEntranceSide | null {
  const sides = getParkEntranceSides(gridWidth, gridHeight, plot);
  return sides.find((side) => side === preferredSide) ?? sides[0] ?? null;
}
