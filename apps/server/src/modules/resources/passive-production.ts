import type { Prisma } from '@prisma/client';

export const BATCH_RESEARCH_ID = 'ops-batch';
export const PROCESSING_RESEARCH_ID = 'ops-processing';

export function initializePassiveProduction(
  tx: Prisma.TransactionClient,
  buildingId: string,
  checkpointAt: Date,
) {
  return tx.passiveProduction.upsert({
    where: { buildingId },
    create: { buildingId, checkpointAt, progress: 0 },
    update: {},
  });
}

export function projectPassiveProduction(
  checkpoint: { checkpointAt: Date; progress: number; initialLots?: number },
  now: Date,
  research: readonly { technologyId: string; level: number; completesAt: Date }[],
  limits: (
    batchLevel: number,
    processingLevel: number,
    at: number,
  ) => { capacityLots: number; intervalMs: number },
  rateChangeAt?: number,
) {
  let cursor = checkpoint.checkpointAt.getTime();
  const end = Math.max(cursor, now.getTime());
  let progress = checkpoint.progress;
  let storedLots = checkpoint.initialLots ?? 0;
  let batchLevel = 0;
  let processingLevel = 0;

  function accrue(until: number) {
    const { capacityLots, intervalMs } = limits(batchLevel, processingLevel, cursor);
    const total = progress + (until - cursor) / intervalMs;
    const lots = Math.floor(total + 1e-10);
    storedLots = Math.min(capacityLots, storedLots + lots);
    // The facility stops at capacity, so any elapsed time beyond that is discarded.
    progress = storedLots === capacityLots ? 0 : Math.max(0, total - lots);
    cursor = until;
  }

  function advance(until: number) {
    if (rateChangeAt !== undefined && rateChangeAt > cursor && rateChangeAt < until)
      accrue(rateChangeAt);
    accrue(until);
  }
  for (const rank of [...research].sort((a, b) => +a.completesAt - +b.completesAt)) {
    const completedAt = rank.completesAt.getTime();
    if (completedAt > end) break;
    if (completedAt > cursor) advance(completedAt);
    if (rank.technologyId === BATCH_RESEARCH_ID) batchLevel = Math.max(batchLevel, rank.level);
    if (rank.technologyId === PROCESSING_RESEARCH_ID)
      processingLevel = Math.max(processingLevel, rank.level);
  }
  advance(end);

  const { capacityLots, intervalMs } = limits(batchLevel, processingLevel, cursor);
  return {
    storedLots,
    capacityLots,
    progress,
    nextReadyAt:
      storedLots === capacityLots
        ? null
        : new Date(end + Math.ceil((1 - progress) * intervalMs - 0.0001)),
  };
}
