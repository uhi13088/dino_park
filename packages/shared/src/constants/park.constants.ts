/** Admission economy from docs/current/balance.md. */
const OFFLINE_BASE_UPKEEP_SHARE = 0.5;
// Two half-hour visits previously allowed sixteen offscreen hours in a day.
// Spread the same day’s arrivals and base upkeep over all twenty-three hours.
const OFFLINE_STEADY_OPERATION_SCALE = 16 / 23;

export const PARK_ADMISSION = {
  ticketPrice: 3,
  offlineTicketPrice: 1,
  offlineBaseVisitorsPerMinute: 8,
  offlineArrivalRampStartLevel: 8,
  offlineArrivalShares: [0.8, 0.55, 0.35],
  baseGoldCapacity: 25000,
  baseCapacity: 24,
  additionalExhibitCapacity: 20,
  baseExhibitViewingCapacity: 12,
  visitSeconds: 120,
  onlineGraceSeconds: 15,
  firstVisitorsTarget: 10,
  firstVisitorsXp: 200,
  platformTypeId: 'visitor-viewing-platform',
  entranceTypeId: 'operation-entrance-gate',
} as const;

export const PARK_RECOVERY_REPAYMENT_PERCENT = 20;

function offlineOperationScale(parkLevel: number): number {
  return parkLevel < PARK_ADMISSION.offlineArrivalRampStartLevel
    ? 1
    : OFFLINE_STEADY_OPERATION_SCALE;
}

export function getOfflineAdmissionRate(
  visitorsPerMinute: number,
  parkLevel: number,
  recovery = false,
  researchPoints = 0,
): number {
  const stage = parkLevel - PARK_ADMISSION.offlineArrivalRampStartLevel;
  const shares = PARK_ADMISSION.offlineArrivalShares;
  const share = stage < 0 ? 1 : shares[Math.min(stage, shares.length - 1)];
  const rate = Math.min(
    visitorsPerMinute,
    Math.max(PARK_ADMISSION.offlineBaseVisitorsPerMinute, visitorsPerMinute * share),
  );
  return recovery
    ? rate
    : Math.min(
        visitorsPerMinute,
        rate * offlineOperationScale(parkLevel) + (visitorsPerMinute * researchPoints) / 100,
      );
}

export function getOfflineMaintenanceRate(parkLevel: number): number {
  return OFFLINE_BASE_UPKEEP_SHARE * offlineOperationScale(parkLevel);
}

export const PARK_HARBOR = {
  roundTripSeconds: 180,
  levels: {
    1: { shipSize: 'small', shipCount: 1, seatsPerShip: 108 },
    2: { shipSize: 'small', shipCount: 2, seatsPerShip: 108 },
    3: { shipSize: 'large', shipCount: 2, seatsPerShip: 144 },
  },
  upgrades: {
    2: {
      requiredParkLevel: 8,
      costs: { gold: 12000, wood: 35, stone: 45 },
      durationSeconds: 15 * 60,
    },
    3: {
      requiredParkLevel: 15,
      costs: { gold: 45000, wood: 100, stone: 140, metal: 30 },
      durationSeconds: 4 * 60 * 60,
    },
  },
} as const;

export function getParkLevelExperience(level: number): number {
  return Math.floor(200 * Math.pow(level, 1.8));
}
