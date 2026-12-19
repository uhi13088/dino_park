import type { PARK_LEADER_IDS, PARK_PARCELS } from '../constants/park-leaders.constants';

export type ParkLeaderId = (typeof PARK_LEADER_IDS)[number];

export interface SelectParkLeaderRequest {
  leaderId: ParkLeaderId;
}

export interface CreateParkRideRequest {
  dinosaurId: string;
  positionX: number;
  positionY: number;
}

export interface UpdateParkRideRequest {
  dinosaurId?: string;
  enabled?: boolean;
}

export interface ParkRideTrainingView {
  status: 'available' | 'locked' | 'training' | 'paused' | 'completed';
  unlockLevel: number;
  seconds: number;
  remainingSeconds: number;
  gold: number;
  reason: string | null;
}

export interface ParkRideDinosaurView {
  training?: ParkRideTrainingView;
  id: string;
  speciesId: string;
  speciesName: string;
  name: string;
  ticketGold: number;
  unavailableReason: string | null;
}

export interface ParkRideVenueView {
  /** Walking estimate for policy 38, before waits or unavailable seats. */
  walkingRoute?: { shortest: number | null; visit: number; feasible: number; total: number };
  id: string;
  buildingId: string;
  speciesId: string;
  speciesName: string;
  dinosaurId: string | null;
  dinosaurName: string | null;
  positionX: number;
  positionY: number;
  status: 'CONSTRUCTING' | 'ACTIVE';
  enabled: boolean;
  unavailableReason: string | null;
  completesAt: string | null;
  nextAvailableAt: string | null;
  currentRideEndsAt: string | null;
  totalRiders: number;
  totalGold: number;
  ticketGold: number;
}

export interface ParkRidesResponse {
  interestedPerHour: number;
  leaderId: ParkLeaderId | null;
  parkLevel: number;
  gold: number;
  venueLimit: number;
  nextVenueLevel: number | null;
  constructionGold: number;
  constructionSeconds: number;
  rideSeconds: number;
  restSeconds: number;
  totalRiders: number;
  totalGold: number;
  dinosaurs: ParkRideDinosaurView[];
  venues: ParkRideVenueView[];
}

export type ParkParcelSide = (typeof PARK_PARCELS.sides)[number];

export interface ParkParcelBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ParkFirstParcelOfferId = 'right-upper' | 'right-lower';

export interface PurchaseParkFirstParcelRequest {
  offerId: ParkFirstParcelOfferId;
  expectedGridSizeX: number;
  expectedGridSizeY: number;
}

export interface ParkFirstParcelOffer {
  id: ParkFirstParcelOfferId;
  bounds: ParkParcelBounds;
}

export interface PurchaseParkParcelRequest {
  side: ParkParcelSide;
  expectedGridSizeX: number;
  expectedGridSizeY: number;
}

export interface PurchaseIslandParkParcelRequest {
  parcelId: string;
}

export interface IslandParkParcelOffer {
  id: string;
  name: string;
  region: string;
  center: { x: number; y: number };
  tileCount: number;
  gold: number;
  baseGold: number;
  status: 'owned' | 'available' | 'adjacent-locked' | 'unconnected';
  unavailableReason?: string;
}

export interface ParkParcelsResponse {
  branch?: import('./park-branch.types').ParkBranchResponse;
  parkLevel: number;
  unlockLevel: number;
  gold: number;
  gridSizeX: number;
  gridSizeY: number;
  islandParcelIds?: string[];
  islandParcels?: IslandParkParcelOffer[];
  firstParcel?: {
    status: 'locked' | 'available' | 'purchased';
    creditGold?: number;
    gold: number;
    unlockLevel: number;
    offers: ParkFirstParcelOffer[];
    owned: ParkParcelBounds | null;
  };
  offers: Array<{
    side: ParkParcelSide;
    gridSizeX: number;
    gridSizeY: number;
    gold: number;
    baseGold: number;
  }>;
}
