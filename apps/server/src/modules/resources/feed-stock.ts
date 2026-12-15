import type { Prisma } from '@prisma/client';

/** Feed is harvested into the park's shared stock and consumed under the park lock. */
export async function consumeFeed(tx: Prisma.TransactionClient, parkId: string) {
  const consumed = await tx.resourceInventory.updateMany({
    where: { parkId, material: 'feed', quality: 0, amount: { gte: 1 } },
    data: { amount: { decrement: 1 } },
  });
  return consumed.count > 0;
}
