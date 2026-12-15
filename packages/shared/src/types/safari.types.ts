import type { BoundaryCornerCut } from './park-boundary.types';
import type { ParkParcelBounds } from './park-rides.types';
import type { ParkIslandLayout } from '../utils/park-island.utils';

export type SafariZoneKind = 'herbivore' | 'carnivore';

export interface SafariTile {
  x: number;
  y: number;
}

export interface SafariBounds {
  width: number;
  height: number;
  minX?: number;
  minY?: number;
  baseWidth?: number;
  baseHeight?: number;
  earlyParcel?: ParkParcelBounds | null;
  islandParcelIds?: string[];
}

export interface SafariZone {
  tiles: SafariTile[];
  dinosaurIds: string[];
  water: SafariTile[];
  brush: SafariTile[];
  cornerCuts?: BoundaryCornerCut[];
}

export interface SafariBarrierEdge {
  from: SafariTile;
  to: SafariTile;
  axis?: 'horizontal' | 'vertical';
}

export type SafariBarrierSegment = SafariBarrierEdge &
  ({ kind: 'fence' } | { kind: 'gate'; open: boolean });

export interface SafariLayout {
  zones: Record<SafariZoneKind, SafariZone>;
  stops: SafariTile[];
  secondaryBarrier?: SafariBarrierSegment[];
}

export interface SafariExposedBreach {
  inside: SafariTile;
  outside: SafariTile;
  reason: 'park-edge' | 'protected';
  target: SafariTile;
  path: SafariTile[];
  axis?: SafariBarrierEdge['axis'];
}

export interface SafariContainmentAssessment {
  status: 'none' | 'exposed' | 'contained';
  breaches: number;
  containedBreaches: number;
  exposedBreaches: SafariExposedBreach[];
}

export interface SafariDinosaur {
  id: string;
  speciesId: string;
  name: string;
  zoneKind: SafariZoneKind;
  isInPark: boolean;
  space: number;
}

export interface SafariSighting {
  dinosaurId: string;
  tile: SafariTile;
  behavior: 'drinking' | 'resting';
}

export interface SafariView {
  tile: SafariTile;
  zoneKind: SafariZoneKind;
  sightings: SafariSighting[];
  hiddenCount: number;
}

export interface SafariGate {
  outside: SafariTile;
  inside: SafariTile;
}

export interface SafariTour {
  path: SafariTile[];
  gate: SafariGate;
  views: SafariView[];
}

export interface ParkSafariResponse {
  revision: number;
  parkLevel: number;
  gold: number;
  bounds: SafariBounds;
  islandLayout?: ParkIslandLayout;
  blockedTiles: SafariTile[];
  protectedTiles?: SafariTile[];
  solidTiles?: SafariTile[];
  dinosaurs: SafariDinosaur[];
  layout: SafariLayout;
  purchasedTiles: Record<SafariZoneKind, number>;
  carnivoreUnavailableReason: string | null;
  tour: SafariTour | null;
  containment?: SafariContainmentAssessment;
}

export interface SaveParkSafariRequest {
  revision: number;
  layout: SafariLayout;
}
