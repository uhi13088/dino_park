import type { BoundaryCornerCut, BoundaryTile } from '../types/park-boundary.types';

const corners = {
  nw: {
    axis: 'horizontal',
    sides: [
      { x: 0, y: -1 },
      { x: -1, y: 0 },
    ],
  },
  ne: {
    axis: 'vertical',
    sides: [
      { x: 0, y: -1 },
      { x: 1, y: 0 },
    ],
  },
  se: {
    axis: 'horizontal',
    sides: [
      { x: 0, y: 1 },
      { x: 1, y: 0 },
    ],
  },
  sw: {
    axis: 'vertical',
    sides: [
      { x: 0, y: 1 },
      { x: -1, y: 0 },
    ],
  },
} as const;

const key = ({ x, y }: BoundaryTile) => `${x},${y}`;

export function getBoundaryCornerCutShape({ tile, corner }: BoundaryCornerCut) {
  const { axis, sides } = corners[corner];
  const adjacent = ({ x, y }: BoundaryTile) => ({ x: tile.x + x, y: tile.y + y });
  const dy = axis === 'horizontal' ? -0.5 : 0.5;
  return {
    axis,
    sides: [adjacent(sides[0]), adjacent(sides[1])] as const,
    start: { x: tile.x - 0.5, y: tile.y - dy },
    end: { x: tile.x + 0.5, y: tile.y + dy },
  };
}

export function getBoundaryRectangleTiles({
  x,
  y,
  width,
  height,
}: BoundaryTile & { width: number; height: number }): BoundaryTile[] {
  return Array.from({ length: height }, (_, row) =>
    Array.from({ length: width }, (_, column) => ({ x: x + column, y: y + row })),
  ).flat();
}

export function getBoundaryCornerCutsIssue(
  cuts: readonly BoundaryCornerCut[],
  boundaryTiles: readonly BoundaryTile[],
  unavailableTiles: readonly BoundaryTile[] = [],
): string | null {
  if (!cuts.length) return null;
  const tiles = new Set(boundaryTiles.map(key));
  const unavailable = new Set(unavailableTiles.map(key));
  const seen = new Set<string>();
  for (const cut of cuts) {
    const id = key(cut.tile);
    if (!Object.hasOwn(corners, cut.corner) || !tiles.has(id) || seen.has(id))
      return '울타리의 서로 다른 바깥 모서리를 골라주세요.';
    const { sides } = getBoundaryCornerCutShape(cut);
    if (sides.some((tile) => tiles.has(key(tile))))
      return '바깥으로 드러난 울타리 두 변이 만나는 곳만 자를 수 있어요.';
    if (unavailable.has(id)) return '공룡·시설·장식과 겹치는 모서리는 바꿀 수 없어요.';
    seen.add(id);
  }
  return null;
}

export function getBoundaryFloorArea(
  tiles: readonly BoundaryTile[],
  cuts: readonly BoundaryCornerCut[] = [],
) {
  return tiles.length - cuts.length * 0.5;
}

export function getPathDiagonalShoulders(
  from: BoundaryTile,
  to: BoundaryTile,
): [BoundaryTile, BoundaryTile] | [] {
  if (Math.abs(from.x - to.x) !== 1 || Math.abs(from.y - to.y) !== 1) return [];
  return [
    { x: to.x, y: from.y },
    { x: from.x, y: to.y },
  ];
}
