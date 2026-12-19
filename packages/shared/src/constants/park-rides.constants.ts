export const PARK_DINOSAUR_RIDES = {
  buildingTypeId: 'visitor-dinosaur-ride',
  venueLevels: [3, 8, 15, 25, 35],
  constructionGold: 1500,
  firstConstructionGold: 600,
  constructionSeconds: 60,
  rideSeconds: 30,
  restSeconds: 30,
  interestPercent: 5,
  minHappiness: 50,
  maxHunger: 60,
} as const;

// Per completed ride, before the offline 1/3 rate. Premium tiers require extra care.
export function parkRideProceeds(ticketGold: number) {
  return ({ 10: 6, 15: 9, 20: 11, 25: 12, 30: 13 } as Record<number, number>)[ticketGold] ?? 0;
}
