import { PARK_SAFARI, SAFARI_ZONES } from '../constants/safari.constants';
import type { BoundaryCornerCut } from '../types/park-boundary.types';
import type {
  SafariBarrierEdge,
  SafariBarrierSegment,
  SafariBounds,
  SafariContainmentAssessment,
  SafariGate,
  SafariLayout,
  SafariSighting,
  SafariTile,
  SafariTour,
  SafariZone,
  SafariZoneKind,
} from '../types/safari.types';
import {
  getBoundaryCornerCutShape,
  getBoundaryCornerCutsIssue,
  getBoundaryFloorArea,
  getPathDiagonalShoulders,
} from './park-boundary.utils';
import { ownsParkTile } from './park-land.utils';

const key = ({ x, y }: SafariTile) => `${x},${y}`;
const neighbors = ({ x, y }: SafariTile): SafariTile[] => [
  { x: x - 1, y },
  { x: x + 1, y },
  { x, y: y - 1 },
  { x, y: y + 1 },
];
const inside = ({ x, y }: SafariTile, bounds: SafariBounds) =>
  ownsParkTile(
    bounds.baseWidth ?? bounds.width,
    bounds.baseHeight ?? bounds.height,
    bounds.earlyParcel,
    x,
    y,
    bounds.islandParcelIds,
  );

export function emptySafariLayout(): SafariLayout {
  return {
    zones: {
      herbivore: { tiles: [], dinosaurIds: [], water: [], brush: [] },
      carnivore: { tiles: [], dinosaurIds: [], water: [], brush: [] },
    },
    stops: [],
  };
}

export function getSafariOccupiedTiles(
  layout: SafariLayout,
  path: readonly SafariTile[] = [],
): SafariTile[] {
  return [
    ...new Map(
      [...SAFARI_ZONES.flatMap((kind) => layout.zones[kind].tiles), ...layout.stops, ...path].map(
        (tile) => [key(tile), tile],
      ),
    ).values(),
  ];
}

export function getSafariExpansionGold(
  layout: SafariLayout,
  purchasedTiles: Record<SafariZoneKind, number>,
) {
  return (
    SAFARI_ZONES.reduce(
      (sum, kind) => sum + Math.max(0, layout.zones[kind].tiles.length - purchasedTiles[kind]),
      0,
    ) * PARK_SAFARI.tileGold
  );
}

export function getSafariBarrierEdgeKey({ from, to, axis }: SafariBarrierEdge) {
  const a = key(from);
  const b = key(to);
  const seam = a < b ? `${a}|${b}` : `${b}|${a}`;
  return axis ? `${seam}|${axis}` : seam;
}

export function getSafariBarrierTiles(layout: SafariLayout): SafariTile[] {
  return [
    ...new Map(
      (layout.secondaryBarrier ?? []).flatMap(({ from, to }) => [
        [key(from), from],
        [key(to), to],
      ]),
    ).values(),
  ];
}

export function getSafariBarrierAxisTiles(layout: SafariLayout): SafariTile[] {
  return (layout.secondaryBarrier ?? []).filter(({ axis }) => axis).map(({ from }) => from);
}

export function getSafariBarrierGold(layout: SafariLayout, previousLayout: SafariLayout) {
  const existing = new Map(
    (previousLayout.secondaryBarrier ?? []).map((segment) => [
      getSafariBarrierEdgeKey(segment),
      segment.kind,
    ]),
  );
  return (layout.secondaryBarrier ?? []).reduce((gold, segment) => {
    if (existing.get(getSafariBarrierEdgeKey(segment)) === segment.kind) return gold;
    return (
      gold +
      (segment.kind === 'gate' ? PARK_SAFARI.secondaryGateGold : PARK_SAFARI.secondaryFenceGold)
    );
  }, 0);
}

function barrierObstacles(layout: SafariLayout, blockedTiles: readonly SafariTile[]) {
  return new Set(
    [...blockedTiles, ...SAFARI_ZONES.flatMap((kind) => layout.zones[kind].tiles)].map(key),
  );
}

function canPlaceBarrier(
  { from, to, axis }: SafariBarrierEdge,
  bounds: SafariBounds,
  forbidden: ReadonlySet<string>,
) {
  const distance = Math.abs(from.x - to.x) + Math.abs(from.y - to.y);
  const validGeometry =
    axis === undefined
      ? distance === 1
      : distance === 0 && (axis === 'vertical' || axis === 'horizontal');
  return (
    [from.x, from.y, to.x, to.y].every(Number.isSafeInteger) &&
    inside(from, bounds) &&
    inside(to, bounds) &&
    validGeometry &&
    !forbidden.has(key(from)) &&
    !forbidden.has(key(to))
  );
}

