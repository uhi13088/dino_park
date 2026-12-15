import { INITIAL_GRID_SIZE } from '../constants/balance.constants';
import type { BoundaryTile } from '../types/park-boundary.types';
import type { ParkParcelBounds } from '../types/park-rides.types';
import {
  DEFAULT_PARK_ISLAND_LAYOUT,
  getIslandCoast,
  getIslandLandArea,
  isIslandParcelDry,
  projectIslandTile,
  type ParkIslandLayout,
} from './park-island.utils';

export const PARK_ISLAND_REGIONS = {
  'crescent-bay': '초승달 만',
  'fern-forest': '고사리 숲',
  'central-meadow': '중앙 초원',
  'layered-ridge': '층층 암릉',
  'waterfall-mouth': '폭포 물목',
} as const;

export type ParkIslandRegion = keyof typeof PARK_ISLAND_REGIONS;

export type IslandParcel = Readonly<{
  id: string;
  name: string;
  region: ParkIslandRegion;
  bounds: Readonly<ParkParcelBounds>;
  /** Tile coordinates of the visual center, including half tiles. */
  center: Readonly<BoundaryTile>;
  tileCount: number;
}>;

type AxisSpan = { start: number; length: number };
type Candidate = {
  bounds: ParkParcelBounds;
  center: BoundaryTile;
  artCenter: BoundaryTile;
  region: ParkIslandRegion;
  column: number;
  row: number;
};

const starter = { x: 0, y: 0, width: INITIAL_GRID_SIZE, height: INITIAL_GRID_SIZE };
const directions = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
const regionDestinations: ReadonlyArray<{ region: ParkIslandRegion; point: BoundaryTile }> = [
  { region: 'fern-forest', point: { x: 428, y: 273 } },
  { region: 'central-meadow', point: { x: 912, y: 424 } },
  { region: 'layered-ridge', point: { x: 1127, y: 290 } },
  { region: 'waterfall-mouth', point: { x: 1295, y: 419 } },
  { region: 'waterfall-mouth', point: { x: 1370, y: 590 } },
];

function axisSpans(minimum: number, maximum: number, farSize: number): AxisSpan[] {
  const nearSize = 8;
  const nearDistance = nearSize * 3;
  const spans: AxisSpan[] = [];
  for (let start = 0; start > minimum; ) {
    const length = start > -nearDistance ? nearSize : farSize;
    start -= length;
    spans.unshift({ start, length });
  }
  const starterSpan = Math.ceil(INITIAL_GRID_SIZE / 3);
  for (let start = 0; start < INITIAL_GRID_SIZE; start += starterSpan) {
    spans.push({ start, length: Math.min(starterSpan, INITIAL_GRID_SIZE - start) });
  }
  for (let start = INITIAL_GRID_SIZE; start <= maximum; ) {
    const length = start < INITIAL_GRID_SIZE + nearDistance ? nearSize : farSize;
    spans.push({ start, length });
    start += length;
  }
  return spans;
}

function islandRegion({ x, y }: BoundaryTile): ParkIslandRegion {
  if (x < 550 && y >= 435) return 'crescent-bay';
  if (x < 730 && y < 410) return 'fern-forest';
  if (x > 1235) return 'waterfall-mouth';
  if (x > 745 && y < 329) return 'layered-ridge';
  return 'central-meadow';
}

function isReservedArtPoint({ x, y }: BoundaryTile): boolean {
  // Leave the pier approach outside the gate, and keep the cliffs and cascade unbuilt.
  const arrival = x >= 320 && x <= 515 && y >= 514 && y <= 592;
  const ridgeFace = x > 825 && x < 1490 && y < 235 && y > 70;
  const cascade =
    (x > 1350 && x < 1615 && y >= 336 && y < 562) || (x > 1415 && x < 1615 && y > 230 && y < 336);
  const forestCanopy = (x < 255 && y >= 150 && y < 420) || (x > 180 && x < 825 && y < 202);
  return arrival || ridgeFace || cascade || forestCanopy;
}

function isPurchasable(bounds: ParkParcelBounds, layout: ParkIslandLayout): boolean {
  if (!isIslandParcelDry(bounds, layout)) return false;
  for (let x = bounds.x - 0.5; x <= bounds.x + bounds.width - 0.5; x += 0.5) {
    for (let y = bounds.y - 0.5; y <= bounds.y + bounds.height - 0.5; y += 0.5) {
      if (isReservedArtPoint(projectIslandTile({ x, y }, layout))) return false;
    }
  }
  return true;
}

function overlaps(a: ParkParcelBounds, b: ParkParcelBounds): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function sharesSide(a: ParkParcelBounds, b: ParkParcelBounds): boolean {
  const xOverlap = a.x < b.x + b.width && b.x < a.x + a.width;
  const yOverlap = a.y < b.y + b.height && b.y < a.y + a.height;
  return (
    (xOverlap && (a.y + a.height === b.y || b.y + b.height === a.y)) ||
    (yOverlap && (a.x + a.width === b.x || b.x + b.width === a.x))
  );
}

function key(column: number, row: number): string {
  return `${column}:${row}`;
}

