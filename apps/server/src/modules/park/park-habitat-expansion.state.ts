import { HABITAT_EXPANSION_TYPES, type BoundaryTile } from '@dino-park/shared';

export function readHabitatExpansion(value: unknown) {
  const state =
    value && typeof value === 'object'
      ? (value as { revision?: unknown; purchasedByType?: Record<string, unknown> })
      : {};
  const purchasedByType: Record<string, number> = {};
  for (const typeId of HABITAT_EXPANSION_TYPES) {
    const paid = state.purchasedByType?.[typeId];
    if (typeof paid === 'number' && Number.isSafeInteger(paid) && paid > 0)
      purchasedByType[typeId] = paid;
  }
  const revision =
    typeof state.revision === 'number' &&
    Number.isSafeInteger(state.revision) &&
    state.revision >= 0
      ? state.revision
      : 0;
  return { revision, purchasedByType };
}

const key = ({ x, y }: BoundaryTile) => `${x},${y}`;
const neighbors = ({ x, y }: BoundaryTile) => [
  { x: x - 1, y },
  { x: x + 1, y },
  { x, y: y - 1 },
  { x, y: y + 1 },
];

function flood(first: BoundaryTile, allowed: (point: BoundaryTile) => boolean) {
  const seen = new Set([key(first)]);
  const queue = [first];
  for (let index = 0; index < queue.length; index++) {
    for (const tile of neighbors(queue[index])) {
      const id = key(tile);
      if (seen.has(id) || !allowed(tile)) continue;
      seen.add(id);
      queue.push(tile);
    }
  }
  return seen.size;
}

export function habitatFootprintIssue(tiles: BoundaryTile[]) {
  const occupied = new Set(tiles.map(key));
  if (occupied.size !== tiles.length) return '기본 서식지 안의 칸은 추가할 수 없어요.';
  if (flood(tiles[0], (tile) => occupied.has(key(tile))) !== tiles.length)
    return '울타리 변에 닿는 칸을 이어서 선택해주세요.';
  const minX = Math.min(...tiles.map(({ x }) => x)) - 1;
  const maxX = Math.max(...tiles.map(({ x }) => x)) + 1;
  const minY = Math.min(...tiles.map(({ y }) => y)) - 1;
  const maxY = Math.max(...tiles.map(({ y }) => y)) + 1;
  const exterior = flood(
    { x: minX, y: minY },
    (tile) =>
      tile.x >= minX &&
      tile.x <= maxX &&
      tile.y >= minY &&
      tile.y <= maxY &&
      !occupied.has(key(tile)),
  );
  if (exterior + occupied.size !== (maxX - minX + 1) * (maxY - minY + 1))
    return '울타리 안쪽에 둘러싸인 빈 칸을 채워주세요.';
  return null;
}