export function getSafariBarrierLayoutIssue(
  layout: SafariLayout,
  bounds: SafariBounds,
  blockedTiles: readonly SafariTile[] = [],
): string | null {
  const segments = layout.secondaryBarrier ?? [];
  if (!segments.length) return null;
  if (!layout.zones.carnivore.tiles.length) return '육식 우리를 먼저 그려주세요.';
  if (segments.length > PARK_SAFARI.maxSecondaryBarrierSegments)
    return '2차 차단선은 이 구역에서 더 설치할 수 없어요.';
  const forbidden = barrierObstacles(layout, blockedTiles);
  const seen = new Set<string>();
  const seenAxisTiles = new Set<string>();
  for (const segment of segments) {
    if (!canPlaceBarrier(segment, bounds, forbidden))
      return '2차 차단선은 우리와 시설·관람길을 비켜 보유 부지의 빈 변에 놓아주세요.';
    const id = getSafariBarrierEdgeKey(segment);
    if (seen.has(id)) return '같은 변에는 차단선이나 차단문을 한 개만 놓을 수 있어요.';
    if (segment.axis) {
      const tile = key(segment.from);
      if (seenAxisTiles.has(tile)) return '한 칸 안에서는 차단선의 방향을 하나만 골라주세요.';
      seenAxisTiles.add(tile);
    }
    seen.add(id);
  }
  return null;
}

export function getSafariCornerSeams(from: SafariTile, to: SafariTile): SafariBarrierEdge[] {
  const shoulders = getPathDiagonalShoulders(from, to);
  if (!shoulders.length) return [{ from, to }];
  const [acrossX, acrossY] = shoulders;
  return [
    { from, to: acrossX },
    { from, to: acrossY },
    { from: acrossX, to },
    { from: acrossY, to },
  ];
}

/** Each route crossing expressed as a position along the animation's path indices. */
export function getSafariBarrierRouteCrossings(
  layout: SafariLayout,
  path: readonly SafariTile[],
): Map<string, number> {
  const segments = layout.secondaryBarrier ?? [];
  const seamKeys = new Set(segments.filter(({ axis }) => !axis).map(getSafariBarrierEdgeKey));
  const axes = new Map(
    segments.filter(({ axis }) => axis).map((segment) => [key(segment.from), segment]),
  );
  const crossings = new Map<string, number>();
  path.forEach((tile, i) => {
    if (i) {
      for (const seam of getSafariCornerSeams(path[i - 1], tile)) {
        const id = getSafariBarrierEdgeKey(seam);
        if (seamKeys.has(id) && !crossings.has(id)) crossings.set(id, i - 0.5);
      }
    }
    const axis = axes.get(key(tile));
    if (axis) crossings.set(getSafariBarrierEdgeKey(axis), i);
  });
  return crossings;
}

export function suggestSafariSecondaryBarrier(
  layout: SafariLayout,
  bounds: SafariBounds,
  {
    blockedTiles = [],
    route = [],
  }: { blockedTiles?: readonly SafariTile[]; route?: readonly SafariTile[] } = {},
): { segments: SafariBarrierSegment[]; omitted: number } {
  const buffer = new Map<string, SafariTile>();
  for (const tile of layout.zones.carnivore.tiles) {
    for (let y = tile.y - 1; y <= tile.y + 1; y++) {
      for (let x = tile.x - 1; x <= tile.x + 1; x++) {
        const point = { x, y };
        if (inside(point, bounds)) buffer.set(key(point), point);
      }
    }
  }
  const forbidden = barrierObstacles(layout, blockedTiles);
  const driveEdges = new Set(
    route
      .slice(1)
      .flatMap((to, i) => getSafariCornerSeams(route[i], to).map(getSafariBarrierEdgeKey)),
  );
  const segments: SafariBarrierSegment[] = [];
  let omitted = 0;
  for (const from of [...buffer.values()].sort((a, b) => a.y - b.y || a.x - b.x)) {
    for (const to of neighbors(from)) {
      if (buffer.has(key(to))) continue;
      const edge = { from, to };
      if (
        !canPlaceBarrier(edge, bounds, forbidden) ||
        segments.length >= PARK_SAFARI.maxSecondaryBarrierSegments
      ) {
        omitted++;
      } else if (driveEdges.has(getSafariBarrierEdgeKey(edge))) {
        segments.push({ ...edge, kind: 'gate', open: false });
      } else {
        segments.push({ ...edge, kind: 'fence' });
      }
    }
  }
  return { segments, omitted };
}

