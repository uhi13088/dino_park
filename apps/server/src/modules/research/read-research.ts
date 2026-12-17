import { teamInclude, teamOf, support } from '../great-figure/figure-support';
import type { Prisma } from '@prisma/client';
import { RESEARCH_LAB_ID, getTechnology } from '@dino-park/game-data';
import { getParkStorageLimits } from '../economy/park-storage-limits';
import { highestCompletedFacilityLevel } from './research-facilities';
import { completedTechnologyLevels, RESEARCH_MATERIALS } from './technology-progress';
type Tx = Prisma.TransactionClient;
export async function readResearch(tx: Tx, userId: string, now: Date) {
  const park = await tx.park.findUniqueOrThrow({
    where: { userId },
    include: {
      user: {
        select: {
          ...teamInclude.user.select,
          _count: { select: { hatchingQueue: { where: { completed: false } } } },
        },
      },
      _count: {
        select: {
          dinosaurs: { where: { isInPark: true } },
          hybridSurveys: { where: { activeSlot: { not: null } } },
          repeatSyntheses: { where: { claimedAt: null } },
          experimentalHybridJobs: { where: { claimedAt: null, cancelledAt: null } },
        },
      },
      buildings: true,
      firstSynthesis: { select: { claimedAt: true } },
      technologyResearch: { orderBy: { completesAt: 'asc' } },
      resourceInventory: {
        where: { quality: 0, material: { in: [...RESEARCH_MATERIALS] } },
        select: { material: true, amount: true, produced: true },
      },
    },
  });
  const { gold } = await tx.currency.findUniqueOrThrow({
    where: { userId },
    select: { gold: true },
  });
  const { goldCapacity, capacityPerMaterial } = await getParkStorageLimits(tx, park.id, now);
  const amounts = new Map(park.resourceInventory.map(({ material, amount }) => [material, amount]));
  const stock = {
    wood: amounts.get('wood') ?? 0,
    stone: amounts.get('stone') ?? 0,
    metal: amounts.get('metal') ?? 0,
  };
  const activeResearch = park.technologyResearch.filter(({ technologyId }) =>
    getTechnology(technologyId),
  );
  const completed = completedTechnologyLevels(activeResearch, now);
  const pending = activeResearch.filter(({ completesAt }) => completesAt > now);
  const firstHero = !!park.firstSynthesis?.claimedAt;
  const team = teamOf(park);
  const context = {
    study: support(team, 'study'),
    builder: support(team, 'build'),
    labLevel: highestCompletedFacilityLevel(park.buildings, RESEARCH_LAB_ID),
    parkLevel: park.level,
    leaderId: park.leaderId,
    firstHero,
    completed,
    activeJobs: pending.length,
    gold,
    goldCapacity,
    capacityPerMaterial,
    stock,
  };
  return { park, pending, context };
}
