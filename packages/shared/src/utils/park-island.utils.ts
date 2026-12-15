import type { ParkParcelBounds } from '../types/park-rides.types';

type Point = { x: number; y: number };
type CoastEdge = { start: Point; end: Point };

export type ParkIslandLayout = 'legacy' | 'crescent-v2';
export const DEFAULT_PARK_ISLAND_LAYOUT: ParkIslandLayout = 'crescent-v2';

const islandArt = {
  width: 1816,
  height: 866,
  registrations: {
    legacy: { gridOrigin: { x: 345, y: 503 }, pixelsPerWorld: 0.056 },
    // Preserve the 20×20 rules and put the bay-side clearing on the scale in the approved art.
    'crescent-v2': { gridOrigin: { x: 245, y: 493 }, pixelsPerWorld: 0.18 },
  },
} as const;

export const CRESCENT_BAY_PIER_ART = {
  landfall: { x: 419, y: 573 },
  head: { x: 404, y: 593 },
} as const;

export function getIslandArtFrame(layout: ParkIslandLayout = 'legacy') {
  const { gridOrigin, pixelsPerWorld } = islandArt.registrations[layout];
  return {
    x: -gridOrigin.x / pixelsPerWorld,
    y: -gridOrigin.y / pixelsPerWorld,
    width: islandArt.width / pixelsPerWorld,
    height: islandArt.height / pixelsPerWorld,
  };
}

export const islandArtFrame = Object.freeze(getIslandArtFrame());

export function projectIslandArt(point: Point, layout: ParkIslandLayout = 'legacy'): Point {
  const { gridOrigin, pixelsPerWorld } = islandArt.registrations[layout];
  return {
    x: (point.x - gridOrigin.x) / pixelsPerWorld,
    y: (point.y - gridOrigin.y) / pixelsPerWorld,
  };
}

export function islandArtTile(point: Point, layout: ParkIslandLayout = 'legacy'): Point {
  const world = projectIslandArt(point, layout);
  const span = world.x / 32;
  const depth = world.y / 16;
  return { x: (span - depth) / 2, y: (span + depth) / 2 };
}

export function projectIslandTile(tile: Point, layout: ParkIslandLayout = 'legacy'): Point {
  const { gridOrigin, pixelsPerWorld } = islandArt.registrations[layout];
  return {
    x: gridOrigin.x + (tile.x + tile.y) * 32 * pixelsPerWorld,
    y: gridOrigin.y + (tile.y - tile.x) * 16 * pixelsPerWorld,
  };
}

// Main shoreline at ground level. The arch over the bay and the cliff tops
// overhang this line in the landscape artwork.
const coastKnots = [
  { x: 64, y: 261 },
  { x: 99, y: 212 },
  { x: 155, y: 169 },
  { x: 300, y: 121 },
  { x: 456, y: 111 },
  { x: 600, y: 135 },
  { x: 775, y: 132 },
  { x: 912, y: 111 },
  { x: 985, y: 78 },
  { x: 1120, y: 106 },
  { x: 1279, y: 142 },
  { x: 1388, y: 212 },
  { x: 1522, y: 217 },
  { x: 1630, y: 164 },
  { x: 1707, y: 172 },
  { x: 1757, y: 231 },
  { x: 1698, y: 287 },
  { x: 1562, y: 334 },
  { x: 1575, y: 359 },
  { x: 1683, y: 385 },
  { x: 1733, y: 442 },
  { x: 1705, y: 492 },
  { x: 1628, y: 523 },
  { x: 1523, y: 564 },
  { x: 1531, y: 613 },
  { x: 1455, y: 646 },
  { x: 1341, y: 685 },
  { x: 1200, y: 712 },
  { x: 1091, y: 731 },
  { x: 1005, y: 767 },
  { x: 865, y: 786 },
  { x: 742, y: 780 },
  { x: 650, y: 757 },
  { x: 698, y: 719 },
  { x: 666, y: 674 },
  { x: 605, y: 629 },
  { x: 527, y: 600 },
  { x: 429, y: 579 },
  { x: 331, y: 578 },
  { x: 247, y: 607 },
  { x: 210, y: 585 },
  { x: 166, y: 535 },
  { x: 100, y: 500 },
  { x: 68, y: 452 },
  { x: 50, y: 384 },
  { x: 58, y: 325 },
];

function blendKnot(a: number, b: number, c: number, d: number, t: number) {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * b - a - 3 * c + d)));
}