function blockedBarrierEdges(layout: SafariLayout, driving: boolean) {
  const blocked = (layout.secondaryBarrier ?? []).filter(
    (segment) => !segment.axis && (segment.kind === 'fence' || (!driving && !segment.open)),
  );
  return new Set(blocked.map(getSafariBarrierEdgeKey));
}

const escapeFaces = [0, 1, 2, 3] as const;
const faceOffsets = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
] as const;
type EscapeFace = (typeof escapeFaces)[number];
interface EscapeNode {
  tile: SafariTile;
  face?: EscapeFace;
}

function escapeKey({ tile, face }: EscapeNode) {
  return face === undefined ? key(tile) : `${key(tile)}:${face}`;
}

function escapePoint({ tile, face }: EscapeNode): SafariTile {
  if (face === undefined) return tile;
  const offset = faceOffsets[face];
  return { x: tile.x + offset.x * 0.3, y: tile.y + offset.y * 0.3 };
}

function faceNeighbor(tile: SafariTile, face: EscapeFace): SafariTile {
  const offset = faceOffsets[face];
  return { x: tile.x + offset.x, y: tile.y + offset.y };
}

function escapeNeighbors(
  { tile, face }: EscapeNode,
  closed: ReadonlySet<string>,
  closedAxes: ReadonlyMap<string, SafariBarrierEdge['axis']>,
  splitTiles: ReadonlySet<string>,
): EscapeNode[] {
  const around: EscapeNode[] = [];
  for (const side of face === undefined ? escapeFaces : [face]) {
    const to = faceNeighbor(tile, side);
    if (closed.has(getSafariBarrierEdgeKey({ from: tile, to }))) continue;
    around.push({
      tile: to,
      face: splitTiles.has(key(to)) ? escapeFaces[(side + 2) % 4] : undefined,
    });
  }
  if (face === undefined) return around;
  const axis = closedAxes.get(key(tile));
  // Compare signs of x + y or x - y in the four triangles around a tile center.
  const half = (side: EscapeFace) =>
    axis === 'horizontal' ? side === 0 || side === 3 : side === 0 || side === 1;
  for (const adjacent of [escapeFaces[(face + 1) % 4], escapeFaces[(face + 3) % 4]]) {
    if (!axis || half(adjacent) === half(face)) around.push({ tile, face: adjacent });
  }
  return around;
}

