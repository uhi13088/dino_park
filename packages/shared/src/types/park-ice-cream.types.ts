import type { StaffPlan } from './park-staff.types';

export const ICE_CREAM_STALL_UNLOCK_LEVEL = 10;
export const ICE_CREAM_STALL_ID = 'amenity-ice-cream-shop';

type RoadTile = { x: number; y: number };

export interface ParkIceCreamServiceResponse {
  buildingId: string;
  connected: boolean;
  path: RoadTile[];
  stop: RoadTile | null;
  bay: 'main' | 'side' | null;
  currentGuests: number;
  served: number;
  missed: number;
  litter: number;
  supplyGold: number;
  mainRoadStopSeconds: number;
  cleaner: {
    revision: number;
    employed?: boolean;
    staffing?: StaffPlan;
    hourlyGold?: number;
    legacyBooking?: boolean;
    /** Compatibility quote for a prepaid period. Never debited on hire. */
    gold: number;
    hours: number;
    activeUntil: string | null;
    removed: number;
  };
}
