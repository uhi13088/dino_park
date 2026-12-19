import type { Building, Prisma } from '@prisma/client';
import type { MaterialOrderStatus, ResourceProductionRecipe } from '@dino-park/shared';
import { PARK_LEADER_BENEFITS, leaderDiscountedAmount } from '@dino-park/shared';
import {
  TECHNOLOGY_RESEARCH_POLICY,
  getProductionDurationSeconds,
  FEED_FACTORY_TYPE_ID,
  getFeedFactoryStats,
} from '@dino-park/game-data';
import type { ProtectedCost } from '../park/investment-goals';
import { completedOperatingLevel, completionTime } from '../park/park-admission.logic';
import { projectPassiveProduction } from './passive-production';
import { savePassiveCheckpoint } from './production-receipt';
export const ORDER_FLAG = 'park-order:v1';
export type TargetOrder = MaterialOrderStatus & {
  previous: string;
  cost: ProtectedCost;
  lots: number;
  gold: number;
  plantLevel: number;
};
export function orderCost(
  recipe: ResourceProductionRecipe,
  park: { level: number; leaderId?: string | null },
) {
  return park.leaderId === 'nadia' && ['wood', 'stone'].includes(recipe.material)
    ? Math.ceil((recipe.batchCost * (100 - PARK_LEADER_BENEFITS.nadiaOrderPercent)) / 100)
    : recipe.batchCost;
}

export function productionLotLimit(
  recipe: ResourceProductionRecipe,
  completedBatchLevel: number,
  leaderId?: string | null,
) {
  if (recipe.material === 'fuel' || recipe.material === 'feed') return recipe.maxLots;
  const extraLots = leaderId === 'nadia' ? PARK_LEADER_BENEFITS.nadiaExtraProductionLots : 0;
  return recipe.maxLots + Math.min(completedBatchLevel, 3) + extraLots;
}

export function productionTimeReduction(recipe: ResourceProductionRecipe, level: number) {
  if (recipe.material === 'fuel' || recipe.material === 'feed') return 0;
  return TECHNOLOGY_RESEARCH_POLICY.productionTimePercent[level - 1] ?? 0;
}

type ProductionPark = {
  leaderId?: string | null;
  level: number;
  growthClaims?: { claimedAt: Date }[];
};
export function nadiaBatchSeconds(
  recipe: Pick<ResourceProductionRecipe, 'material' | 'batchSeconds'>,
  park: ProductionPark,
  at = Infinity,
) {
  if (park.leaderId !== 'nadia') return recipe.batchSeconds;
  const faster =
    recipe.material === 'metal'
      ? park.level >= PARK_LEADER_BENEFITS.nadiaMetalLevel &&
        at >= (park.growthClaims?.[0]?.claimedAt.getTime() ?? 0)
      : ['wood', 'stone'].includes(recipe.material) &&
        park.level >= PARK_LEADER_BENEFITS.nadiaDurationLevel;
  return faster
    ? leaderDiscountedAmount(recipe.batchSeconds, PARK_LEADER_BENEFITS.nadiaDurationPercent)
    : recipe.batchSeconds;
}

type Checkpoint = { checkpointAt: Date; progress: number; remaining?: number };

export function factoryOrder(a: Building, b: Building) {
  return +a.createdAt - +b.createdAt || a.id.localeCompare(b.id);
}

// A feed factory produces single units. During an upgrade the existing mill
// keeps running until completion, including keeper rounds within an offline gap.
function projectFeed(checkpoint: Checkpoint, now: Date, building: Building) {
  const boundary = completionTime(building);
  const atTime = (time: Date) =>
    projectPassiveProduction(
      { ...checkpoint, initialLots: checkpoint.remaining ?? 0 },
      time,
      [],
      (_batch, _processing, at) => {
        const { batchSeconds, maxLots } = getFeedFactoryStats(
          completedOperatingLevel(building, at),
        );
        return { capacityLots: maxLots, intervalMs: batchSeconds * 1000 };
      },
      boundary ?? undefined,
    );
  const result = atTime(now);
  // A level-up may speed up the very next unit shown on the countdown.
  if (boundary && boundary > +now && result.nextReadyAt && boundary < +result.nextReadyAt)
    result.nextReadyAt = atTime(new Date(boundary)).nextReadyAt;
  return result;
}

// Persist the old rate's stock and fraction before the database clears the
// upgrade boundary. A keeper may already have drawn from the upgraded mill.
export async function checkpointFeedUpgrade(
  tx: Prisma.TransactionClient,
  building: Building,
  completedAt: Date,
) {
  if (building.typeId !== FEED_FACTORY_TYPE_ID || building.status !== 'UPGRADING') return;
  const checkpoint = await tx.passiveProduction.findUnique({ where: { buildingId: building.id } });
  if (checkpoint && checkpoint.checkpointAt >= completedAt) return;
  const { storedLots, progress } = projectFeed(
    checkpoint ?? { checkpointAt: completedAt, progress: 0 },
    completedAt,
    { ...building, completesAt: completedAt },
  );
  await savePassiveCheckpoint(tx, building.id, completedAt, progress, storedLots);
}

export function projectProduction(
  recipe: ResourceProductionRecipe,
  checkpoint: Checkpoint,
  now: Date,
  research: Parameters<typeof projectPassiveProduction>[2],
  park: ProductionPark,
  building?: Building,
) {
  if (recipe.material === 'feed' && building) return projectFeed(checkpoint, now, building);
  return projectPassiveProduction(
    { ...checkpoint, initialLots: (checkpoint.remaining ?? 0) / recipe.batchQuantity },
    now,
    research,
    (batchLevel, processingLevel, at) => ({
      capacityLots: productionLotLimit(recipe, batchLevel, park.leaderId),
      intervalMs:
        1000 *
        getProductionDurationSeconds(
          {
            ...recipe,
            batchSeconds: nadiaBatchSeconds(recipe, park, at),
            timeReductionPercent: productionTimeReduction(recipe, processingLevel),
          },
          1,
        ),
    }),
    park.leaderId === 'nadia' ? park.growthClaims?.[0]?.claimedAt.getTime() : undefined,
  );
}