export function inspectSafariContainment(
  layout: SafariLayout,
  bounds: SafariBounds,
  {
    protectedTiles = [],
    route = [],
    solidTiles = [],
  }: {
    protectedTiles?: readonly SafariTile[];
    route?: readonly SafariTile[];
    solidTiles?: readonly SafariTile[];
  } = {},
): SafariContainmentAssessment {
  const segments = layout.secondaryBarrier ?? [];
  const carnivores = [...layout.zones.carnivore.tiles].sort((a, b) => a.y - b.y || a.x - b.x);
  if (!carnivores.length)
    return { status: 'none', breaches: 0, containedBreaches: 0, exposedBreaches: [] };
  const inner = new Set(carnivores.map(key));
  const clippedCorners = new Map(
    (layout.zones.carnivore.cornerCuts ?? []).map((cut) => {
      const { axis, sides } = getBoundaryCornerCutShape(cut);
      const outside = new Set(sides.map(key));
      const faces = escapeFaces.filter((face) => outside.has(key(faceNeighbor(cut.tile, face))));
      return [key(cut.tile), { axis, faces }];
    }),
  );
  const solid = new Set(solidTiles.map(key));
  const closed = blockedBarrierEdges(layout, false);
  const closedAxes = new Map(
    segments
      .filter(({ axis, ...segment }) => axis && (segment.kind === 'fence' || !segment.open))
      .map(({ from, axis }) => [key(from), axis]),
  );
  const splitTiles = new Set([...closedAxes.keys(), ...clippedCorners.keys()]);
  const crossing = Math.min(...getSafariBarrierRouteCrossings(layout, route).values());
  // The public approach ends at the secondary line. The tour can close the section beyond it.
  const exposedRoute = route.slice(0, Math.ceil(crossing));
  const targets = new Set(
    [
      ...protectedTiles,
      ...exposedRoute,
      ...layout.zones.herbivore.tiles,
      ...layout.stops.slice(0, 1),
    ].map(key),
  );
  const passable = ({ tile, face }: EscapeNode) => {
    const id = key(tile);
    if (!inside(tile, bounds) || solid.has(id)) return false;
    const clipped = clippedCorners.get(id);
    return !inner.has(id) || (face !== undefined && clipped?.faces.includes(face) === true);
  };
  const parents = new Map<string, EscapeNode | null>();
  const publicDestinations: EscapeNode[] = [];
  const plotEdge: EscapeNode[] = [];
  for (let y = 0; y < bounds.height; y++) {
    for (let x = 0; x < bounds.width; x++) {
      const tile = { x, y };
      const isProtected = targets.has(key(tile));
      if (splitTiles.has(key(tile))) {
        for (const face of escapeFaces) {
          const node = { tile, face };
          if (!passable(node)) continue;
          if (isProtected) publicDestinations.push(node);
          else if (!inside(faceNeighbor(tile, face), bounds)) plotEdge.push(node);
        }
      } else if (passable({ tile })) {
        if (isProtected) publicDestinations.push({ tile });
        else if (neighbors(tile).some((neighbor) => !inside(neighbor, bounds)))
          plotEdge.push({ tile });
      }
    }
  }
  const visitFrom = (seeds: EscapeNode[]) => {
    const queue = seeds.filter((node) => !parents.has(escapeKey(node)));
    for (const node of queue) parents.set(escapeKey(node), null);
    for (let i = 0; i < queue.length; i++) {
      const from = queue[i];
      for (const to of escapeNeighbors(from, closed, closedAxes, splitTiles)) {
        const id = escapeKey(to);
        if (parents.has(id) || !passable(to)) continue;
        parents.set(id, from);
        queue.push(to);
      }
    }
  };
  // Prefer a public destination as the warning witness when both it and the plot edge can be reached.
  visitFrom(publicDestinations);
  visitFrom(plotEdge);
  const exposedBreaches: SafariContainmentAssessment['exposedBreaches'] = [];
  let breaches = 0;
  const traceBreach = (
    entry: SafariTile,
    outside: SafariTile,
    start: EscapeNode,
    axis?: SafariBarrierEdge['axis'],
  ) => {
    const offPlot = !inside(start.tile, bounds);
    if (!offPlot && !parents.has(escapeKey(start))) return;
    const path = [entry];
    let target = outside;
    for (let node: EscapeNode | null = start; node; node = parents.get(escapeKey(node)) ?? null) {
      path.push(escapePoint(node));
      target = node.tile;
    }
    exposedBreaches.push({
      inside: entry,
      outside,
      reason: !offPlot && targets.has(key(target)) ? 'protected' : 'park-edge',
      target,
      path,
      ...(axis && { axis }),
    });
  };
  for (const entry of carnivores) {
    const clipped = clippedCorners.get(key(entry));
    if (clipped) {
      breaches++;
      const openFace = clipped.faces.find((face) => parents.has(escapeKey({ tile: entry, face })));
      if (openFace !== undefined) {
        traceBreach(
          entry,
          faceNeighbor(entry, openFace),
          { tile: entry, face: openFace },
          clipped.axis,
        );
      }
    }
    for (const face of escapeFaces) {
      const outside = faceNeighbor(entry, face);
      if (inner.has(key(outside)) || clipped?.faces.includes(face)) continue;
      breaches++;
      traceBreach(entry, outside, {
        tile: outside,
        face: splitTiles.has(key(outside)) ? escapeFaces[(face + 2) % 4] : undefined,
      });
    }
  }
  return {
    status: !segments.length ? 'none' : exposedBreaches.length ? 'exposed' : 'contained',
    breaches,
    containedBreaches: breaches - exposedBreaches.length,
    exposedBreaches,
  };
}

function flood(
  start: SafariTile,
  canVisit: (tile: SafariTile, from: SafariTile) => boolean,
  goal?: SafariTile,
  adjacent = neighbors,
) {
  const visited = new Map<string, SafariTile | null>([[key(start), null]]);
  const queue = [start];
  const target = goal && key(goal);
  for (let i = 0; i < queue.length; i++) {
    const tile = queue[i];
    if (target === key(tile)) break;
    for (const next of adjacent(tile)) {
      const id = key(next);
      if (!visited.has(id) && canVisit(next, tile)) {
        visited.set(id, tile);
        queue.push(next);
      }
    }
  }
  return visited;
}

