import {
  PARK_SAFARI,
  SAFARI_ZONES,
  emptySafariLayout,
  getPathDiagonalShoulders,
  getSafariBarrierAxisTiles,
  getSafariBarrierEdgeKey,
  getSafariBarrierTiles,
  getSafariOccupiedTiles,
  type SafariBarrierEdge,
  type SafariBarrierSegment,
  type SafariLayout,
  type SafariTile,
  type SafariZoneKind,
} from '@dino-park/shared';
import { readBoundaryCornerCut } from './park-fence-state';

export interface SafariState {
  revision: number;
  layout: SafariLayout;
  purchasedTiles: Record<SafariZoneKind, number>;
  path: SafariTile[];
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function readTiles(value: unknown, max: number) {
  if (!Array.isArray(value) || value.length > max) return null;
  const tiles: SafariTile[] = [];
  for (const item of value) {
    const point = record(item);
    if (
      !point ||
      typeof point.x !== 'number' ||
      typeof point.y !== 'number' ||
      !Number.isSafeInteger(point.x) ||
      !Number.isSafeInteger(point.y)
    )
      return null;
    tiles.push({ x: point.x, y: point.y });
  }
  return tiles;
}

function readSafariBarrier(value: unknown): SafariBarrierSegment[] | null {
  if (!Array.isArray(value) || value.length > PARK_SAFARI.maxSecondaryBarrierSegments) return null;
  const segments: SafariBarrierSegment[] = [];
  for (const item of value) {
    const segment = record(item);
    const edge = readTiles([segment?.from, segment?.to], 2);
    if (!segment || !edge) return null;
    const [a, b] = edge;
    const axis = segment.axis;
    if (axis !== undefined && axis !== 'horizontal' && axis !== 'vertical') return null;
    const sameTile = a.x === b.x && a.y === b.y;
    if (sameTile !== (axis !== undefined)) return null;
    const forward = a.x < b.x || (a.x === b.x && a.y <= b.y);
    const from = forward ? a : b;
    const to = forward ? b : a;
    const coordinates: SafariBarrierEdge = axis ? { from, to, axis } : { from, to };
    if (segment.kind === 'fence') segments.push({ ...coordinates, kind: 'fence' });
    else if (segment.kind === 'gate' && typeof segment.open === 'boolean')
      segments.push({ ...coordinates, kind: 'gate', open: segment.open });
    else return null;
  }
  return segments.sort((a, b) =>
    getSafariBarrierEdgeKey(a).localeCompare(getSafariBarrierEdgeKey(b)),
  );
}

export function readSafariLayout(value: unknown): SafariLayout | null {
  const input = record(value);
  const zones = record(input?.zones);
  const stops = readTiles(input?.stops, SAFARI_ZONES.length);
  if (!zones || !stops) return null;
  const layout = emptySafariLayout();
  layout.stops = stops;
  if (input?.secondaryBarrier !== undefined) {
    const secondaryBarrier = readSafariBarrier(input.secondaryBarrier);
    if (!secondaryBarrier) return null;
    layout.secondaryBarrier = secondaryBarrier;
  }
  for (const kind of SAFARI_ZONES) {
    const zone = record(zones[kind]);
    const tiles = readTiles(zone?.tiles, PARK_SAFARI.maxTilesPerZone);
    const water = readTiles(zone?.water, PARK_SAFARI.waterPerZone);
    const brush = readTiles(zone?.brush, PARK_SAFARI.brushPerZone);
    const ids: unknown = zone?.dinosaurIds;
    if (
      !tiles ||
      !water ||
      !brush ||
      !Array.isArray(ids) ||
      ids.length > PARK_SAFARI.maxTilesPerZone ||
      !ids.every((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 128)
    )
      return null;
    layout.zones[kind] = { tiles, water, brush, dinosaurIds: ids };
    if (zone?.cornerCuts !== undefined) {
      if (!Array.isArray(zone.cornerCuts) || zone.cornerCuts.length > PARK_SAFARI.maxTilesPerZone)
        return null;
      const cuts = zone.cornerCuts.map(readBoundaryCornerCut);
      if (cuts.some((cut) => !cut)) return null;
      layout.zones[kind].cornerCuts = cuts
        .filter((cut) => cut !== undefined)
        .sort((a, b) => a.tile.y - b.tile.y || a.tile.x - b.tile.x);
    }
  }
  return layout;
}

export function readSafariState(value: unknown): SafariState {
  const input = record(value);
  const layout = readSafariLayout(input?.layout) ?? emptySafariLayout();
  const purchasedTiles = record(input?.purchasedTiles);
  const paid = (kind: SafariZoneKind) => {
    const amount = purchasedTiles?.[kind];
    return typeof amount === 'number' && Number.isSafeInteger(amount)
      ? Math.min(PARK_SAFARI.maxTilesPerZone, Math.max(layout.zones[kind].tiles.length, amount))
      : layout.zones[kind].tiles.length;
  };
  const version = input?.revision;
  return {
    revision:
      typeof version === 'number' && Number.isSafeInteger(version) && version >= 0 ? version : 0,
    layout,
    purchasedTiles: {
      herbivore: paid('herbivore'),
      carnivore: paid('carnivore'),
    },
    path: readTiles(input?.path, 10000) ?? [],
  };
}

function safariRouteShoulders(path: SafariTile[]) {
  return path.slice(1).flatMap((tile, index) => getPathDiagonalShoulders(path[index], tile));
}

export function safariWalkBlockedTiles({ layout, path }: SafariState) {
  return [
    ...getSafariOccupiedTiles(layout, path),
    ...safariRouteShoulders(path),
    ...getSafariBarrierAxisTiles(layout),
  ];
}

export function safariReservedTiles(value: unknown) {
  return value ? safariWalkBlockedTiles(readSafariState(value)) : [];
}

export function safariConstructionReservedTiles(value: unknown) {
  if (!value) return [];
  const { layout, path } = readSafariState(value);
  return [
    ...getSafariOccupiedTiles(layout, path),
    ...safariRouteShoulders(path),
    ...getSafariBarrierTiles(layout),
  ];
}

export function safariContainsDinosaur(value: unknown, id: string) {
  if (!value) return false;
  const { layout } = readSafariState(value);
  return SAFARI_ZONES.some((kind) => layout.zones[kind].dinosaurIds.includes(id));
}
