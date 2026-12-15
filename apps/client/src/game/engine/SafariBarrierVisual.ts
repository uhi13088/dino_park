import {
  getBoundaryCornerCutShape,
  type BoundaryCornerCut,
  type SafariBarrierSegment,
  type SafariTile,
} from '@dino-park/shared';
import { gridToScreen } from './IsometricGrid';

export const SECONDARY_FENCE_HEIGHT = 23;
export const SECONDARY_FENCE_COLOR = {
  base: 0x3e463b,
  rail: 0x9e9b77,
  post: 0x5f6958,
  cap: 0xe7bd63,
};

export function safariBarrierGeometry({
  from,
  to,
  axis,
}: Pick<SafariBarrierSegment, 'from' | 'to' | 'axis'>) {
  const midpoint = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const dx = axis === undefined ? (to.x - from.x) / 2 : 0.5;
  const dy = axis === undefined ? (to.y - from.y) / 2 : axis === 'horizontal' ? 0.5 : -0.5;
  const corners = [
    { x: midpoint.x - dy, y: midpoint.y + dx },
    { x: midpoint.x + dy, y: midpoint.y - dx },
  ] as const;
  const a = gridToScreen(corners[0].x, corners[0].y);
  const b = gridToScreen(corners[1].x, corners[1].y);
  const forward = a.x < b.x || (a.x === b.x && a.y <= b.y);
  return { midpoint, corners, left: forward ? a : b, right: forward ? b : a };
}

export function safariCornerTriangle(
  tile: SafariTile,
  shape: ReturnType<typeof getBoundaryCornerCutShape>,
) {
  const [a, b] = shape.sides;
  return [
    shape.start,
    shape.end,
    { x: tile.x - (a.x + b.x - 2 * tile.x) / 2, y: tile.y - (a.y + b.y - 2 * tile.y) / 2 },
  ] as const;
}

export function rectangleFenceOutline(
  bounds: { x: number; y: number; width: number; height: number },
  cuts: readonly BoundaryCornerCut[],
) {
  const { x, y, width, height } = bounds;
  const vertices = [
    { name: 'nw', tile: { x, y }, dx: -0.5, dy: -0.5 },
    { name: 'ne', tile: { x: x + width - 1, y }, dx: 0.5, dy: -0.5 },
    { name: 'se', tile: { x: x + width - 1, y: y + height - 1 }, dx: 0.5, dy: 0.5 },
    { name: 'sw', tile: { x, y: y + height - 1 }, dx: -0.5, dy: 0.5 },
  ] as const;
  return vertices.flatMap(({ name, tile, dx, dy }, index) => {
    const hasCut = cuts.some(
      (cut) => cut.corner === name && cut.tile.x === tile.x && cut.tile.y === tile.y,
    );
    if (!hasCut) return [{ x: tile.x + dx, y: tile.y + dy }];
    const { start, end } = getBoundaryCornerCutShape({ tile, corner: name });
    return index < 2 ? [start, end] : [end, start];
  });
}