function hasEnclosedGap(tiles: SafariTile[], tileKeys: Set<string>) {
  const left = Math.min(...tiles.map(({ x }) => x)) - 1;
  const right = Math.max(...tiles.map(({ x }) => x)) + 1;
  const top = Math.min(...tiles.map(({ y }) => y)) - 1;
  const bottom = Math.max(...tiles.map(({ y }) => y)) + 1;
  const outside = flood(
    { x: left, y: top },
    (tile) =>
      tile.x >= left &&
      tile.x <= right &&
      tile.y >= top &&
      tile.y <= bottom &&
      !tileKeys.has(key(tile)),
  );
  return outside.size + tiles.length !== (right - left + 1) * (bottom - top + 1);
}

function trace(parents: ReadonlyMap<string, SafariTile | null>, start: SafariTile) {
  const path: SafariTile[] = [];
  for (let tile: SafariTile | null = start; tile; tile = parents.get(key(tile)) ?? null) {
    path.push(tile);
  }
  return path;
}

function meetsCarnivoreSize(tiles: readonly SafariTile[], cuts: readonly BoundaryCornerCut[] = []) {
  if (getBoundaryFloorArea(tiles, cuts) < PARK_SAFARI.minTiles.carnivore) return false;
  const x = tiles.map((tile) => tile.x);
  const y = tiles.map((tile) => tile.y);
  return (
    Math.max(...x) - Math.min(...x) + 1 >= PARK_SAFARI.carnivoreMinSpan &&
    Math.max(...y) - Math.min(...y) + 1 >= PARK_SAFARI.carnivoreMinSpan
  );
}

export function getSafariCarnivoreSizeIssue(
  tiles: readonly SafariTile[],
  existingTiles: readonly SafariTile[] = [],
  cornerCuts: readonly BoundaryCornerCut[] = [],
  existingCornerCuts: readonly BoundaryCornerCut[] = [],
): string | null {
  if (!tiles.length || meetsCarnivoreSize(tiles, cornerCuts)) return null;
  if (
    existingTiles.length &&
    !meetsCarnivoreSize(existingTiles, existingCornerCuts) &&
    getBoundaryFloorArea(tiles, cornerCuts) >=
      getBoundaryFloorArea(existingTiles, existingCornerCuts)
  ) {
    const floor = new Set(tiles.map(key));
    if (existingTiles.every((tile) => floor.has(key(tile)))) return null;
  }
  return `육식 우리는 최소 ${PARK_SAFARI.minTiles.carnivore}칸을 이어, 가로와 세로가 각각 ${PARK_SAFARI.carnivoreMinSpan}칸 이상이 되게 만들어주세요.`;
}

function minimumInternalTiles(enclosure: SafariZone) {
  return meetsCarnivoreSize(enclosure.tiles, enclosure.cornerCuts) ? 4 : 3;
}

function getSafariZoneCenterTiles(zone: SafariZone): SafariTile[] {
  const cuts = new Set(zone.cornerCuts?.map(({ tile }) => key(tile)));
  return zone.tiles.filter((tile) => !cuts.has(key(tile)));
}

function drivingWalls(layout: SafariLayout) {
  return {
    seams: blockedBarrierEdges(layout, true),
    axes: new Set(
      (layout.secondaryBarrier ?? [])
        .filter(({ kind, axis }) => kind === 'fence' && axis)
        .map(({ from }) => key(from)),
    ),
  };
}

function canDriveStep(
  from: SafariTile,
  to: SafariTile,
  walls: ReturnType<typeof drivingWalls>,
  clear: (tile: SafariTile) => boolean,
) {
  const dx = Math.abs(from.x - to.x);
  const dy = Math.abs(from.y - to.y);
  if (dx > 1 || dy > 1 || dx + dy === 0 || !clear(to)) return false;
  if (!getPathDiagonalShoulders(from, to).every(clear)) return false;
  return getSafariCornerSeams(from, to).every(
    (seam) => !walls.seams.has(getSafariBarrierEdgeKey(seam)),
  );
}