const knotCount = coastKnots.length;
const knotAt = (index: number) => coastKnots[(index + knotCount) % knotCount];
const coastArt = coastKnots.flatMap((b, index) => {
  const a = knotAt(index - 1);
  const c = knotAt(index + 1);
  const d = knotAt(index + 2);
  const start = islandArtTile(b);
  const end = islandArtTile(c);
  // Both registrations use the same traced shoreline.
  const steps = Math.ceil(Math.hypot(end.x - start.x, end.y - start.y) / 1.15);
  return Array.from({ length: steps }, (_, step) => ({
    x: blendKnot(a.x, b.x, c.x, d.x, step / steps),
    y: blendKnot(a.y, b.y, c.y, d.y, step / steps),
  }));
});

function createCoast(layout: ParkIslandLayout) {
  const path = coastArt.map((point) => islandArtTile(point, layout));
  const bands = new Map<number, CoastEdge[]>();
  let area = 0;
  for (const [index, start] of path.entries()) {
    const end = path[(index + 1) % path.length];
    area += start.x * end.y - end.x * start.y;
    const first = Math.floor(Math.min(start.y, end.y));
    const last = Math.floor(Math.max(start.y, end.y));
    const edge = { start, end };
    for (let band = first; band <= last; band++) {
      const edges = bands.get(band);
      if (edges) edges.push(edge);
      else bands.set(band, [edge]);
    }
  }
  return { path, bands, landArea: Math.abs(area) / 2 };
}

const coastByLayout = {
  legacy: createCoast('legacy'),
  'crescent-v2': createCoast('crescent-v2'),
};

export function getIslandCoast(layout: ParkIslandLayout = 'legacy') {
  return coastByLayout[layout].path;
}

export const islandCoast = getIslandCoast();

/** The dry island silhouette's area in tile units, independent of camera zoom. */
export function getIslandLandArea(layout: ParkIslandLayout = 'legacy'): number {
  return coastByLayout[layout].landArea;
}

export function containsIslandLand({ x, y }: Point, layout: ParkIslandLayout = 'legacy'): boolean {
  let inside = false;
  for (const { start: a, end: b } of coastByLayout[layout].bands.get(Math.floor(y)) ?? []) {
    if (a.y > y !== b.y > y && x < a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y)) inside = !inside;
  }
  return inside;
}

export function isIslandParcelDry(bounds: ParkParcelBounds, layout: ParkIslandLayout): boolean {
  for (let x = bounds.x - 0.5; x <= bounds.x + bounds.width - 0.5; x += 0.5) {
    for (let y = bounds.y - 0.5; y <= bounds.y + bounds.height - 0.5; y += 0.5) {
      if (!containsIslandLand({ x, y }, layout)) return false;
    }
  }
  return true;
}

const coveCompatible = new Map<string, ParkIslandLayout>();

/** Use the closer registration only when the existing land and pier access fit it. */
export function resolveParkIslandLayout(
  width: number,
  height: number,
  earlyParcel?: ParkParcelBounds | null,
): ParkIslandLayout {
  const layout = DEFAULT_PARK_ISLAND_LAYOUT;
  const key = [
    width,
    height,
    earlyParcel?.x,
    earlyParcel?.y,
    earlyParcel?.width,
    earlyParcel?.height,
  ].join(':');
  const cached = coveCompatible.get(key);
  if (cached) return cached;
  const plots = [{ x: 0, y: 0, width, height }, ...(earlyParcel ? [earlyParcel] : [])];
  const pier = islandArtTile(CRESCENT_BAY_PIER_ART.landfall, layout);
  const compatible = plots.every(
    (plot) =>
      isIslandParcelDry(plot, layout) &&
      (pier.x < plot.x - 1.1 ||
        pier.y < plot.y - 1.1 ||
        pier.x > plot.x + plot.width + 0.1 ||
        pier.y > plot.y + plot.height + 0.1),
  );
  const result = compatible ? layout : 'legacy';
  coveCompatible.set(key, result);
  return result;
}

/** Distance in tiles to the first coast crossing straight out from an entrance. */
export function getIslandCoastClearance(
  origin: Point,
  axis: keyof Point,
  direction: number,
  layout: ParkIslandLayout = 'legacy',
) {
  const across = axis === 'x' ? 'y' : 'x';
  const coast = getIslandCoast(layout);
  let nearest = Infinity;
  for (const [index, a] of coast.entries()) {
    const b = coast[(index + 1) % coast.length];
    if (a[across] > origin[across] === b[across] > origin[across]) continue;
    const fraction = (origin[across] - a[across]) / (b[across] - a[across]);
    const distance = (a[axis] + (b[axis] - a[axis]) * fraction - origin[axis]) * direction;
    if (distance > 0) nearest = Math.min(nearest, distance);
  }
  return nearest;
}
