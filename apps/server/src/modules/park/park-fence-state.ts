import {
  getBoundaryCornerCutShape,
  ownsParkTile,
  type BoundaryCornerCut,
  type BoundaryTile,
  type ParkFenceLayout,
} from '@dino-park/shared';

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function readBoundaryCornerCut(value: unknown): BoundaryCornerCut | undefined {
  const cut = record(value);
  const tile = record(cut?.tile);
  const corner = cut?.corner;
  if (
    !tile ||
    typeof tile.x !== 'number' ||
    !Number.isSafeInteger(tile.x) ||
    typeof tile.y !== 'number' ||
    !Number.isSafeInteger(tile.y) ||
    (corner !== 'nw' && corner !== 'ne' && corner !== 'se' && corner !== 'sw')
  )
    return undefined;
  return { tile: { x: tile.x, y: tile.y }, corner };
}

function readCuts(value: unknown): BoundaryCornerCut[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const cut = readBoundaryCornerCut(entry);
    return cut ? [cut] : [];
  });
}

export function parkFenceLayout(value: unknown): ParkFenceLayout {
  const layout = record(value);
  return {
    perimeter: readCuts(layout?.perimeter),
    habitats: Object.fromEntries(
      Object.entries(record(layout?.habitats) ?? {}).map(([id, cuts]) => [id, readCuts(cuts)]),
    ),
  };
}

export function parkFenceCutTiles(value: unknown) {
  return readCuts(record(value)?.perimeter).map(({ tile }) => tile);
}

export function resizeParkFenceLayout(
  value: unknown,
  width: number,
  height: number,
  earlyParcel?: unknown,
  islandParcelIds?: readonly string[],
) {
  const layout = record(value);
  const perimeter = readCuts(layout?.perimeter);
  const inside = ({ x, y }: BoundaryTile) =>
    ownsParkTile(width, height, earlyParcel, x, y, islandParcelIds);
  const surviving = perimeter.filter(
    (cut) =>
      inside(cut.tile) && getBoundaryCornerCutShape(cut).sides.every((tile) => !inside(tile)),
  );
  return surviving.length < perimeter.length ? { ...layout, perimeter: surviving } : undefined;
}

export function habitatFenceCuts(value: unknown, habitatId: string) {
  return readCuts(record(record(value)?.habitats)?.[habitatId]);
}