function drivingNeighbors(tile: SafariTile) {
  return [
    ...neighbors(tile),
    { x: tile.x - 1, y: tile.y - 1 },
    { x: tile.x + 1, y: tile.y - 1 },
    { x: tile.x - 1, y: tile.y + 1 },
    { x: tile.x + 1, y: tile.y + 1 },
  ];
}

function getSafariRoute(
  layout: SafariLayout,
  bounds: SafariBounds,
  occupied: Set<string>,
  diagonal: boolean,
) {
  const [start, goal] = layout.stops;
  const enclosure = layout.zones.carnivore;
  const obstructions = new Set([...enclosure.brush, ...enclosure.water].map(key));
  const minInterior = minimumInternalTiles(enclosure);
  const centerTiles = getSafariZoneCenterTiles(enclosure);
  const insideTiles = new Set(centerTiles.map(key).filter((tile) => !obstructions.has(tile)));
  const walls = drivingWalls(layout);
  const clearOutside = (tile: SafariTile) =>
    inside(tile, bounds) && !occupied.has(key(tile)) && !walls.axes.has(key(tile));
  if (!clearOutside(start)) return [];
  const steps = diagonal ? drivingNeighbors : neighbors;
  const approach = flood(
    start,
    (tile, from) => canDriveStep(from, tile, walls, clearOutside),
    undefined,
    steps,
  );
  const interior = flood(
    goal,
    (tile, from) => canDriveStep(from, tile, walls, (next) => insideTiles.has(key(next))),
    undefined,
    steps,
  );
  let shortest: SafariTile[] = [];
  for (const tile of centerTiles) {
    if (!interior.has(key(tile))) continue;
    const towardsStop = trace(interior, tile);
    if (
      towardsStop.length < minInterior ||
      centerTiles.length - towardsStop.length < enclosure.dinosaurIds.length
    )
      continue;
    for (const exterior of neighbors(tile)) {
      if (!approach.has(key(exterior))) continue;
      const path = [...trace(approach, exterior).reverse(), ...towardsStop];
      if (!shortest.length || path.length < shortest.length) shortest = path;
    }
  }
  return shortest;
}

function firstInteriorIndex(layout: SafariLayout, path: readonly SafariTile[]) {
  const enclosure = new Set(layout.zones.carnivore.tiles.map(key));
  return path.findIndex((tile) => enclosure.has(key(tile)));
}

export function getSafariGate(
  layout: SafariLayout,
  path: readonly SafariTile[],
): SafariGate | null {
  const entry = firstInteriorIndex(layout, path);
  return entry > 0 ? { outside: path[entry - 1], inside: path[entry] } : null;
}

/** Preserve a previously chosen drive when the pens and scenery still leave it passable. */
export function isSafariRouteUsable(
  layout: SafariLayout,
  bounds: SafariBounds,
  blockedTiles: readonly SafariTile[],
  path: readonly SafariTile[],
) {
  if (!path.length || layout.stops.length !== 2) return false;
  if (key(path[0]) !== key(layout.stops[0]) || key(path[path.length - 1]) !== key(layout.stops[1]))
    return false;
  const entry = firstInteriorIndex(layout, path);
  const internalLength = path.length - entry;
  const carnivores = layout.zones.carnivore;
  if (
    entry < 1 ||
    internalLength < minimumInternalTiles(carnivores) ||
    getSafariZoneCenterTiles(carnivores).length - internalLength < carnivores.dinosaurIds.length
  )
    return false;
  const interior = new Set(carnivores.tiles.map(key));
  const walls = drivingWalls(layout);
  const forbidden = new Set(
    [
      ...blockedTiles,
      ...layout.zones.herbivore.tiles,
      ...carnivores.water,
      ...carnivores.brush,
      ...(carnivores.cornerCuts ?? []).map(({ tile }) => tile),
    ].map(key),
  );
  const visited = new Set<string>();
  const clear = (tile: SafariTile, within: boolean) =>
    Number.isSafeInteger(tile.x) &&
    Number.isSafeInteger(tile.y) &&
    inside(tile, bounds) &&
    !forbidden.has(key(tile)) &&
    !walls.axes.has(key(tile)) &&
    interior.has(key(tile)) === within;
  return path.every((tile, index) => {
    const id = key(tile);
    const within = index >= entry;
    if (!clear(tile, within) || visited.has(id)) return false;
    if (index === entry) {
      const { x, y } = path[index - 1];
      if (Math.abs(tile.x - x) + Math.abs(tile.y - y) !== 1) return false;
    } else if (
      index > 0 &&
      !canDriveStep(path[index - 1], tile, walls, (next) => clear(next, within))
    ) {
      return false;
    }
    visited.add(id);
    return true;
  });
}

