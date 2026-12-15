export const PARK_ENTRANCE_LEVELS = [
  { parkLevel: 1, lanes: 1, capacity: 16, maintenanceCost: 30, gold: 0, materials: {}, seconds: 0 },
  {
    parkLevel: 3,
    lanes: 2,
    capacity: 26,
    maintenanceCost: 33,
    gold: 4000,
    materials: { wood: 30, stone: 20 },
    seconds: 120,
  },
  {
    parkLevel: 6,
    lanes: 3,
    capacity: 36,
    maintenanceCost: 35,
    gold: 5600,
    materials: { wood: 38, stone: 25 },
    seconds: 120,
  },
  {
    parkLevel: 8,
    lanes: 4,
    capacity: 52,
    maintenanceCost: 38,
    gold: 7600,
    materials: { wood: 45, stone: 30 },
    seconds: 300,
  },
  {
    parkLevel: 15,
    lanes: 5,
    capacity: 62,
    maintenanceCost: 40,
    gold: 14000,
    materials: { wood: 69, stone: 46 },
    seconds: 600,
  },
] as const;

export function getParkEntranceUpgrade(level: number):
  | {
      parkLevel: number;
      lanes: number;
      capacity: number;
      maintenanceCost: number;
      gold: number;
      materials: Readonly<Record<string, number>>;
      seconds: number;
    }
  | undefined {
  return level < 2 ? undefined : PARK_ENTRANCE_LEVELS[level - 1];
}

function getEntranceLevel(level: number) {
  return PARK_ENTRANCE_LEVELS[Math.min(PARK_ENTRANCE_LEVELS.length, Math.max(1, level)) - 1];
}

export function getParkEntranceLanes(level: number): number {
  return getEntranceLevel(level).lanes;
}

export const PARK_ENTRANCE_LANE_SPACING = 0.62;

export function getParkEntranceLaneOffset(lanes: number, lane: number): number {
  return (lane - (lanes - 1) / 2) * PARK_ENTRANCE_LANE_SPACING;
}

export function getParkEntranceStats(level: number) {
  const { capacity, maintenanceCost } = getEntranceLevel(level);
  return { capacity, maintenanceCost };
}
