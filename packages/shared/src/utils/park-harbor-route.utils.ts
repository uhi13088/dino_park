import type { ParkParcelBounds } from '../types/park-rides.types';
import {
  CRESCENT_BAY_PIER_ART,
  containsIslandLand,
  islandArtTile,
  projectIslandArt,
  type ParkIslandLayout,
} from './park-island.utils';

type Point = { x: number; y: number };

// The north bank of Crescent Bay, in the registered island artwork.
export function getIslandHarborPoints(layout: ParkIslandLayout = 'legacy') {
  return {
    landfall: projectIslandArt(CRESCENT_BAY_PIER_ART.landfall, layout),
    head: projectIslandArt(CRESCENT_BAY_PIER_ART.head, layout),
  };
}

export const { landfall: HARBOR_PIER_LANDFALL, head: HARBOR_PIER_HEAD } = getIslandHarborPoints();

export function interpolateHarborPoint(from: Point, to: Point, fraction: number): Point {
  return { x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction };
}

function outsidePlot(point: Point, plot: ParkParcelBounds) {
  // Leave room for the width of the footpath beside the fence.
  return (
    point.x < plot.x - 1.1 ||
    point.y < plot.y - 1.1 ||
    point.x > plot.x + plot.width + 0.1 ||
    point.y > plot.y + plot.height + 0.1
  );
}

function lineWalkable(from: Point, to: Point, walkable: (point: Point) => boolean): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) * 4));
  for (let step = 0; step <= steps; step++) {
    if (!walkable(interpolateHarborPoint(from, to, step / steps))) return false;
  }
  return true;
}

const steps = [
  { x: -1, y: 0 },
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
];
const pointKey = ({ x, y }: Point) => `${x},${y}`;

function nearestGridPoint(point: Point, walkable: (point: Point) => boolean): Point | null {
  const center = { x: Math.round(point.x), y: Math.round(point.y) };
  const candidates = [center, ...steps.map(({ x, y }) => ({ x: center.x + x, y: center.y + y }))];
  return candidates.find((candidate) => lineWalkable(point, candidate, walkable)) ?? null;
}

function findRoute(
  start: Point,
  end: Point,
  plots: readonly ParkParcelBounds[],
  layout: ParkIslandLayout,
): Point[] {
  const walkable = (point: Point) =>
    plots.every((plot) => outsidePlot(point, plot)) && containsIslandLand(point, layout);
  if (lineWalkable(start, end, walkable)) {
    const distance = Math.hypot(end.x - start.x, end.y - start.y);
    const bend = Math.min(4.8, distance / 6);
    if (bend < 1) return [end];
    const curve = Array.from({ length: 13 }, (_, index) => {
      const step = index / 12;
      const center = interpolateHarborPoint(start, end, step);
      const shift = Math.sin(Math.PI * step) ** 2 * bend;
      return {
        x: center.x + ((start.y - end.y) / distance) * shift,
        y: center.y + ((end.x - start.x) / distance) * shift,
      };
    });
    return curve.every((point, index) => !index || lineWalkable(curve[index - 1], point, walkable))
      ? [...curve.slice(1, -1), end]
      : [end];
  }

  const origin = nearestGridPoint(start, walkable);
  const target = nearestGridPoint(end, walkable);
  if (!origin || !target) return [];
  const minX = Math.floor(Math.min(start.x, end.x, ...plots.map((plot) => plot.x))) - 10;
  const minY = Math.floor(Math.min(start.y, end.y, ...plots.map((plot) => plot.y))) - 10;
  const maxX =
    Math.ceil(Math.max(start.x, end.x, ...plots.map((plot) => plot.x + plot.width))) + 10;
  const maxY =
    Math.ceil(Math.max(start.y, end.y, ...plots.map((plot) => plot.y + plot.height))) + 10;
  const targetKey = pointKey(target);
  const distanceToTarget = (point: Point) =>
    Math.abs(point.x - target.x) + Math.abs(point.y - target.y);
  const frontier = [{ point: origin, steps: 0, remaining: distanceToTarget(origin) }];
  const seen = new Map<string, { previous: Point | null; steps: number }>([
    [pointKey(origin), { previous: null, steps: 0 }],
  ]);

  while (frontier.length) {
    let best = 0;
    for (let candidate = 1; candidate < frontier.length; candidate++) {
      const a = frontier[candidate];
      const b = frontier[best];
      const difference = a.steps + a.remaining - (b.steps + b.remaining);
      if (difference < 0 || (difference === 0 && a.remaining < b.remaining)) best = candidate;
    }
    const [{ point, steps: stepsTaken }] = frontier.splice(best, 1);
    if (stepsTaken !== seen.get(pointKey(point))?.steps) continue;
    if (pointKey(point) === targetKey) {
      const path = [end];
      let previous: Point | null = point;
      while (previous) {
        path.push(previous);
        previous = seen.get(pointKey(previous))?.previous ?? null;
      }
      path.reverse();

      // Remove the tile stair-steps where the path can make a continuous bend.
      const waypoints: Point[] = [];
      let corner = start;
      for (let next = 0; next < path.length; next++) {
        if (lineWalkable(corner, path[next], walkable)) continue;
        corner = path[next - 1];
        waypoints.push(corner);
      }
      return [...waypoints, end];
    }

    for (const step of steps) {
      const next = { x: point.x + step.x, y: point.y + step.y };
      if (next.x < minX || next.x > maxX || next.y < minY || next.y > maxY) continue;
      const key = pointKey(next);
      const distance = stepsTaken + 1;
      if ((seen.get(key)?.steps ?? Infinity) <= distance || !lineWalkable(point, next, walkable))
        continue;
      seen.set(key, { previous: point, steps: distance });
      frontier.push({ point: next, steps: distance, remaining: distanceToTarget(next) });
    }
  }
  return [];
}

/** Follow the existing gate approach first, then join the fixed pier across dry land. */
export function getHarborTrail(
  gateApproach: readonly Point[],
  width: number,
  height: number,
  parcel: ParkParcelBounds | null,
  layout: ParkIslandLayout = 'legacy',
  extraOwnedBounds: readonly ParkParcelBounds[] = [],
): Point[] {
  const landfall = islandArtTile(CRESCENT_BAY_PIER_ART.landfall, layout);
  const plots = [{ x: 0, y: 0, width, height }, ...(parcel ? [parcel] : []), ...extraOwnedBounds];
  for (let length = Math.min(gateApproach.length, 4); length > 1; length--) {
    const continuation = findRoute(gateApproach[length - 1], landfall, plots, layout);
    if (continuation.length) return [...gateApproach.slice(0, length), ...continuation];
  }
  return [];
}