export function inspectSafariLayout(
  layout: SafariLayout,
  bounds: SafariBounds,
  blockedTiles: readonly SafariTile[],
  {
    existingCarnivoreTiles,
    existingCarnivoreCuts,
  }: {
    existingCarnivoreTiles?: readonly SafariTile[];
    existingCarnivoreCuts?: readonly BoundaryCornerCut[];
  } = {},
): { issue: string | null; path: SafariTile[] } {
  const fail = (issue: string) => ({ issue, path: [] });
  const occupied = new Set(blockedTiles.map(key));
  for (const kind of SAFARI_ZONES) {
    const { tiles, water, brush, dinosaurIds, cornerCuts = [] } = layout.zones[kind];
    const title = kind === 'herbivore' ? '초식 우리' : '육식 우리';
    const cutIssue = getBoundaryCornerCutsIssue(cornerCuts, tiles, [
      ...water,
      ...brush,
      ...layout.stops,
    ]);
    if (cutIssue) return fail(cutIssue);
    if (kind === 'carnivore') {
      const sizeIssue = getSafariCarnivoreSizeIssue(
        tiles,
        existingCarnivoreTiles,
        cornerCuts,
        existingCarnivoreCuts,
      );
      if (sizeIssue) return fail(sizeIssue);
    } else if (
      tiles.length &&
      getBoundaryFloorArea(tiles, cornerCuts) < PARK_SAFARI.minTiles.herbivore
    ) {
      return fail(`${title}를 최소 ${PARK_SAFARI.minTiles.herbivore}칸까지 넓혀주세요.`);
    }
    if (tiles.length > PARK_SAFARI.maxTilesPerZone)
      return fail(`${title}는 최대 ${PARK_SAFARI.maxTilesPerZone}칸까지 배치할 수 있어요.`);
    const tileKeys = new Set(tiles.map(key));
    if (tileKeys.size !== tiles.length) return fail('같은 칸은 한 번만 선택할 수 있어요.');
    if (tiles.some((tile) => !inside(tile, bounds) || occupied.has(key(tile))))
      return fail('보유 부지에서 시설·관람길·다른 우리와 겹치지 않는 칸을 골라주세요.');
    if (tiles.length && flood(tiles[0], (tile) => tileKeys.has(key(tile))).size !== tiles.length)
      return fail('우리 칸들은 변이 닿도록 이어주세요.');
    if (tiles.length && hasEnclosedGap(tiles, tileKeys))
      return fail('울타리 안의 빈 칸이 남지 않게 채워주세요.');
    if (!tiles.length && dinosaurIds.length) return fail('공룡을 배치할 우리를 먼저 만들어주세요.');
    if (dinosaurIds.length > tiles.length - cornerCuts.length)
      return fail('모서리를 자른 뒤에도 공룡을 놓을 수 있는 온전한 칸을 남겨주세요.');
    if (water.length > PARK_SAFARI.waterPerZone || brush.length > PARK_SAFARI.brushPerZone)
      return fail('우리 한 곳에 둘 수 있는 물가나 수풀의 수를 확인해주세요.');
    const props = [...water, ...brush].map(key);
    if (new Set(props).size !== props.length || props.some((id) => !tileKeys.has(id)))
      return fail('물가와 수풀은 울타리 안의 서로 다른 칸에 놓아주세요.');
    tileKeys.forEach((id) => occupied.add(id));
  }
  const barrierIssue = getSafariBarrierLayoutIssue(layout, bounds, blockedTiles);
  if (barrierIssue) return fail(barrierIssue);
  const { stops } = layout;
  if (!stops.length) return { issue: null, path: [] };
  if (stops.length !== 2 || key(stops[0]) === key(stops[1]))
    return fail('초식 우리 밖과 육식 우리 안에 정차 지점을 하나씩 정해주세요.');
  const [herbivoreStop, carnivoreStop] = stops;
  const adjacent = new Set(neighbors(herbivoreStop).map(key));
  if (
    !inside(herbivoreStop, bounds) ||
    occupied.has(key(herbivoreStop)) ||
    !layout.zones.herbivore.tiles.some((tile) => adjacent.has(key(tile)))
  )
    return fail('첫 정차 지점은 초식 울타리에 변이 닿는 바깥 빈 칸에 놓아주세요.');
  const carnivores = layout.zones.carnivore;
  if (
    !carnivores.tiles.some((tile) => key(tile) === key(carnivoreStop)) ||
    [...carnivores.water, ...carnivores.brush].some((tile) => key(tile) === key(carnivoreStop))
  )
    return fail('두 번째 정차 지점은 물가와 수풀이 없는 육식 우리 안에 놓아주세요.');
  const diagonalPath = getSafariRoute(layout, bounds, occupied, true);
  const path = diagonalPath.length ? diagonalPath : getSafariRoute(layout, bounds, occupied, false);
  return path.length
    ? { issue: null, path }
    : fail(
        `출입문을 지나 우리 안에서 ${minimumInternalTiles(carnivores) - 1}칸 이상 달릴 수 있도록 빈 통로를 이어주세요.`,
      );
}

