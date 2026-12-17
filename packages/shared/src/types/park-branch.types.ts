import { PARK_ADMISSION } from '../constants/park.constants';
import type { BoundaryTile } from './park-boundary.types';
import { PARK_SHUTTLE } from '../utils/park-shuttle.utils';

export const PARK_BRANCH = {
  unlockLevel: 25,
  vehicles: {
    jeep: { name: '지프', seats: 4, price: 2000, goldPerTrip: 2 },
    bus: {
      name: '단체버스',
      seats: PARK_SHUTTLE.seats,
      price: PARK_SHUTTLE.purchaseGold,
      goldPerTrip: 6,
    },
  },
} as const;
export type BranchVehicle = keyof typeof PARK_BRANCH.vehicles;
export type ParkBranchRequest = {
  action: 'buy' | 'build' | 'assign' | 'open' | 'close';
  parcelId: string;
  revision: number;
  quotedGold: number;
  vehicle?: BranchVehicle;
};
export type BranchQuote = import('../utils/park-branch-road.utils').ParkBranchRoad;
/** Depart only when full-price admissions would exceed the cost of the trip. */
export function branchMinimumRiders(goldPerTrip: number) {
  return Math.floor(goldPerTrip / PARK_ADMISSION.ticketPrice) + 1;
}
export function branchRoundTripSeconds(length: number) {
  return 2 * (length * PARK_SHUTTLE.secondsPerBusTile + PARK_SHUTTLE.terminalTurnaroundSeconds);
}
export interface ParkBranchResponse {
  revision: number;
  now: number;
  // Remote candidates. The land price lives in the corresponding island parcel offer.
  offers: Record<string, Pick<BranchQuote, 'length' | 'cost' | 'seconds'>>;
  site: null | {
    parcelIds: string[];
    gate: BoundaryTile;
    road: BranchQuote;
    completesAt: number | null;
    status: 'owned' | 'building' | 'ready' | 'open' | 'closed';
    vehicles: BranchVehicle[];
    vehicle: BranchVehicle | null;
    capacity: number;
    exhibitIds: string[];
    visitors: number;
    totalVisitors: number;
    admissionGold: number;
    operatingGold: number;
    inTransit: number;
    returnUntil: number | null;
    lastDeparture: number | null;
    nextDeparture: number | null;
    unavailableReason: string | null;
  };
}
