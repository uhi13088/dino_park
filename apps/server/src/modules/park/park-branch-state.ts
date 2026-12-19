import type { BoundaryTile, BranchVehicle, ParkBranchRoad } from '@dino-park/shared';
import type { Prisma } from '@prisma/client';
import { harborRecord } from './park-harbor.logic';

export interface BranchGuest {
  departure?: number;
  policyTicket?: number;
  enterAt: number;
  leavesAt: number;
  returnAt: number;
  paid: boolean;
  exhibit?: string;
  visitAt?: number;
}

export interface BranchState {
  traffic?: import('./policy-traffic-ledger').Traffic;
  revision: number;
  parcelIds: string[];
  gate: BoundaryTile;
  road: ParkBranchRoad;
  completesAt: number | null;
  vehicles: BranchVehicle[];
  vehicle: BranchVehicle | null;
  open: boolean;
  openedBefore: boolean;
  totalVisitors: number;
  admissionGold: number;
  operatingGold: number;
  lastDeparture: number | null;
  nextDeparture: number | null;
  guests: BranchGuest[];
  waiting: number;
  landing: { at: number; count: number } | null;
  allowance: number;
}

export function newBranch(id: string, road: ParkBranchRoad): BranchState {
  return {
    revision: 1,
    parcelIds: [id],
    gate: road.end,
    road,
    completesAt: null,
    vehicles: [],
    vehicle: null,
    open: false,
    openedBefore: false,
    totalVisitors: 0,
    admissionGold: 0,
    operatingGold: 0,
    lastDeparture: null,
    nextDeparture: null,
    guests: [],
    waiting: 0,
    landing: null,
    allowance: 0,
  };
}

// Store beside the ferry manifest so a crossing and both destinations commit atomically.
export function readBranch(harborService: unknown): BranchState | null {
  if (!harborService || typeof harborService !== 'object' || !('branch' in harborService))
    return null;
  const b = harborService.branch as BranchState | undefined;
  if (!b?.parcelIds?.length || !b.gate || !Array.isArray(b.road?.tiles) || !Array.isArray(b.guests))
    return null;
  return b;
}
export function storeBranch(
  harborService: Prisma.JsonValue,
  branch: BranchState,
): Prisma.InputJsonObject {
  return { ...harborRecord(harborService), branch: branch as unknown as Prisma.InputJsonObject };
}

export function returnUntil(branch: BranchState, now: number) {
  const last = branch.guests.reduce((t, g) => Math.max(t, g.returnAt), branch.nextDeparture ?? 0);
  return last > now ? last : null;
}
