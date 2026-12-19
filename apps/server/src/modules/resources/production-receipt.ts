import { FEED_FACTORY_FIRST_HARVEST_FLAG } from '@dino-park/game-data';
import type { Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;

// Manual harvests and keeper rounds share the same inventory, checkpoint and first-harvest receipt.
export async function addProductionStock(
  tx: Tx,
  parkId: string,
  material: string,
  quantity: number,
) {
  const stock = await tx.resourceInventory.upsert({
    where: { parkId_material_quality: { parkId, material, quality: 0 } },
    create: { parkId, material, quality: 0, amount: quantity, produced: quantity },
    update: { amount: { increment: quantity }, produced: { increment: quantity } },
  });
  return stock.amount;
}

export async function recordProductionHarvest(
  tx: Tx,
  userId: string,
  material: string,
  quantity: number,
  balanceAfter: number,
) {
  await tx.transaction.create({
    data: {
      userId,
      type: 'EARN',
      currencyType: material,
      amount: quantity,
      reason: '생산품 수령',
      balanceAfter,
    },
  });
  if (material === 'feed')
    await tx.storyFlag.createMany({
      data: [{ userId, flagId: FEED_FACTORY_FIRST_HARVEST_FLAG, value: true }],
      skipDuplicates: true,
    });
}

export function savePassiveCheckpoint(
  tx: Tx,
  buildingId: string,
  checkpointAt: Date,
  progress: number,
  remaining = 0,
) {
  return tx.passiveProduction.upsert({
    where: { buildingId },
    create: { buildingId, checkpointAt, progress, remaining },
    update: { checkpointAt, progress, remaining },
  });
}