export function getSafariLayoutIssue(
  layout: SafariLayout,
  bounds: SafariBounds,
  blockedTiles: readonly SafariTile[],
  options?: Parameters<typeof inspectSafariLayout>[3],
) {
  return inspectSafariLayout(layout, bounds, blockedTiles, options).issue;
}

function brushBlocks(start: SafariTile, end: SafariTile, brush: Set<string>) {
  let { x, y } = start;
  const dx = Math.abs(end.x - x);
  const dy = -Math.abs(end.y - y);
  const sx = Math.sign(end.x - x);
  const sy = Math.sign(end.y - y);
  let error = dx + dy;
  while (x !== end.x || y !== end.y) {
    const nextError = error * 2;
    if (nextError >= dy) {
      x += sx;
      error += dy;
    }
    if (nextError <= dx) {
      y += sy;
      error += dx;
    }
    if (brush.has(key({ x, y }))) return true;
  }
  return false;
}

const distance = (left: SafariTile, right: SafariTile) =>
  Math.hypot(left.x - right.x, left.y - right.y);

export function getSafariDinosaurPositions(
  zone: SafariZone,
  reservedPath: readonly SafariTile[] = [],
): SafariSighting[] {
  if (!zone.dinosaurIds.length || !zone.tiles.length) return [];
  const center = {
    x: zone.tiles.reduce((sum, tile) => sum + tile.x, 0) / zone.tiles.length,
    y: zone.tiles.reduce((sum, tile) => sum + tile.y, 0) / zone.tiles.length,
  };
  const cover = new Set(zone.brush.map(key));
  const reserved = new Set(reservedPath.map(key));
  const available = new Map(
    getSafariZoneCenterTiles(zone)
      .filter((tile) => !reserved.has(key(tile)))
      .map((tile) => [key(tile), tile]),
  );
  return zone.dinosaurIds.flatMap((dinosaurId, index) => {
    const water = zone.water.length ? zone.water[index % zone.water.length] : undefined;
    const tile = [...available.values()].sort(
      (a, b) =>
        Number(cover.has(key(a))) - Number(cover.has(key(b))) ||
        distance(a, water ?? center) - distance(b, water ?? center) ||
        a.y - b.y ||
        a.x - b.x,
    )[0];
    if (!tile) return [];
    available.delete(key(tile));
    return {
      dinosaurId,
      tile,
      behavior: water && distance(tile, water) <= 1 ? 'drinking' : 'resting',
    };
  });
}

export function getSafariTour(layout: SafariLayout, path: SafariTile[]): SafariTour | null {
  if (!path.length || layout.stops.length !== 2) return null;
  const gate = getSafariGate(layout, path);
  if (!gate) return null;
  const brush = new Set(SAFARI_ZONES.flatMap((kind) => layout.zones[kind].brush.map(key)));
  return {
    path,
    gate,
    views: SAFARI_ZONES.map((zoneKind, index) => {
      const tile = layout.stops[index];
      const positions = getSafariDinosaurPositions(layout.zones[zoneKind], path);
      const sightings = positions.filter(
        (sighting) =>
          distance(tile, sighting.tile) <= PARK_SAFARI.maxViewDistance &&
          !brushBlocks(tile, sighting.tile, brush),
      );
      return { tile, zoneKind, sightings, hiddenCount: positions.length - sightings.length };
    }),
  };
}

/** The car must finish each leg before another stop is credited. */
export function safariLegMilliseconds(path: readonly SafariTile[]) {
  return Math.min(7600, Math.max(1500, (path.length - 1) * 380));
}
