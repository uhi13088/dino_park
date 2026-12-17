import type { BoundaryTile } from '../types/park-boundary.types';
import type { ParkParcelBounds } from '../types/park-rides.types';
import type { IslandParcel } from './park-island-parcels.utils';

export const PARK_BRANCH_ROAD = {
  goldPerTile: 200,
  secondsPerTile: 120,
} as const;

export interface ParkBranchRoad {
  /** The two terminal tiles are inside the parks and are not billed. */
  start: BoundaryTile;
  end: BoundaryTile;
  tiles: BoundaryTile[];
  length: number;
  cost: number;
  seconds: number;
}

const directions = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
type Step = { tile: BoundaryTile; previous?: Step };

function eachTile(b: ParkParcelBounds, visit: (x: number, y: number) => void) {
  for (let x = b.x; x < b.x + b.width; x++) {
    for (let y = b.y; y < b.y + b.height; y++) visit(x, y);
  }
}

// A blocked edge must not turn an adjacent plot into a remote branch.
function touches(a: ParkParcelBounds, b: ParkParcelBounds): boolean {
  const dx = Math.max(0, a.x - (b.x + b.width - 1), b.x - (a.x + a.width - 1));
  const dy = Math.max(0, a.y - (b.y + b.height - 1), b.y - (a.y + a.height - 1));
  return dx + dy <= 1;
}

function quote(last: Step, end: BoundaryTile): ParkBranchRoad {
  const tiles: BoundaryTile[] = [];
  let step = last;
  while (step.previous) {
    tiles.push({ ...step.tile });
    step = step.previous;
  }
  tiles.reverse();
  return {
    start: { ...step.tile },
    end: { ...end },
    tiles,
    length: tiles.length,
    cost: tiles.length * PARK_BRANCH_ROAD.goldPerTile,
    seconds: tiles.length * PARK_BRANCH_ROAD.secondsPerTile,
  };
}

/** One breadth-first search from the entire main park, including its expansions.
 * Only catalog land is traversable. Crossing a lot never grants ownership. */
export function getParkBranchRoads(
  origins: readonly ParkParcelBounds[],
  lots: readonly IslandParcel[],
  blocked: readonly BoundaryTile[] = [],
): Map<string, ParkBranchRoad> {
  const remaining = new Map<string, string>();
  const excluded = new Set<string>();
  for (const lot of lots) {
    if (origins.some((origin) => touches(origin, lot.bounds))) excluded.add(lot.id);
    eachTile(lot.bounds, (x, y) => remaining.set(`${x},${y}`, lot.id));
  }

  const visited = new Set(blocked.map(({ x, y }) => `${x},${y}`));
  const queue: Step[] = [];
  for (const origin of origins) {
    eachTile(origin, (x, y) => {
      const key = `${x},${y}`;
      if (visited.has(key)) return;
      visited.add(key);
      queue.push({ tile: { x, y } });
    });
  }
  for (const key of visited) remaining.delete(key);

  const roads = new Map<string, ParkBranchRoad>();
  for (let i = 0; i < queue.length; i++) {
    const previous = queue[i];
    for (const [dx, dy] of directions) {
      const x = previous.tile.x + dx;
      const y = previous.tile.y + dy;
      const key = `${x},${y}`;
      const id = remaining.get(key);
      if (id === undefined) continue;
      remaining.delete(key);
      const tile = { x, y };
      queue.push({ tile, previous });
      if (!excluded.has(id) && !roads.has(id)) roads.set(id, quote(previous, tile));
    }
  }
  return roads;
}
