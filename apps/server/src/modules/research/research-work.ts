import type { TechnologyDefinition } from '@dino-park/game-data';
import type { ResearchRankQuote } from '@dino-park/shared';
import type { Prisma } from '@prisma/client';
import { scheduleSupport } from '../great-figure/support-work';
import { quoteResearchRank, researchRankPrerequisites } from './technology-progress';

type Context = Parameters<typeof quoteResearchRank>[2];

// Freeze the selected team's effect and the exact technologies used at confirmation.
// They count for progression only once this job has actually started.
export function researchEvidence(
  technology: TechnologyDefinition,
  quote: ResearchRankQuote,
  context: Context,
) {
  const rank = technology.ranks[quote.level - 1];
  const uses = researchRankPrerequisites(technology, rank).map(
    (r) => r.technologyId + ':' + r.level,
  );
  for (const id of ['gene-study-budget', 'gene-study-protocol']) {
    const n = context.completed.get(id) ?? 0;
    if (!n) continue;
    const completed = new Map(context.completed);
    completed.set(id, n - 1);
    const previous = quoteResearchRank(technology, rank, { ...context, completed });
    if (previous.costs.gold > quote.costs.gold || previous.durationSeconds > quote.durationSeconds)
      uses.push(id + ':' + n);
  }
  const figureId =
    context.study?.figureId &&
    quote.durationSeconds <
      quoteResearchRank(technology, rank, { ...context, study: undefined }).durationSeconds
      ? context.study.figureId
      : undefined;
  return { uses, ...(figureId ? { figureId } : {}) };
}

export async function startPaidResearch(
  tx: Prisma.TransactionClient,
  park: { id: string; level: number },
  userId: string,
  job: { technologyId: string; level: number; startedAt: Date; completesAt: Date },
  evidence: ReturnType<typeof researchEvidence>,
) {
  const { technologyId, level } = job;
  const started = await tx.parkTechnologyResearch.create({ data: { parkId: park.id, ...job } });
  if (park.level >= 20 && park.level < 50 && evidence.uses.length)
    await tx.parkGrowthClaim.createMany({
      data: evidence.uses.map((key) => ({
        parkId: park.id,
        xp: 0,
        goalId: 'research-use:' + technologyId + ':' + level + '|' + key,
        claimedAt: job.startedAt,
      })),
      skipDuplicates: true,
    });
  if (evidence.figureId)
    await scheduleSupport(
      tx,
      userId,
      { figureId: evidence.figureId },
      'study:' + technologyId + ':' + level,
      job.completesAt,
    );
  return started;
}
