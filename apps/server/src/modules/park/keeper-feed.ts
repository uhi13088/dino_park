import { FEED_FACTORY_TYPE_ID, getEarlyProductionRecipe } from '@dino-park/game-data';
import type { Building, Prisma } from '@prisma/client';
import { consumeFeed } from '../resources/feed-stock';
import { factoryOrder, projectProduction } from '../resources/production-quote';
import {
  addProductionStock,
  recordProductionHarvest,
  savePassiveCheckpoint,
} from '../resources/production-receipt';
import { activeAt, completionTime } from './park-admission.logic';

type Tx = Prisma.TransactionClient;
type Park = {
  id: string;
  userId: string;
  level: number;
  leaderId?: string | null;
  buildings: Building[];
  technologyResearch: Parameters<typeof projectProduction>[3];
};
type Factory = {
  building: Building;
  checkpoint: { checkpointAt: Date; progress: number; remaining?: number };
};
const recipe = getEarlyProductionRecipe(FEED_FACTORY_TYPE_ID)!;

// One private timeline per forecast or settlement. A later round must see the
// earlier round's partial draw, even when both are settled after a long absence.
export async function keeperFactories(tx: Tx, park: Park) {
  const factories: Factory[] = [];
  for (const building of park.buildings
    .filter((b) => b.typeId === FEED_FACTORY_TYPE_ID)
    .sort(factoryOrder)) {
    const buildingId = building.id;
    if (await tx.productionJob.findUnique({ where: { activeSlot: buildingId } })) continue;
    const saved = await tx.passiveProduction.findUnique({ where: { buildingId } });
    // Construction may finish between the last heartbeat and this round. Its
    // normal end-of-segment initializer preserves any earlier keeper withdrawal.
    if (saved) factories.push({ building, checkpoint: saved });
    else if (building.status === 'CONSTRUCTING')
      factories.push({
        building,
        checkpoint: { checkpointAt: new Date(completionTime(building)!), progress: 0 },
      });
  }

  function available({ building, checkpoint }: Factory, at: number) {
    if (!activeAt(building, at) || +checkpoint.checkpointAt > at) return { stored: 0, progress: 0 };
    const { storedLots, progress } = projectProduction(
      recipe,
      checkpoint,
      new Date(at),
      park.technologyResearch ?? [],
      park,
      building,
    );
    return { stored: Math.round(storedLots * recipe.batchQuantity), progress };
  }

  return {
    ready: (at: number) =>
      factories.reduce((count, factory) => count + available(factory, at).stored, 0),
    take(at: number, requested: number) {
      const draws = [];
      for (const factory of factories) {
        if (requested <= 0) break;
        const { stored, progress } = available(factory, at);
        const quantity = Math.min(stored, requested);
        if (!quantity) continue;
        const checkpoint = { checkpointAt: new Date(at), progress, remaining: stored - quantity };
        factory.checkpoint = checkpoint;
        draws.push({ buildingId: factory.building.id, quantity, ...checkpoint });
        requested -= quantity;
      }
      return draws;
    },
  };
}

export type KeeperFactories = Awaited<ReturnType<typeof keeperFactories>>;

// Always called under the park lock. Factory feed travels through the warehouse
// only when it is empty and is consumed in the very same transaction.
export async function drawKeeperFeed(tx: Tx, park: Park, at: number, needed: number) {
  let warehouse = 0;
  while (warehouse < needed && (await consumeFeed(tx, park.id))) warehouse++;
  const harvested = [];
  if (warehouse < needed) {
    const factories = await keeperFactories(tx, park);
    for (const draw of factories.take(at, needed - warehouse)) {
      const { buildingId, checkpointAt, progress, remaining, quantity } = draw;
      await savePassiveCheckpoint(tx, buildingId, checkpointAt, progress, remaining);
      const balance = await addProductionStock(tx, park.id, 'feed', quantity);
      await recordProductionHarvest(tx, park.userId, 'feed', quantity, balance);
      if (!(await consumeFeed(tx, park.id, quantity)))
        throw new Error('순회 급식용 사료를 차감하지 못했어요.');
      harvested.push(draw);
    }
  }
  const factoryFeedSpent = harvested.reduce((count, draw) => count + draw.quantity, 0);
  return { feedSpent: warehouse + factoryFeedSpent, factoryFeedSpent, harvested };
}