function createCandidates(layout: ParkIslandLayout): Map<string, Candidate> {
  const coast = getIslandCoast(layout);
  const farSize = layout === DEFAULT_PARK_ISLAND_LAYOUT ? 8 : 24;
  const columns = axisSpans(
    Math.min(...coast.map(({ x }) => x)),
    Math.max(...coast.map(({ x }) => x)),
    farSize,
  );
  const rows = axisSpans(
    Math.min(...coast.map(({ y }) => y)),
    Math.max(...coast.map(({ y }) => y)),
    farSize,
  );
  const candidates = new Map<string, Candidate>();
  for (const [column, x] of columns.entries()) {
    for (const [row, y] of rows.entries()) {
      const bounds = { x: x.start, y: y.start, width: x.length, height: y.length };
      if (overlaps(bounds, starter) || !isPurchasable(bounds, layout)) continue;
      const center = { x: x.start + (x.length - 1) / 2, y: y.start + (y.length - 1) / 2 };
      const artCenter = projectIslandTile(center, layout);
      candidates.set(key(column, row), {
        bounds,
        center,
        artCenter,
        column,
        row,
        region: islandRegion(artCenter),
      });
    }
  }
  return candidates;
}

function reachFromStarter(candidates: ReadonlyMap<string, Candidate>) {
  const reached = [...candidates.values()].filter(({ bounds }) => sharesSide(bounds, starter));
  const previous = new Map<Candidate, Candidate | null>(
    reached.map((candidate) => [candidate, null]),
  );
  for (let index = 0; index < reached.length; index++) {
    const current = reached[index];
    for (const [dx, dy] of directions) {
      const neighbor = candidates.get(key(current.column + dx, current.row + dy));
      if (!neighbor || previous.has(neighbor)) continue;
      previous.set(neighbor, current);
      reached.push(neighbor);
    }
  }
  return { reached, previous };
}

function selectTerritory(layout: ParkIslandLayout): Candidate[] {
  const { reached, previous } = reachFromStarter(createCandidates(layout));
  const selected = new Set<Candidate>();
  let selectedArea = starter.width * starter.height;

  function add(candidate: Candidate): void {
    if (selected.has(candidate)) return;
    const parent = previous.get(candidate);
    if (parent) add(parent);
    selected.add(candidate);
    selectedArea += candidate.bounds.width * candidate.bounds.height;
  }

  function includeRegion(region: ParkIslandRegion, target: BoundaryTile): void {
    let nearest: Candidate | undefined;
    let distance = Infinity;
    for (const candidate of reached) {
      if (candidate.region !== region) continue;
      const { x, y } = candidate.artCenter;
      const currentDistance = (x - target.x) ** 2 + (y - target.y) ** 2;
      if (currentDistance >= distance) continue;
      nearest = candidate;
      distance = currentDistance;
    }
    if (nearest) add(nearest);
  }

  for (const { region, point } of regionDestinations) includeRegion(region, point);

  const areaTarget = getIslandLandArea(layout) / 2;
  for (const candidate of reached) {
    if (selectedArea + (candidate.bounds.width * candidate.bounds.height) / 2 > areaTarget) break;
    add(candidate);
  }
  return [...selected];
}

function createIslandParcelCatalog(layout: ParkIslandLayout): readonly IslandParcel[] {
  const countByRegion = new Map<ParkIslandRegion, number>();
  return Object.freeze(
    selectTerritory(layout).map(({ bounds, center, region }) => {
      const order = (countByRegion.get(region) ?? 0) + 1;
      countByRegion.set(region, order);
      return Object.freeze({
        id: `${layout}:${bounds.x}:${bounds.y}`,
        name: `${PARK_ISLAND_REGIONS[region]} ${order}`,
        region,
        bounds: Object.freeze(bounds),
        center: Object.freeze(center),
        tileCount: bounds.width * bounds.height,
      });
    }),
  );
}

const catalogs = new Map<ParkIslandLayout, readonly IslandParcel[]>();
const parcelsById = new Map<string, IslandParcel>();

export function getIslandParcelCatalog(
  layout: ParkIslandLayout = DEFAULT_PARK_ISLAND_LAYOUT,
): readonly IslandParcel[] {
  const cached = catalogs.get(layout);
  if (cached) return cached;
  const catalog = createIslandParcelCatalog(layout);
  catalogs.set(layout, catalog);
  for (const parcel of catalog) parcelsById.set(parcel.id, parcel);
  return catalog;
}

export function getIslandParcel(id: string): IslandParcel | undefined {
  const layout = id.split(':', 1)[0];
  if (layout !== 'legacy' && layout !== DEFAULT_PARK_ISLAND_LAYOUT) return undefined;
  getIslandParcelCatalog(layout);
  return parcelsById.get(id);
}

function isCoveredByLand(bounds: ParkParcelBounds, land: readonly ParkParcelBounds[]): boolean {
  for (let x = bounds.x; x < bounds.x + bounds.width; x++) {
    for (let y = bounds.y; y < bounds.y + bounds.height; y++) {
      if (
        !land.some(
          (plot) =>
            x >= plot.x && y >= plot.y && x < plot.x + plot.width && y < plot.y + plot.height,
        )
      ) {
        return false;
      }
    }
  }
  return true;
}

export function getAdjacentIslandParcels(
  ownedIds: readonly string[],
  land: readonly ParkParcelBounds[] = [starter],
  layout: ParkIslandLayout = DEFAULT_PARK_ISLAND_LAYOUT,
): readonly IslandParcel[] {
  const owned = new Set(ownedIds);
  const plots = [...land];
  for (const id of owned) {
    const parcel = getIslandParcel(id);
    if (parcel) plots.push(parcel.bounds);
  }
  return getIslandParcelCatalog(layout).filter(
    ({ id, bounds }) =>
      !owned.has(id) &&
      plots.some((plot) => sharesSide(bounds, plot) || overlaps(bounds, plot)) &&
      !isCoveredByLand(bounds, plots),
  );
}
