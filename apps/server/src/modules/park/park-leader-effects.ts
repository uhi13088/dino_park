type LeaderPark = { leaderId?: string | null; level?: number };

type StaffRole = 'keeper' | 'cleaner';

function payPercent(park: LeaderPark, job: StaffRole) {
  return (park.level ?? 1) >= 10 && park.leaderId === (job === 'keeper' ? 'alex' : 'sora')
    ? 90
    : 100;
}

export function shiftGold(park: LeaderPark, job: StaffRole, price: number) {
  return Math.ceil((price * payPercent(park, job)) / 100);
}

// Keep the original quotes for outstanding fixed-term reservations only.
export const KEEPER_SHIFT = { gold: 30, hours: 12, feedAfterHours: 6 } as const;
export const ICE_CREAM_CLEANER = {
  gold: 1200,
  hours: 12,
  roundHours: 2,
  litterPerRound: 100,
} as const;
const HOURLY_GOLD = { keeper: 5, cleaner: 4 } as const;

export function staffHourlyGold(park: LeaderPark, job: StaffRole) {
  return (HOURLY_GOLD[job] * payPercent(park, job)) / 100;
}

export function branchRoadGold(park: LeaderPark, price: number) {
  return park.leaderId === 'yujin' && (park.level ?? 1) >= 25
    ? Math.ceil((price * 95) / 100)
    : price;
}
